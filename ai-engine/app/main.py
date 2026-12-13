import hmac
import os
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.responses import StreamingResponse

from .chat import ChatQuery, stream
from .commit_summary import Changes, summarize
from .developer_tools import generate_report
from .rag import Index
from .source import Query, Snapshot
from .tool_models import Tool, ToolRequest

app = FastAPI(title="DevMind AI Engine", version="0.2.0")


def authorized_index(repository_id: UUID, x_devmind_user: Annotated[UUID, Header()],
                     authorization: Annotated[str, Header()] = "") -> Index:
    secret = os.getenv("AI_SERVICE_TOKEN", "")
    if not secret or not hmac.compare_digest(authorization.encode(), ("Bearer " + secret).encode()):
        raise HTTPException(401, "Service authentication required")
    return Index(str(x_devmind_user), str(repository_id))


Scope = Annotated[Index, Depends(authorized_index)]
BASE = "/v1/repositories/{repository_id}"


@app.post(BASE + "/commit-summary")
def commit_summary(changes: Changes, scope: Scope) -> dict:
    return summarize(changes, scope.provider)


@app.post(BASE + "/tools/{tool}")
def developer_tool(tool: Tool, spec: ToolRequest, scope: Scope) -> dict:
    return generate_report(tool, spec, scope)


@app.get("/health")
def health() -> dict[str, str]:
    return {"service": "ai-engine", "status": "ok"}


@app.get("/health/ready")
def readiness(response: Response) -> dict[str, str]:
    url = os.getenv("CHROMA_URL", "http://localhost:8001").rstrip("/")
    try:
        httpx.get(url + "/api/v2/heartbeat", timeout=2).raise_for_status()
        if os.getenv("AI_PROVIDER", "mock") not in ("mock", "gemini") or (
            os.getenv("AI_PROVIDER") == "gemini" and not os.getenv("GEMINI_API_KEY")
        ):
            raise ValueError("Invalid provider configuration")
        return {"service": "ai-engine", "status": "ready"}
    except (httpx.HTTPError, ValueError):
        response.status_code = 503
        return {"service": "ai-engine", "status": "unavailable"}


@app.post(BASE + "/index")
def index(snapshot: Snapshot, scope: Scope) -> dict:
    return scope.sync(snapshot)


@app.post(BASE + "/retrieve")
def retrieve(query: Query, scope: Scope) -> dict:
    return {"chunks": scope.retrieve(query)}


@app.post(BASE + "/answer")
def answer(query: Query, scope: Scope) -> dict:
    return scope.answer(query)


@app.delete(BASE + "/index", status_code=204)
def delete(scope: Scope) -> Response:
    scope.delete()
    return Response(status_code=204)


@app.post(BASE + "/chat")
async def chat(query: ChatQuery, scope: Scope) -> StreamingResponse:
    return StreamingResponse(stream(scope, query), media_type="application/x-ndjson")
