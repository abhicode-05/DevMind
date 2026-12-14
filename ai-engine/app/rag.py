import json
import os
from functools import partial
from threading import RLock

from fastapi import HTTPException

from .cloud import Chroma
from .providers import SYSTEM, Gemini, Mock, request, setting
from .source import Query, Snapshot, chunks, digest

INSUFFICIENT = "There is insufficient repository evidence to answer this question."
LOCKS = [RLock() for _ in range(64)]


class Index:
    """One persistent Chroma collection per authenticated owner and repository."""
    def __init__(self, owner: str, repo: str) -> None:
        self.owner, self.repo = owner, repo
        scope = digest(owner + ":" + repo)
        self.name = "devmind-" + scope[:48]
        self.lock = LOCKS[int(scope[:4], 16) % len(LOCKS)]
        config = Chroma()
        self.root = config.root
        self.cloud = config.cloud
        self.request = partial(request, headers=config.headers)
        mode = os.getenv("AI_PROVIDER", "mock")
        if mode not in ("mock", "gemini"):
            raise HTTPException(503, "Unknown AI provider")
        self.provider = Mock() if mode == "mock" else Gemini()

    def collection(self) -> dict | None:
        return self.request("GET", self.root+"/"+self.name, missing=True)

    def delete(self) -> None:
        with self.lock:
            self.request("DELETE", self.root+"/"+self.name, missing=True)

    def sync(self, snapshot: Snapshot) -> dict:
        signature = self.provider.signature
        size = setting("AI_CHUNK_BYTES", 1000, 128, 1800)
        revision = digest(json.dumps([signature, size, sorted(
            (f.path, f.language or "", f.commit_sha or "", digest(f.content)) for f in snapshot.files)]))
        with self.lock:
            collection = self.collection()
            if collection and collection["metadata"].get("snapshot") == revision:
                return {"embedded": 0, "removed": 0, "snapshot": revision}
            # A dimension/model change needs a new HNSW index.
            if collection and collection["metadata"].get("provider") != signature:
                self.delete()
                collection = None
            pending = {"provider": signature, "snapshot": "indexing"}
            if not collection:
                collection = self.request("POST", self.root, json={"name": self.name,
                    "get_or_create": True, "metadata": pending,
                    "configuration": {"spann" if self.cloud else "hnsw": {"space": "cosine"}}})
            address = self.root + "/" + collection["id"]
            self.request("PUT", address, json={"new_metadata": pending})
            prior = set()
            limit = 300 if self.cloud else 1000
            while True:
                page = self.request("POST", address+"/get", json={"include": [], "limit": limit, "offset": len(prior)})
                before = len(prior)
                prior.update(page["ids"])
                if len(page["ids"]) < limit:
                    break
                if len(prior) == before:
                    raise HTTPException(503, "Vector pagination stalled")
            wanted, batch, embedded = set(), [], 0

            def flush() -> None:
                texts = [c["text"] for c in batch]
                vectors = self.provider.embed(texts)
                if len(texts) != len(vectors):
                    raise HTTPException(502, "Invalid embedding response")
                self.request("POST", address+"/upsert", json={"ids": [c["id"] for c in batch],
                    "documents": texts, "metadatas": [c["metadata"] for c in batch], "embeddings": vectors})
                batch.clear()

            for file in snapshot.files:
                for i, chunk in enumerate(chunks(file, self.owner, self.repo, size)):
                    key = digest(json.dumps([i, chunk], sort_keys=True))
                    wanted.add(key)
                    if key not in prior:
                        chunk["id"] = key
                        batch.append(chunk)
                        embedded += 1
                        if len(batch) == 32:
                            flush()
            if batch:
                flush()
            stale = sorted(prior - wanted)
            batch_size = 300 if self.cloud else 500
            for i in range(0, len(stale), batch_size):
                self.request("POST", address+"/delete", json={"ids": stale[i:i+batch_size]})
            self.request("PUT", address, json={"new_metadata": {"provider": signature, "snapshot": revision}})
            return {"embedded": embedded, "removed": len(stale), "snapshot": revision}

    def retrieve(self, query: Query) -> list[dict]:
        with self.lock:
            collection = self.collection()
            if not collection:
                return []
            meta = collection["metadata"]
            if meta["snapshot"] == "indexing" or meta["provider"] != self.provider.signature:
                raise HTTPException(409, "Repository index requires synchronization")
            filters = [{"user_id": self.owner}, {"repository_id": self.repo}]
            if query.path:
                filters.append({"path": query.path})
            result = self.request("POST", self.root+"/"+collection["id"]+"/query", json={
                "query_embeddings": self.provider.embed([query.question], query=True),
                "where": {"$and": filters}, "n_results": query.limit,
                "include": ["documents", "metadatas", "distances"]})
            return [{"text": text, **metadata, "score": round(1-distance, 5)}
                    for text, metadata, distance in zip(result["documents"][0], result["metadatas"][0], result["distances"][0])
                    if metadata["repository_id"] == self.repo and metadata["user_id"] == self.owner
                    and 1-distance >= float(os.getenv("AI_MIN_SCORE", "0.15"))]

    def answer(self, query: Query) -> dict:
        matches = self.retrieve(query)
        evidence = []
        budget = setting("AI_INPUT_TOKENS", 8192, 512, 65536)
        for i, match in enumerate(matches):
            item = {"id": i, "path": match["path"], "text": match["text"]}
            # UTF-8 byte count conservatively bounds text tokens, including JSON escaping.
            prompt = json.dumps({"question": query.question, "excerpts": [*evidence, item]}, ensure_ascii=False)
            if len((SYSTEM + prompt).encode()) + 64 > budget:
                break
            evidence.append(item)
        claims = self.provider.generate(query.question, evidence,
            setting("AI_OUTPUT_TOKENS", 512, 64, 4096)) if evidence else []
        answers, citations = [], []
        for claim in claims if isinstance(claims, list) else []:
            verified = self.verify_claim(claim, matches[:len(evidence)])
            if verified:
                label, citation = verified
                citations.append(citation)
                answers.append(f"{label} [{len(citations)}]:\n{citation['quote']}")
        return {"answer": "\n".join(answers) or INSUFFICIENT, "citations": citations,
                "insufficient_evidence": not answers, "provider": os.getenv("AI_PROVIDER", "mock")}


    @staticmethod
    def verify_claim(claim: dict, matches: list[dict]) -> tuple[str, dict] | None:
        if not isinstance(claim, dict):
            return None
        idx, quote = claim.get("source"), claim.get("quote")
        if type(idx) is not int or not 0 <= idx < len(matches) or not isinstance(quote, str) or not quote.strip():
            return None
        match = matches[idx]
        start = match["text"].find(quote)
        if start < 0:
            return None
        line = match["start_line"] + match["text"][:start].count("\n")
        citation = {key: match[key] for key in ("repository_id", "path", "language", "commit_sha")}
        citation = {**citation, "start_line": line, "end_line": line + quote.rstrip("\n").count("\n"), "quote": quote}
        # Only application text and verified source quotations reach the user.
        # A completion cannot insert fresh instructions by attaching a valid citation.
        labels = {"definition":"Definition", "behavior":"Implementation",
                  "configuration":"Configuration", "usage":"Usage"}
        label = labels.get(str(claim.get("kind")), "Source excerpt")
        return label, citation
