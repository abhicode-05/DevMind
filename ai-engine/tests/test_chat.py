import asyncio
import json
import os
import unittest
from unittest.mock import patch

import httpx

from app.chat import STREAM_SYSTEM, ChatQuery, gemini_claims, prompt_for, stream
from app.providers import Gemini
from app.rag import Index


class ChatTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.index = Index("owner", "repository")
        self.match = {"path":"src/items.py","text":"def inventory():\n    return stock\n",
                      "language":"python","repository_id":"repository","commit_sha":"uncommitted","start_line":10}

    def test_context_fits_prompt_and_keeps_newest(self):
        query = ChatQuery(question="Explain that",history=["USER: "+"a"*2000,"USER: inventory"])
        with patch.dict(os.environ,{"AI_INPUT_TOKENS":"1500"}):
            payload,evidence=prompt_for(query,[self.match])
        self.assertEqual(payload["history"],["USER: inventory"])
        self.assertEqual(evidence,[self.match])
        self.assertLessEqual(len(STREAM_SYSTEM.encode())+len(json.dumps(payload).encode())+64,1500)

    async def test_verified_stream_and_provider_failure(self):
        async def claims(index,payload):
            self.assertEqual(payload["history"],["USER: inventory"])
            yield {"source":0,"quote":"return stock","kind":"behavior"}
            yield {"source":0,"quote":"invented"}
            raise ValueError("sensitive provider error")
        self.index.provider=object()
        with patch.object(self.index,"retrieve",return_value=[self.match]),patch("app.chat.gemini_claims",claims):
            events=[json.loads(line) async for line in stream(self.index,ChatQuery(question="Explain",history=["USER: inventory"]))]
        deltas=[e for e in events if e["type"]=="delta"]
        self.assertEqual(len(deltas),1)
        self.assertEqual(deltas[0]["citation"]["start_line"],11)
        self.assertIn("```python",deltas[0]["text"])
        self.assertEqual(events[-1]["type"],"error")
        self.assertNotIn("sensitive",events[-1]["text"])

    async def test_gemini_sse_decodes_fragmented_claims(self):
        claim = {"kind":"usage", "source":0, "quote":"return stock"}
        encoded = json.dumps(claim)
        frames = []
        for fragment in (encoded[:12], encoded[12:]):
            candidate = {"content":{"parts":[{"text":fragment}]}}
            if frames:
                candidate["finishReason"] = "STOP"
            frames.append("data: " + json.dumps({"candidates":[candidate]}) + "\n\n")

        def respond(request):
            self.assertEqual(request.url.params["alt"], "sse")
            self.assertTrue(request.url.path.endswith(":streamGenerateContent"))
            return httpx.Response(200,text="".join(frames))

        client=httpx.AsyncClient(transport=httpx.MockTransport(respond))
        self.index.provider=Gemini()
        with patch.dict(os.environ,{"GEMINI_API_KEY":"fixture"}), patch("app.chat.httpx.AsyncClient",return_value=client):
            self.assertEqual([item async for item in gemini_claims(self.index,{"question":"inventory"})],[claim])

    async def test_cancellation_releases_generation(self):
        started,closed=asyncio.Event(),asyncio.Event()
        async def waiting(*args):
            try:
                started.set()
                await asyncio.Event().wait()
                yield {}
            finally:
                closed.set()
        self.index.provider=object()
        with patch.object(self.index,"retrieve",return_value=[self.match]),patch("app.chat.gemini_claims",waiting):
            async def consume():
                async for _ in stream(self.index,ChatQuery(question="inventory")):
                    pass
            task=asyncio.create_task(consume())
            await asyncio.wait_for(started.wait(),2)
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
            self.assertTrue(closed.is_set())
