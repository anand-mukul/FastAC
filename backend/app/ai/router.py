"""Deterministic complexity heuristic to route tough questions to heavy models."""

import re
from typing import Any, Dict, Optional

_TOUGH_KEYWORDS = re.compile(
    r"\b("
    r"dynamic programming|dp\b|segment tree|fenwick|binary indexed tree|"
    r"bitmask|dijkstra|bellman|floyd|max flow|min cut|bipartite|hopcroft|"
    r"suffix array|suffix automaton|aho[- ]corasick|kmp|z[- ]algorithm|"
    r"fft|ntt|heavy[- ]light|hld|centroid|mo'?s algorithm|lca|"
    r"modular inverse|combinatorics|matrix exponentiation|treap|splay"
    r")\b",
    re.IGNORECASE,
)
_LARGE_CONSTRAINT = re.compile(r"(10\^?[5-9]|1e[5-9]|100000|200000|1000000)", re.IGNORECASE)


def is_tough_problem(
    problem: Any = None,
    action: str = "generate",
    workspace_files: Optional[Dict[str, str]] = None,
    error_context: Optional[str] = None,
) -> bool:
    files = workspace_files or getattr(problem, "workspace_files", None) or {}
    if action == "project_intelligence" or len(files) >= 2:
        return True
    if action == "fix" and error_context and len(error_context.strip()) > 40:
        return True

    title = str(getattr(problem, "title", "") or "")
    statement = str(getattr(problem, "problem_statement", "") or "")
    constraints = str(getattr(problem, "constraints", "") or "")
    if _TOUGH_KEYWORDS.search(f"{title}\n{statement}"):
        return True
    if len(statement) > 900 and _LARGE_CONSTRAINT.search(constraints or statement):
        return True
    return False
