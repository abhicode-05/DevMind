import os
import re
from urllib.parse import urlsplit

import httpx

from .providers import setting

REGIONS = {
    "aws-us-east-1": "https://api.trychroma.com",
    "gcp-europe-west1": "https://europe-west1.gcp.trychroma.com",
}


class Chroma:
    def __init__(self) -> None:
        mode = os.getenv("DEPLOYMENT", "local")
        if mode not in ("local", "managed"):
            raise ValueError("Invalid DEPLOYMENT")
        self.cloud = mode == "managed"
        self.headers = {}
        if self.cloud:
            # Never forward a cloud credential to a caller-configurable origin.
            self.origin = REGIONS.get(os.getenv("CHROMA_REGION", "aws-us-east-1"), "")
            tenant, database = os.getenv("CHROMA_TENANT", ""), os.getenv("CHROMA_DATABASE", "")
            key = os.getenv("CHROMA_API_KEY", "")
            if not self.origin or not key or not all(
                re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value) for value in (tenant, database)
            ):
                raise ValueError("Invalid Chroma Cloud region, tenant, database or API key")
            self.headers = {"x-chroma-token": key}
        else:
            self.origin = os.getenv("CHROMA_URL", "http://localhost:8001").rstrip("/")
            parsed = urlsplit(self.origin)
            if parsed.scheme not in ("http", "https") or not parsed.hostname or parsed.username:
                raise ValueError("Invalid CHROMA_URL")
            tenant, database = "default_tenant", "default_database"
        self.root = f"{self.origin}/api/v2/tenants/{tenant}/databases/{database}/collections"

    def check(self) -> None:
        url = self.root + "?limit=1" if self.cloud else self.origin + "/api/v2/heartbeat"
        httpx.get(url, headers=self.headers, timeout=2, follow_redirects=False).raise_for_status()


def validate() -> None:
    chroma = Chroma()
    mode = os.getenv("AI_PROVIDER", "mock")
    if chroma.cloud and (mode != "gemini" or len(os.getenv("AI_SERVICE_TOKEN", "")) < 32):
        raise ValueError("Managed deployment requires Gemini and a private AI_SERVICE_TOKEN")
    if mode not in ("mock", "gemini") or (mode == "gemini" and not os.getenv("GEMINI_API_KEY")):
        raise ValueError("Invalid provider configuration")
    for name in ("GEMINI_MODEL", "GEMINI_EMBEDDING_MODEL"):
        if name in os.environ and not re.fullmatch(r"[a-zA-Z0-9_.-]{1,120}", os.environ[name]):
            raise ValueError("Invalid model name")
    setting("AI_TIMEOUT_SECONDS", 15, 1, 120)
    setting("AI_RETRIES", 2, 0, 5)
    setting("AI_CHUNK_BYTES", 1000, 128, 1800)
    setting("AI_INPUT_TOKENS", 8192, 512, 65536)
    setting("AI_OUTPUT_TOKENS", 512, 64, 4096)
    setting("AI_TOOL_OUTPUT_TOKENS", 3000, 256, 8192)
    if not -1 <= float(os.getenv("AI_MIN_SCORE", "0.15")) <= 1:
        raise ValueError("Invalid AI_MIN_SCORE")
