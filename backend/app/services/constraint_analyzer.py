"""
FastAC — Constraint Analyzer Service
Evaluates mathematical constraints and derives feasible computational complexity bounds.
"""

import re
from typing import Dict, Any, Optional


class ConstraintAnalyzer:
    """
    Analyzes input size limits and problem archetype to derive feasible execution
    and complexity guidance across CP, SQL, Web, and OOP/Backend domains.
    """

    SQL_LANGUAGES = {"sql", "mysql", "postgresql", "postgres", "sqlite", "sqlite3", "mssql", "oracle", "plsql"}
    WEB_LANGUAGES = {"html", "css"}

    @classmethod
    def classify_problem_archetype(
        cls,
        language: str = "cpp",
        title: str = "",
        statement: str = "",
        constraints: str = "",
        target_filename: Optional[str] = None,
        workspace_files: Optional[Dict[str, str]] = None,
    ) -> str:
        """
        Determines high-level problem domain (`SQL`, `WEB_FRONTEND`, `BACKEND_OOP`, `ALGORITHMIC_CP`)
        without problem-specific hardcoding.
        """
        lang = (language or "cpp").lower().strip()
        fname = (target_filename or "").lower().strip()

        if lang in cls.SQL_LANGUAGES or fname.endswith(".sql"):
            return "SQL"

        if lang in cls.WEB_LANGUAGES or fname.endswith((".html", ".htm", ".css", ".scss", ".jsx", ".tsx", ".vue")):
            return "WEB_FRONTEND"

        if workspace_files:
            ws_names = [k.lower() for k in workspace_files.keys()]
            if ws_names and all(n.endswith((".html", ".htm", ".css", ".js", ".jsx", ".ts", ".tsx", ".json", ".svg")) for n in ws_names):
                if any(n.endswith((".html", ".css", ".jsx", ".tsx")) for n in ws_names):
                    return "WEB_FRONTEND"
            if len(ws_names) > 1 or any("@" in v for v in workspace_files.values()):
                return "BACKEND_OOP"

        text = f"{title or ''} {statement or ''}".lower()
        if any(
            cue in text
            for cue in (
                "@restcontroller",
                "@service",
                "@repository",
                "@entity",
                "spring boot",
                "asp.net",
                "aspnet",
                "[apicontroller]",
                "webapplication.createbuilder",
                "dbcontext",
                "fastapi",
                "collector.of",
                "object-oriented",
                "design class",
                "rest api",
            )
        ):
            return "BACKEND_OOP"

        return "ALGORITHMIC_CP"

    @classmethod
    def evaluate_constraints(cls, constraints_str: str, language: str = "cpp") -> Dict[str, Any]:
        """
        Extracts numbers from constraints text and recommends feasible Big-O / execution bounds.
        """
        lang = (language or "cpp").lower().strip()
        if lang in cls.SQL_LANGUAGES:
            return {
                "detected_max_n": None,
                "recommended_complexity": "Set-based Relational Query",
                "rationale": "Declarative SQL execution; match exact column projections, join semantics, and deterministic ORDER BY.",
            }
        if lang in cls.WEB_LANGUAGES:
            return {
                "detected_max_n": None,
                "recommended_complexity": "Declarative Markup / Styling",
                "rationale": "Web frontend declarative/layout task; prioritize semantic DOM structure, selectors, and responsiveness.",
            }

        if not constraints_str:
            return {
                "detected_max_n": None,
                "recommended_complexity": "O(N) or O(N log N)",
                "rationale": "No specific constraint limits provided; assume standard N <= 10^5.",
            }

        text = constraints_str.lower()

        # Check for 10^x notation or standard numbers
        power_match = re.search(r"10\^(\d+)", text)
        max_n = None
        if power_match:
            exponent = int(power_match.group(1))
            max_n = 10 ** exponent
        else:
            # Look for numbers like 100000, 200000, 1000
            numbers = re.findall(r"\b\d{2,10}\b", text)
            if numbers:
                max_n = max(int(n) for n in numbers)

        if max_n is None:
            return {
                "detected_max_n": None,
                "recommended_complexity": "O(N) or O(N log N)",
                "rationale": "Unable to extract exact scalar limit; target O(N) or O(N log N).",
            }

        # Estimate feasible complexity for ~1-second CPU budget (10^8 ops)
        if max_n <= 12:
            rec = "O(N!) or O(2^N)"
            rat = f"N is very small ({max_n}); factorial or exponential backtracking is feasible."
        elif max_n <= 25:
            rec = "O(2^N) or O(N * 2^N)"
            rat = f"N is small ({max_n}); bitmask DP or exponential subsets are feasible."
        elif max_n <= 500:
            rec = "O(N^3) or O(N^2)"
            rat = f"N <= {max_n}; cubic O(N^3) Floyd-Warshall or matrix operations will pass."
        elif max_n <= 5000:
            rec = "O(N^2) or O(N log N)"
            rat = f"N <= {max_n}; quadratic O(N^2) nested loops will comfortably execute in < 1s."
        elif max_n <= 500_000:
            rec = "O(N log N) or O(N)"
            rat = f"N <= {max_n}; quadratic O(N^2) will TLE. Must use linearithmic or linear algorithms."
        else:
            rec = "O(N) or O(log N) or O(1)"
            rat = f"N is large ({max_n}); requires linear stream or mathematical O(1)/O(log N) approach."

        return {
            "detected_max_n": max_n,
            "recommended_complexity": rec,
            "rationale": rat,
        }

    @classmethod
    def analyze_graph_taxonomy(cls, title: str, statement: str) -> Dict[str, Any]:
        """
        Detects whether a problem involves directed graphs, rooted trees, or dual-parent edges (LeetCode 685).
        Returns classification and algorithmic directives.
        """
        full_text = f"{title or ''} {statement or ''}".lower()
        is_directed = any(w in full_text for w in [
            "directed", "directed graph", "parent", "in-degree", "out-degree",
            "directed cycle", "rooted tree", "arborescence", "ancestor", "descendant"
        ])
        is_redundant_connection = "redundant connection" in full_text or ("redundant" in full_text and "edge" in full_text)
        is_dual_parent_tree = is_directed and ("tree" in full_text or "root" in full_text or is_redundant_connection)

        guidance = ""
        if is_dual_parent_tree:
            guidance = (
                "\n\nCRITICAL ALGORITHMIC TAXONOMY — DIRECTED ROOTED TREE / REDUNDANT CONNECTION II:\n"
                "- This problem is a DIRECTED graph rooted tree problem (similar to LeetCode 685).\n"
                "- DO NOT use naive undirected Disjoint Set Union (DSU) directly on all edges!\n"
                "- REQUIRED DUAL-CONDITION LOGIC:\n"
                "  1. Track in-degrees and incoming parents for every node.\n"
                "  2. If a node has TWO incoming edges (cand1 and cand2):\n"
                "     * Temporarily skip cand2, test remaining edges with DSU or topological sort.\n"
                "     * If skipping cand2 leaves no directed cycles and all nodes connected, cand2 is the answer.\n"
                "     * Otherwise, cand1 is the answer.\n"
                "  3. If NO node has two incoming edges (pure directed cycle):\n"
                "     * Standard cycle detection identifies the edge creating the cycle.\n"
            )
        elif is_directed:
            guidance = (
                "\n\nALGORITHMIC TAXONOMY — DIRECTED GRAPH:\n"
                "- Edges are directed (u -> v). Use topological sorting (Kahn's or DFS), Kosaraju/Tarjan for SCCs, "
                "or directed cycle detection. Do not treat edges as bidirectional.\n"
            )

        return {
            "is_directed": is_directed,
            "is_dual_parent_tree": is_dual_parent_tree,
            "guidance": guidance,
        }

