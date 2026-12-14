import hmac
import json
import os
import time
from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Response
from fastapi.responses import StreamingResponse
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Send
from starlette.types import Scope as HttpScope

from .chat import ChatQuery, stream
from .cloud import Chroma, validate
from .commit_summary import Changes, summarize
from .developer_tools import generate_report
from .rag import Index
from .source import Query, Snapshot
from .tool_models import Tool, ToolRequest


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate()
    yield


def service_authorized(authorization: str) -> bool:
    secret = os.getenv("AI_SERVICE_TOKEN", "")
    return bool(secret) and hmac.compare_digest(authorization.encode(), ("Bearer " + secret).encode())


class InternalRequests:
    """Authenticate before reading a body. Never log URLs, headers or source."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: HttpScope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or os.getenv("DEPLOYMENT") != "managed":
            await self.app(scope, receive, send)
            return
        start = time.monotonic()
        status = 500

        async def observe(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            if not service_authorized(Headers(scope=scope).get("authorization", "")):
                await Response(status_code=401)(scope, receive, observe)
                return
            await self.app(scope, receive, observe)
        finally:
            print(json.dumps({"event": "ai_request", "status": status,
                              "route": getattr(scope.get("route"), "path", "unmatched"),
                              "duration_ms": round((time.monotonic() - start) * 1000)}), flush=True)


app = FastAPI(title="DevMind AI Engine", version="1.0.0", lifespan=lifespan,
              openapi_url=None if os.getenv("DEPLOYMENT") == "managed" else "/openapi.json")
app.add_middleware(InternalRequests)


def authorized_index(repository_id: UUID, x_devmind_user: Annotated[UUID, Header()],
                     authorization: Annotated[str, Header()] = "") -> Index:
    if not service_authorized(authorization):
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
    try:
        validate()
        Chroma().check()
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
