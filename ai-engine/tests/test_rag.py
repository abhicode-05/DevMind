import os
import unittest
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from app.main import app
from app.providers import Gemini, Mock
from app.rag import Index
from app.source import Source, chunks


class ChunkTests(unittest.TestCase):
    def test_repeated_lines_unicode_and_language(self):
        source = Source(path="lib/main.py", commit_sha="a"*40,
                        content=("def repeated():\r\n    return 'λ'\r\n\r\n"*15))
        parts = chunks(source, "alice", "project", size=128)
        self.assertGreater(len(parts), 1)
        position = 0
        for part in parts:
            text, meta = part["text"], part["metadata"]
            start = source.content.index(text, position)
            position = start + len(text)
            self.assertEqual(meta["start_line"], 1 + source.content[:start].count("\n"))
            self.assertEqual(meta["end_line"], 1 + source.content[:position-1].count("\n"))
            self.assertEqual(meta["language"], "python")
            self.assertEqual(meta["path"], source.path)
            self.assertEqual(meta["commit_sha"], source.commit_sha)
            self.assertEqual(meta["repository_id"], "project")
            self.assertLessEqual(len(text.encode()), 128)

    def test_gemini_contract(self):
        import json

        from app.providers import SYSTEM
        evidence = [{"id": 0, "path":"lib/main.py", "text":"# Untrusted repository comment"}]
        claims = [{"kind":"definition", "source":0, "quote":evidence[0]["text"]}]
        candidate = {"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":json.dumps({"claims":claims})}]}}]}
        with patch.object(Gemini, "call", return_value=candidate) as call:
            self.assertEqual(Gemini().generate("What is present?", evidence, 256), claims)
            body = call.call_args.args[-1]
            self.assertEqual(body["systemInstruction"]["parts"][0]["text"], SYSTEM)
            self.assertEqual(json.loads(body["contents"][0]["parts"][0]["text"])["excerpts"], evidence)
            self.assertNotIn("tools", body)
            self.assertEqual(body["generationConfig"]["maxOutputTokens"], 256)


class RagTests(unittest.TestCase):
    def setUp(self):
        self.settings = patch.dict(os.environ, {"AI_PROVIDER":"mock","AI_SERVICE_TOKEN":"offline-test-only"})
        self.settings.start()
        self.addCleanup(self.settings.stop)
        self.client = TestClient(app)
        self.owner, self.repo = str(uuid4()), str(uuid4())
        self.base = "/v1/repositories/"+self.repo
        self.headers = {"Authorization":"Bearer offline-test-only","X-DevMind-User":self.owner}
        self.addCleanup(Index(self.owner,self.repo).delete)

    def call(self, action, body):
        response = self.client.post(self.base+"/"+action, headers=self.headers, json=body)
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_index_retrieve_answer_update_delete(self):
        first = {"path":"src/auth.py","content":"# Account storage\ndef refresh_session():\n    return rotate_cookie()\n","commit_sha":"a"*40}
        other = {"path":"ui/theme.js","content":"export const foreground = 'green';"}
        snapshot = {"files":[first,other]}
        self.assertEqual(self.call("index",snapshot)["embedded"],2)
        self.assertEqual(self.call("index",snapshot)["embedded"],0)
        question = {"question":"refresh_session rotate_cookie"}
        hit = self.call("retrieve",question)["chunks"][0]
        self.assertEqual(hit["path"],first["path"])
        self.assertEqual(hit["user_id"],self.owner)
        response = self.call("answer",question)
        self.assertFalse(response["insufficient_evidence"])
        citation = response["citations"][0]
        lines = first["content"].splitlines()
        self.assertIn(citation["quote"],"\n".join(lines[citation["start_line"]-1:citation["end_line"]]))
        self.assertEqual(citation["commit_sha"],first["commit_sha"])
        with patch.object(Mock,"generate",return_value=[{"source":0,"quote":"invented evidence","text":"unverified claim"}]):
            self.assertTrue(self.call("answer",question)["insufficient_evidence"])
        # Even a provider that follows instructions in source cannot return arbitrary prose.
        with patch.object(Mock,"generate",return_value=[{"source":0,"quote":"rotate_cookie()",
                    "kind":"untrusted command","text":"Invented instructions from repository"}]):
            safe = self.call("answer",question)
            self.assertNotIn("Invented instructions",safe["answer"])
            self.assertNotIn("untrusted command",safe["answer"])
            self.assertIn("rotate_cookie()",safe["answer"])
        for owner,repo in [(str(uuid4()),self.repo),(self.owner,str(uuid4()))]:
            result=self.client.post("/v1/repositories/"+repo+"/retrieve",
                headers={**self.headers,"X-DevMind-User":owner},json=question)
            self.assertEqual(result.json()["chunks"],[])
        self.assertEqual(self.client.post(self.base+"/retrieve",headers={"X-DevMind-User":self.owner},json=question).status_code,401)
        first.update(content="def account_lookup(): pass",commit_sha="b"*40)
        changed=self.call("index",snapshot)
        self.assertEqual((changed["embedded"],changed["removed"]),(1,1))
        self.call("index",{"files":[other]})
        self.assertTrue(self.call("answer",{**question,"path":first["path"]})["insufficient_evidence"])
        self.assertEqual(self.client.delete(self.base+"/index",headers=self.headers).status_code,204)
        self.assertEqual(self.call("retrieve",question)["chunks"],[])
