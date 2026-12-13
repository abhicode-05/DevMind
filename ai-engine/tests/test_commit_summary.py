import json
import unittest
from unittest.mock import patch

from fastapi import HTTPException

from app.commit_summary import Changes, summarize
from app.providers import Gemini


class CommitSummaryTests(unittest.TestCase):
    def test_real_patch_bounded_and_validated(self):
        changes = Changes(patches=[{"path":"src/count.py", "patch":"@@ -1 +1 @@\n-old\n+new\n" * 1000}], partial=False)
        provider = Gemini()
        answer = {"summary":"Changed count", "functionality":"New return value", "risks":"Check callers"}
        candidate = {"finishReason":"STOP", "content":{"parts":[{"text":json.dumps(answer)}]}}
        with patch.object(provider, "call", return_value={"candidates":[candidate]}) as call:
            result = summarize(changes, provider)
            self.assertTrue(result["partial"])
            context = json.loads(call.call_args.args[2]["contents"][0]["parts"][0]["text"])
            self.assertEqual(context[0]["path"], "src/count.py")
            self.assertIn("-old\n+new", context[0]["patch"])
        with patch.object(provider, "call", return_value={"candidates":[]}), self.assertRaises(HTTPException):
            summarize(changes, provider)
