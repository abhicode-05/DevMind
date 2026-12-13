"""Read-only syntax checks. Parsing never imports the selected module."""
import ast
import textwrap

from .tool_models import Finding, Selection


def python_tree(source: Selection) -> ast.Module | None:
    if not source.path.lower().endswith(".py"):
        return None
    try:
        return ast.parse(textwrap.dedent(source.text))
    except (SyntaxError, ValueError, RecursionError):
        return None


def inspect_python(tree: ast.Module | None, first_line: int) -> list[Finding]:
    findings = []

    def add(node: ast.AST, severity: str, explanation: str, fix: str) -> None:
        findings.append(Finding(line=first_line + node.lineno - 1, severity=severity,
                                explanation=explanation, fix=fix))

    for node in ast.walk(tree) if tree else ():
        if isinstance(node, ast.ExceptHandler) and node.type is None:
            add(node, "medium", "A bare except catches process-control exceptions too.",
                "Catch the expected exception types explicitly.")
        if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Constant) and node.value.value is None:
            add(node, "high", "This attribute access has a literal None receiver.",
                "Supply a valid receiver or handle the missing value before accessing it.")
        if isinstance(node, ast.BinOp) and isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)) and isinstance(node.right, ast.Constant) and node.right.value == 0:
            add(node, "high", "This expression has a literal zero divisor.",
                "Check the denominator and define the expected zero-input behavior.")
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for default in [*node.args.defaults, *node.args.kw_defaults]:
                if isinstance(default, (ast.List, ast.Set, ast.Dict)):
                    add(default, "medium", "This mutable default is shared between calls.",
                        "Use a sentinel default and construct the collection inside the function.")
        if isinstance(node, ast.BoolOp) and isinstance(node.op, ast.Or) and any(
            isinstance(value, ast.Constant) and bool(value.value) for value in node.values
        ):
            add(node, "low", "This OR expression always has a truthy result when evaluation succeeds.",
                "Check whether each operand should compare an input to a value.")
        if len(findings) >= 20:
            break
    return findings[:20]


def offline_report(tool: str, spec, evidence: list[dict], tree: ast.Module | None) -> dict:
    selection = spec.selection
    nodes = list(ast.walk(tree)) if tree else []
    function = next((n for n in nodes if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef))), None)
    path = selection.path if selection else ""
    first = selection.text.strip().splitlines()[0] if selection else ""
    name = function.name if function else first[:100]
    if tool == "bugs":
        return {"findings": []}
    if tool == "documentation":
        descriptions = {
            "README": "Repository overview", "Architecture": "Modules in the supplied evidence",
            "Installation": "Setup evidence", "API": "Interface evidence", "Function": "Selected function",
        }
        lines = [f"# {spec.repository} — {spec.document}", "", "## " + descriptions[spec.document]]
        for item in evidence:
            lines.extend(["", f"### {item['path']} (lines {item['start_line']}–{item['end_line']})",
                          "", *["    " + line for line in item["text"].splitlines()[:8]]])
        if spec.document == "Installation":
            lines.extend(["", "Review the recorded manifests and setup instructions before choosing installation commands."])
        return {"markdown": "\n".join(lines)}
    loops = [n for n in nodes if isinstance(n, (ast.For, ast.AsyncFor, ast.While, ast.comprehension))]
    recursive = bool(function and any(isinstance(n, ast.Call) and isinstance(n.func, ast.Name)
                                      and n.func.id == function.name for n in nodes))
    if tool == "complexity":
        simple = bool(function and not recursive and len(loops) <= 1 and not any(
            isinstance(n, (ast.Call, ast.ListComp, ast.SetComp, ast.DictComp, ast.Subscript, ast.Slice,
                           ast.List, ast.Dict, ast.Set, ast.Yield, ast.While, ast.Try)) for n in nodes))
        return {"time": ("O(n)" if loops else "O(1)") if simple else "Undetermined",
                "space": "O(1)" if simple else "Undetermined",
                "assumptions": "Conditional estimate assuming fixed-size scalar operations, iteration over n elements, and no implicit copying or allocation.",
                "loops": f"{len(loops)} loop constructs in the parsed Python selection." if tree else "Loop bounds require manual review.",
                "recursion": "A direct self-call appears in the selection." if recursive else "Indirect calls and stack depth require review.",
                "improvements": "Check repeated work inside iterations and the size of intermediate results."}
    if tool == "explanation":
        detail = {"beginner": "Read the selection from top to bottom. Follow one input and watch where it is returned.",
                  "intermediate": "Trace branches, inputs and return values, including early exits.",
                  "advanced": "Inspect invariants, mutation, exceptional paths and any implicit allocation."}
        returns = [ast.get_source_segment(textwrap.dedent(selection.text), n) for n in nodes if isinstance(n, ast.Return)]
        return {"overview": f"The selected code in {path} begins with {first[:180]}.",
                "walkthrough": detail[spec.level] + (f" The selection contains {len(loops)} loops and {len(returns)} returns." if tree else ""),
                "example": "Trace this statement: " + (next((v for v in returns if v), None) or first)[:500]}
    # Known scalar contracts can be illustrated without evaluating repository expressions.
    if function and isinstance(function, ast.FunctionDef) and len(function.body) == 1:
        statement = function.body[0]
        args = [arg.arg for arg in function.args.args]
        expr = statement.value if isinstance(statement, ast.Return) else None
        if (len(args) == 2 and isinstance(expr, ast.BinOp)
                and isinstance(expr.left, ast.Name) and isinstance(expr.right, ast.Name)
                and [expr.left.id, expr.right.id] == args and isinstance(expr.op, (ast.Add, ast.Sub, ast.Mult))):
            expected = {ast.Add: 5, ast.Sub: 1, ast.Mult: 6}[type(expr.op)]
            fn = function.name
            return {"framework": "Pytest", "setup": f"Import pytest and {fn} from the module at {path}. These examples assume integer operands.",
                    "normal": {"description": "Two positive integers", "code": f"def test_positive_inputs():\n    assert {fn}(3, 2) == {expected}"},
                    "edge": {"description": "Zero operands", "code": f"def test_zero_inputs():\n    assert {fn}(0, 0) == 0"},
                    "invalid": {"description": "Missing numeric value", "code": f"def test_missing_value():\n    with pytest.raises(TypeError):\n        {fn}(None, 2)"}}
    framework = "Pytest" if path.endswith(".py") else "JUnit" if path.endswith(".java") else "Jest"
    return {
        "framework": framework,
        "setup": f"Offline test plan for {name}. The selection gives insufficient evidence for executable assertions.",
        "normal": {"description": "Use an example from an existing caller and compare the result with its documented expectation."},
        "edge": {"description": "Exercise the smallest accepted input and the boundary immediately outside it."},
        "invalid": {"description": "Pass a value outside the accepted type or range and check the documented error behavior."},
    }
