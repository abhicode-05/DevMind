from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("AI_SERVICE_TOKEN", "test-only")
    monkeypatch.setenv("AI_PROVIDER", "mock")
    with TestClient(app) as session:
        yield session


@pytest.mark.parametrize("endpoint", ["retrieve", "answer", "index", "chat"])
def test_internal_authentication(client, endpoint):
    response = client.post(f"/v1/repositories/{uuid4()}/{endpoint}",
                           headers={"X-DevMind-User": str(uuid4())}, json={})
    assert response.status_code == 401


def test_invalid_source_is_rejected_before_indexing(client):
    headers = {"X-DevMind-User": str(uuid4()), "Authorization": "Bearer test-only"}
    result = client.post(f"/v1/repositories/{uuid4()}/index", headers=headers,
                         json={"files": [{"path": "../secret", "content": "text"}]})
    assert result.status_code == 422
