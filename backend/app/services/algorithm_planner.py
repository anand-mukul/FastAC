"""
FastAC — Algorithm Planning Engine
Recommends optimal algorithmic paradigms, suitable data structures, and evaluates trade-offs.
"""

from typing import Dict, Any, Optional
from app.services.constraint_analyzer import ConstraintAnalyzer


class AlgorithmPlanner:
    """
    Assists in planning algorithm selection by analyzing problem archetype,
    feasible bounds, and suitable domain structures.
    """

    ALGORITHM_FAMILIES = [
        "Direct Streaming / Simulation",
        "Two Pointers & Sliding Window",
        "Binary Search on Answer / Array",
        "Sorting & Coordinate Compression",
        "Prefix Sums & Difference Arrays",
        "Hashing & Frequency Map",
        "Greedy Choice Strategy",
        "Dynamic Programming (1D / 2D / Bitmask)",
        "Breadth-First Search & Depth-First Search",
        "Dijkstra & Shortest Path",
        "Disjoint Set Union (DSU / Union-Find)",
        "Segment Tree / Fenwick Tree (Binary Indexed Tree)",
        "Number Theory & Modular Arithmetic",
        "Bit Manipulation",
    ]

    @classmethod
    def plan_algorithm(
        cls,
        problem_statement: str,
        constraints: str,
        language: str = "cpp",
        title: str = "",
        target_filename: Optional[str] = None,
        workspace_files: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        """
        Derives domain-appropriate algorithmic/architectural suggestions and complexity budget.
        """
        archetype = ConstraintAnalyzer.classify_problem_archetype(
            language=language,
            title=title,
            statement=problem_statement,
            constraints=constraints,
            target_filename=target_filename,
            workspace_files=workspace_files,
        )
        budget = ConstraintAnalyzer.evaluate_constraints(constraints, language=language)

        if archetype == "SQL":
            return {
                "archetype": archetype,
                "complexity_budget": budget["recommended_complexity"],
                "budget_rationale": budget["rationale"],
                "candidate_families": ["Relational Joins / Filtering / Aggregation / Window Functions"],
                "suggested_data_structures": ["Normalized Tables / Indexes / CTEs / Explicit ORDER BY"],
            }
        if archetype == "WEB_FRONTEND":
            return {
                "archetype": archetype,
                "complexity_budget": budget["recommended_complexity"],
                "budget_rationale": budget["rationale"],
                "candidate_families": ["Semantic DOM Composition / State & Event Binding"],
                "suggested_data_structures": ["Component Hierarchy / Flexbox & Grid Layouts"],
            }

        text = (problem_statement or "").lower()

        suggested_families = []
        suggested_ds = []

        if any(w in text for w in ["sort", "order", "kth smallest", "median"]):
            suggested_families.append("Sorting & Greedy")
            suggested_ds.append("std::vector / Arrays.sort / TreeMap")

        if any(w in text for w in ["subarray", "substring", "continuous segment"]):
            suggested_families.append("Two Pointers / Sliding Window / Prefix Sums")
            suggested_ds.append("Prefix Sum Array / Hash Table")

        if any(w in text for w in ["minimum", "maximum", "optimal", "ways to", "number of ways"]):
            suggested_families.append("Dynamic Programming or Greedy")
            suggested_ds.append("DP memo table / vector")

        if any(w in text for w in ["graph", "grid", "shortest path", "connected", "island"]):
            suggested_families.append("BFS / DFS / Shortest Path")
            suggested_ds.append("Adjacency List / Queue")

        if not suggested_families:
            suggested_families.append(
                "Clean OOP / Modular Component Design"
                if archetype == "BACKEND_OOP"
                else "Direct Fast I/O Simulation / Linear Scan"
            )
            suggested_ds.append(
                "Encapsulated classes / Collections & Streams"
                if archetype == "BACKEND_OOP"
                else "Scalar variables / Fast I/O buffers"
            )

        return {
            "archetype": archetype,
            "complexity_budget": budget["recommended_complexity"],
            "budget_rationale": budget["rationale"],
            "candidate_families": suggested_families,
            "suggested_data_structures": suggested_ds,
        }

