import os
from unittest.mock import patch
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.cloud import Chroma, validate
from app.main import app
from app.providers import Gemini
from app.rag import Index
from app.source import Snapshot


@pytest.fixture
def cloud(monkeypatch):
    for key in ("AI_SERVICE_TOKEN", "GEMINI_API_KEY", "CHROMA_API_KEY", "CHROMA_TENANT"):
        monkeypatch.setenv(key, str(uuid4()))
    monkeypatch.setenv("CHROMA_DATABASE", "devmind_test")
    monkeypatch.setenv("CHROMA_REGION", "gcp-europe-west1")
    monkeypatch.setenv("CHROMA_URL", "https://invalid.example")
    monkeypatch.setenv("DEPLOYMENT", "managed")
    monkeypatch.setenv("AI_PROVIDER", "gemini")


@pytest.mark.usefixtures("cloud")
def test_private_service_rejects_anonymous_requests_before_validation(capsys):
    with TestClient(app) as client:
        for path in ("/health", "/health/ready", "/docs", "/openapi.json"):
            assert client.get(path).status_code == 401
        assert client.post("/v1/repositories/invalid/index", content=b"{").status_code == 401
        token = os.environ["AI_SERVICE_TOKEN"]
        assert client.get("/health", headers={"Authorization": "Bearer " + token}).status_code == 200
        assert client.get("/health", headers={"Authorization": "Bearer bad"}).status_code == 401
        output = capsys.readouterr().out
        assert "ai_request" in output and token not in output and "invalid/index" not in output


@pytest.mark.usefixtures("cloud")
def test_region_and_scoped_readiness(monkeypatch):
    validate()
    with patch("app.cloud.httpx.get") as get:
        Chroma().check()
        assert get.call_args.args[0].startswith("https://europe-west1.gcp.trychroma.com/api/v2/tenants/")
        assert get.call_args.args[0].endswith("/databases/devmind_test/collections?limit=1")
        assert get.call_args.kwargs["headers"] == {"x-chroma-token": os.environ["CHROMA_API_KEY"]}
    for key in ("CHROMA_TENANT", "CHROMA_DATABASE", "CHROMA_REGION", "GEMINI_API_KEY", "AI_SERVICE_TOKEN"):
        with monkeypatch.context() as ctx:
            ctx.setenv(key, "")
            with pytest.raises(ValueError):
                validate()


@pytest.mark.usefixtures("cloud")
def test_scoped_pagination_and_cloud_headers():
    with patch("app.rag.request") as send:
        index = Index("owner", "repo")
        assert index.name != Index("owner2", "repo").name
        assert index.name != Index("owner", "repo2").name
        send.side_effect = [None, {"id": str(uuid4())}, {}, {"ids": list(range(300))},
                            {"ids": [300]}, {}, {}, {}]
        result = index.sync(Snapshot(files=[]))
        assert result["removed"] == 301
        calls = send.call_args_list
        assert all(call.kwargs["headers"] == {"x-chroma-token": os.environ["CHROMA_API_KEY"]} for call in calls)
        assert calls[1].kwargs["json"]["configuration"]["spann"]["space"] == "cosine"
        assert calls[4].kwargs["json"]["offset"] == 300
        assert [len(call.kwargs["json"]["ids"]) for call in calls if call.args[1].endswith("/delete")] == [300, 1]


def test_embedding_formats(monkeypatch):
    with patch.object(Gemini, "call", return_value={"embeddings": [{"values": [1]}]}) as call:
        for model in ("gemini-embedding-001", "gemini-embedding-2"):
            monkeypatch.setenv("GEMINI_EMBEDDING_MODEL", model)
            Gemini().embed(["lookup"], query=True)
            item = call.call_args.args[-1]["requests"][0]
            if model == "gemini-embedding-2":
                assert "taskType" not in item
                assert "code retrieval" in item["content"]["parts"][0]["text"]
            else:
                assert item["taskType"] == "RETRIEVAL_QUERY"
