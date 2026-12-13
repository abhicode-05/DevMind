from bisect import bisect_left
from hashlib import sha256
from pathlib import PurePosixPath

from langchain_text_splitters import Language, RecursiveCharacterTextSplitter
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def digest(text: str) -> str:
    return sha256(text.encode()).hexdigest()


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Source(Input):
    path: str = Field(min_length=1, max_length=1024)
    content: str = Field(max_length=500_000)
    commit_sha: str | None = Field(default=None, pattern=r"^(?:[a-fA-F0-9]{40}|[a-fA-F0-9]{64})$")
    language: str | None = Field(default=None, min_length=1, max_length=80)

    @field_validator("path")
    @classmethod
    def relative(cls, path: str) -> str:
        if any(p in {"", ".", ".."} for p in path.split("/")) or "\\" in path or any(ord(c) < 32 for c in path):
            raise ValueError("Expected a relative repository path")
        return path

    @field_validator("content")
    @classmethod
    def bounded_content(cls, text: str) -> str:
        if "\x00" in text or len(text.encode()) > 500_000:
            raise ValueError("Expected a UTF-8 text file up to 500 KB")
        return text


class Snapshot(Input):
    files: list[Source] = Field(max_length=1000)

    @model_validator(mode="after")
    def bounded(self) -> "Snapshot":
        if len({f.path for f in self.files}) != len(self.files):
            raise ValueError("Duplicate path in snapshot")
        if sum(len(f.content.encode()) for f in self.files) > 8_000_000:
            raise ValueError("Snapshot exceeds 8 MB")
        return self


class Query(Input):
    question: str = Field(min_length=1, max_length=4096, pattern=r"\S")
    path: str | None = Field(default=None, max_length=1024)
    limit: int = Field(default=5, ge=1, le=12)


EXTENSIONS = {"py": "python", "js": "js", "jsx": "js", "mjs": "js", "ts": "ts",
              "tsx": "ts", "rs": "rust", "md": "markdown", "h": "cpp",
              "c": "c", "cs": "csharp", "rb": "ruby", "kt": "kotlin"}
LANGUAGES = {"javascript": "js", "typescript": "ts"}


def chunks(file: Source, owner: str, repo: str, size: int = 1000) -> list[dict]:
    ext = PurePosixPath(file.path).suffix.lower().lstrip(".")
    language = file.language or EXTENSIONS.get(ext, ext or "text")
    syntax = LANGUAGES.get(language.lower(), language.lower())
    try:
        separators = RecursiveCharacterTextSplitter.get_separators_for_language(Language(syntax))
    except ValueError:
        separators = ["\n\n", "\n", " ", ""]
    splitter = RecursiveCharacterTextSplitter(separators=separators, chunk_size=size,
        length_function=lambda s: len(s.encode()), chunk_overlap=0, keep_separator=True, strip_whitespace=False)
    newlines = [i for i, char in enumerate(file.content) if char == "\n"]
    result, offset = [], 0
    for part in splitter.split_text(file.content):
        start = file.content.index(part, offset)
        offset = start + len(part)
        if not part.strip():
            continue
        meta = {"user_id": owner, "repository_id": repo, "path": file.path,
                "language": language, "commit_sha": file.commit_sha or "uncommitted",
                "start_line": 1 + bisect_left(newlines, start),
                "end_line": 1 + bisect_left(newlines, offset - 1)}
        result.append({"text": part, "metadata": meta})
    return result
