import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import HTTPException

from app.developer_tools import generate_report
from app.providers import Gemini
from app.tool_models import SCHEMAS, Selection, ToolRequest


class ToolTests(unittest.TestCase):
    def setUp(self):
        self.source = Selection(path="src/math.py", start=8, end=9, text="def add(x, y):\n    return x + y")
        self.spec = ToolRequest(repository="team/math", selection=self.source)
        self.index = SimpleNamespace(provider=object(), retrieve=Mock(return_value=[]))

    def test_all_tools_have_validated_offline_outputs(self):
        for tool, schema in SCHEMAS.items():
            with self.subTest(tool=tool):
                report = generate_report(tool, self.spec, self.index)
                schema.model_validate(report["result"])
                self.assertEqual(report["evidence"][0]["start_line"], 8)
                self.assertEqual(report["provider"], "mock")
        tests = generate_report("tests", self.spec, self.index)["result"]
        self.assertIn("add(3, 2) == 5", tests["normal"]["code"])
        self.assertIn("TypeError", tests["invalid"]["code"])

    def test_unknown_contract_returns_a_review_plan(self):
        self.spec.selection = Selection(path="lib.js", start=1, end=1, text="export const run = x => service(x)")
        result = generate_report("tests", self.spec, self.index)["result"]
        self.assertIn("Offline test plan", result["setup"])
        for case in ("normal", "edge", "invalid"):
            self.assertTrue(result[case]["description"])
            self.assertNotIn("code", result[case])

    def test_static_lines_and_source_provenance(self):
        self.spec.selection = Selection(path="bug.py", start=12, end=17, text=
            "def check(values=[]):\n    try:\n        return None.missing / 0\n    except:\n        if values or True:\n            return 1")
        report = generate_report("bugs", self.spec, self.index)
        self.assertEqual({f["line"] for f in report["static_findings"]}, {12, 14, 15, 16})
        self.assertTrue(report["static_checked"])
        self.assertEqual(report["result"]["findings"], [])
        self.spec.selection.path = "bug.js"
        self.assertFalse(generate_report("bugs", self.spec, self.index)["static_checked"])

    def test_modes_document_types_and_scope(self):
        for level in ["beginner", "intermediate", "advanced"]:
            self.spec.level = level
            self.assertEqual(generate_report("explanation", self.spec, self.index)["option"], level)
        self.spec.selection = None
        self.spec.overview = [self.source]
        for document in ["README", "Architecture", "Installation", "API"]:
            self.spec.document = document
            self.assertIn(document, generate_report("documentation", self.spec, self.index)["result"]["markdown"])
        self.spec.document = "Function"
        with self.assertRaises(HTTPException):
            generate_report("documentation", self.spec, self.index)

    def test_provider_schema_and_source_bounds(self):
        self.index.provider = Gemini()
        finding = {"line": 8, "severity": "low", "explanation": "Check contract", "fix": "Specify accepted types"}
        for result, valid in [({"findings": [finding]}, True), ({"findings": [{"line": 8}]}, False),
                              ({"findings": [{**finding, "line": 1}]}, False),
                              ({"findings": [], "static_findings": []}, False)]:
            response = {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": json.dumps(result)}]}}]}
            with self.subTest(result=result), patch.object(self.index.provider, "call", return_value=response):
                if valid:
                    report = generate_report("bugs", self.spec, self.index)
                    self.assertEqual(report["provider"], "gemini")
                    self.assertFalse(report["static_findings"])
                else:
                    with self.assertRaises(HTTPException) as err:
                        generate_report("bugs", self.spec, self.index)
                    self.assertEqual(err.exception.status_code, 502)
