"""Explicit synthetic checks. Never run as part of health polling."""
from uuid import uuid4

import httpx
from fastapi import HTTPException

from .cloud import Chroma, validate
from .providers import Gemini
from .rag import Index
from .source import Query, Snapshot, Source


def vectors() -> None:
    Chroma().check()
    owner, repo = str(uuid4()), str(uuid4())
    index = Index(owner, repo)
    try:
        sample = Source(path="probe.py", content="def cloud_probe(): return 42")
        index.sync(Snapshot(files=[sample]))
        query = Query(question="cloud_probe")
        hits = Index(owner, repo).retrieve(query)
        if not hits or hits[0]["path"] != sample.path or Index(str(uuid4()), repo).retrieve(query):
            raise ValueError("Retrieval or isolation failed")
    finally:
        index.delete()
    if index.collection() is not None:
        raise ValueError("Cleanup failed")


def inference() -> None:
    client = Gemini()
    result = client.call(client.model, "generateContent", {
        "contents": [{"parts": [{"text": "Reply with OK."}]}],
        "generationConfig": {"maxOutputTokens": 128},
    })
    if not result["candidates"][0]["content"]["parts"][-1]["text"]:
        raise ValueError("No response")


def main() -> None:
    validate()
    checks = {"Chroma write, retrieval and isolation": vectors}
    if Chroma().cloud:
        checks = {"Gemini inference": inference,
                  "Gemini embeddings": lambda: Gemini().embed(["synthetic code"])[0][0],
                  "Chroma authentication": Chroma().check, **checks}
    failed = False
    for name, check in checks.items():
        try:
            check()
            print(name, "passed")
        except (HTTPException, httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
            print(name, "failed. Check credentials, region, model and quotas.")
            failed = True
    raise SystemExit(int(failed))


if __name__ == "__main__":
    main()
