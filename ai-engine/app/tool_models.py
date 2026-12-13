from typing import Annotated, Literal

from pydantic import Field

from .source import Input

Text = Annotated[str, Field(min_length=1, max_length=12000, pattern=r"\S")]
Tool = Literal["documentation", "bugs", "complexity", "tests", "explanation"]
Document = Literal["README", "Architecture", "Installation", "API", "Function"]
Level = Literal["beginner", "intermediate", "advanced"]


class Selection(Input):
    path: Text
    start: int = Field(ge=1)
    end: int = Field(ge=1)
    text: Text


class ToolRequest(Input):
    repository: Text
    selection: Selection | None = None
    overview: list[Selection] = Field(default_factory=list, max_length=5)
    document: Document = "README"
    level: Level = "intermediate"


class Documentation(Input):
    markdown: Text


class Finding(Input):
    line: int = Field(ge=1)
    severity: Literal["low", "medium", "high"]
    explanation: Text
    fix: Text


class Bugs(Input):
    findings: list[Finding] = Field(max_length=20)


class Complexity(Input):
    time: Text
    space: Text
    assumptions: Text
    loops: Text
    recursion: Text
    improvements: Text


class ReviewCase(Input):
    description: Text


class Case(ReviewCase):
    code: Text


class Tests(Input):
    framework: Text
    setup: Text
    normal: Case
    edge: Case
    invalid: Case


class TestPlan(Input):
    framework: Text
    setup: Text
    normal: ReviewCase
    edge: ReviewCase
    invalid: ReviewCase


class Explanation(Input):
    overview: Text
    walkthrough: Text
    example: Text


SCHEMAS = {"documentation": Documentation, "bugs": Bugs, "complexity": Complexity,
           "tests": Tests, "explanation": Explanation}
