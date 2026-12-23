"""
FastAC — Constraint Analyzer Service
Evaluates mathematical constraints and derives feasible computational complexity bounds.
"""

import re
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple


class ConstraintAnalyzer:
    """
    Analyzes input size limits and problem archetype to derive feasible execution
    and complexity guidance across CP, SQL, Web, and OOP/Backend domains.
    """

    SQL_LANGUAGES = {"sql", "mysql", "postgresql", "postgres", "plpgsql", "sqlite", "sqlite3", "mssql", "oracle", "plsql"}
    NOSQL_LANGUAGES = {"mongodb", "mongosh"}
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

        if lang in cls.NOSQL_LANGUAGES or fname.endswith(".mongodb"):
            return "NOSQL"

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

    @staticmethod
    def compact_problem_statement(text: str, max_chars: int = 24000) -> str:
        """
        Preserves both head narrative and tail specifications (Required APIs, Sample I/O,
        HTTP status tables, Expected Output) instead of slicing off trailing requirements.
        """
        if not text:
            return ""
        if len(text) <= max_chars:
            return text
        marker = "\n\n...[middle narrative trimmed; trailing requirements & test cases preserved]...\n\n"
        usable = max(1000, max_chars - len(marker))
        head_len = int(usable * 0.55)
        tail_len = usable - head_len
        head = text[:head_len]
        tail = text[-tail_len:]
        head_nl = head.rfind("\n")
        if head_nl > int(head_len * 0.7):
            head = head[:head_nl]
        tail_nl = tail.find("\n")
        if 0 <= tail_nl < int(tail_len * 0.2):
            tail = tail[tail_nl + 1 :]
        return f"{head.rstrip()}{marker}{tail.lstrip()}"

    @classmethod
    def extract_requirement_contract(
        cls,
        title: str = "",
        statement: str = "",
        constraints: str = "",
        input_format: str = "",
        output_format: str = "",
        examples: Optional[Iterable[Any]] = None,
        test_cases_context: str = "",
        archetype: str = "",
        language: str = "cpp",
        starter_code: str = "",
        workspace_files: Optional[Dict[str, str]] = None,
    ) -> Dict[str, Any]:
        """
        Deterministically distills explicit question demands, API/HTTP status contracts,
        algorithmic/numeric invariants, and test expectations into high-priority directives
        without problem-specific hardcoding.
        """
        stmt = statement or ""
        cons = constraints or ""
        in_fmt = input_format or ""
        out_fmt = output_format or ""
        tests_txt = test_cases_context or ""
        ex_list = list(examples or [])

        ex_lines: List[str] = []
        for idx, eg in enumerate(ex_list[:8], 1):
            in_val = str(getattr(eg, "input", None) or (eg.get("input", "") if isinstance(eg, dict) else "")).strip()
            out_val = str(getattr(eg, "output", None) or (eg.get("output", "") if isinstance(eg, dict) else "")).strip()
            if in_val or out_val:
                ex_lines.append(f"  - Case {idx}: Input=`{in_val[:300]}` -> Expected=`{out_val[:300]}`")

        combined_corpus = "\n".join(part for part in (title, stmt, cons, in_fmt, out_fmt, tests_txt) if part)
        eff_arch = archetype or cls.classify_problem_archetype(
            language=language, title=title, statement=stmt, constraints=cons
        )

        # 1. Extract explicit HTTP route & status code expectations universally
        actual_mismatch_tail_re = re.compile(
            r"(?:,|\bbut\b)\s*(?:received|got|actual(?:ly)?(?:\s+received)?|instead\s+of)\s+(?:http\s+)?(?:status\s+)?\d{3}\b[^;\n]*",
            re.IGNORECASE,
        )
        route_specs: List[str] = []
        seen_routes: Set[str] = set()
        delete_statuses: Set[str] = set()
        line_route_re = re.compile(
            r"\b(GET|POST|PUT|PATCH|DELETE)\s+(/[A-Za-z0-9_./{}:-]+)",
            re.IGNORECASE,
        )
        status_re = re.compile(
            r"(?:expected\s+http\s+|http\s+(?:status\s+)?|status\s*(?:code)?\s*[:=]?\s*|returns?\s+)"
            r"(200|201|204|400|401|403|404|409|422|500)\b|\b(200\s+OK|201\s+Created|204\s+No\s+Content|401\s+Unauthorized|403\s+Forbidden|404\s+Not\s+Found|400\s+Bad\s+Request)\b",
            re.IGNORECASE,
        )
        for line in combined_corpus.splitlines():
            clean_ln = re.sub(r"\s+", " ", line).strip()
            if not clean_ln or len(clean_ln) > 350:
                continue
            expected_only_ln = actual_mismatch_tail_re.sub("", clean_ln).strip()
            rm = line_route_re.search(expected_only_ln)
            if rm:
                verb = rm.group(1).upper()
                path = rm.group(2)
                st_matches = [m.group(1) or m.group(2).split()[0] for m in status_re.finditer(expected_only_ln)]
                if verb == "DELETE":
                    for st in st_matches:
                        delete_statuses.add(st)
                    exp_m = re.search(r"expected\s+http\s+(200|201|204)", expected_only_ln, re.IGNORECASE)
                    if exp_m:
                        delete_statuses.add(exp_m.group(1))
                spec = f"{verb} {path}" + (f" -> HTTP {'/'.join(dict.fromkeys(st_matches))}" if st_matches else "")
                if spec not in seen_routes:
                    seen_routes.add(spec)
                    route_specs.append(f"  - {spec} (context: {clean_ln[:180]})")

        if "DELETE" in combined_corpus.upper():
            for blk_m in re.finditer(r"DELETE\b[^\n]{0,260}(?:\n[^\n]{0,160})?", combined_corpus, re.IGNORECASE):
                blk = actual_mismatch_tail_re.sub("", blk_m.group(0))
                for sm in re.finditer(r"(?:expected\s+http\s+|http\s+|status\s*[:=]?\s*)(200|204)\b|\b(200\s+OK|204\s+No\s+Content)\b", blk, re.IGNORECASE):
                    code_val = sm.group(1) or sm.group(2).split()[0]
                    delete_statuses.add(code_val)

        directives: List[str] = [
            "MANDATORY QUESTION DEMANDS & ACCEPTANCE CONTRACT (100% PRIORITY OVER FRAMEWORK DEFAULTS OR CODING HABITS):"
        ]

        is_api_context = eff_arch == "BACKEND_OOP" or bool(route_specs) or bool(
            re.search(r"\b(?:HTTP\s*(?:200|201|204|401|403|404)|@RestController|@DeleteMapping|\[HttpDelete\]|Endpoint|REST\s+API)\b", combined_corpus, re.I)
        )
        if is_api_context:
            if route_specs:
                directives.append("- EXPLICIT ENDPOINT & STATUS REQUIREMENTS EXTRACTED FROM QUESTION/TESTS:")
                directives.extend(route_specs[:16])
            del_note = ""
            if "200" in delete_statuses and "204" not in delete_statuses:
                del_note = " Notice the question/tests explicitly demand HTTP `200` (OK) for DELETE (`ResponseEntity.ok(...)` / `Ok(...)` / `status(200)`) — NEVER return `204 No Content`!"
            directives.append(
                "- STRICT HTTP STATUS & AUTH DISCIPLINE: Never substitute framework habits for what tests ask."
                " Return exact requested HTTP codes (`200` vs `201` vs `204`, `400` vs `404`). Do NOT default `DELETE` handlers to `204 No Content` unless `204` is explicitly requested — return `200 OK` when tests/statement expect `200` or leave success status open."
                f"{del_note} Enforce `401 Unauthorized` for missing/invalid credentials vs `403 Forbidden` for insufficient roles/permissions."
            )

        if eff_arch == "ALGORITHMIC_CP":
            budget = cls.evaluate_constraints(cons, language=language)
            directives.append(f"- ALGORITHMIC COMPLEXITY TARGET: {budget['recommended_complexity']} ({budget['rationale']})")
            cp_notes: List[str] = []
            if re.search(r"10\^(?:9|1[0-8])|100000000[079]|998244353|\b64[- ]?bit\b", combined_corpus, re.I):
                cp_notes.append("Use 64-bit integers (`long long` / `long`) for sums, products, and coordinates; apply stated modulo verbatim.")
            if re.search(r"\bprecision\b|\bdecimal|\b10\^-\d|fixed\s*point", combined_corpus, re.I):
                cp_notes.append("Format floating-point output to the exact precision demanded by the statement.")
            if re.search(r"\blexicograph|\bsorted\b|\bascending\b|\bdescending\b|\btie[- ]?break", combined_corpus, re.I):
                cp_notes.append("Preserve exact tie-breaking and sort ordering specified in the problem statement.")
            if cp_notes:
                directives.append("- CRITICAL CP INVARIANTS: " + " ".join(cp_notes))

        if eff_arch == "SQL":
            directives.append(
                "- SQL CONTRACT: Match exact column names, aliases, join semantics (`LEFT`/`FULL OUTER JOIN` null preservation), and deterministic `ORDER BY` matching Expected Output row order."
            )

        from app.services.db_uri_policy import classify_db_uri_context, extract_json_doc_schemas
        db_ctx = classify_db_uri_context(
            files=workspace_files,
            statement=stmt,
            test_cases_context=tests_txt,
            starter_code=starter_code,
        )
        if db_ctx["directives"]:
            directives.append("- DATABASE & URI CONTRACT:")
            directives.extend(f"  * {line}" for line in db_ctx["directives"])

        json_schemas = extract_json_doc_schemas(combined_corpus)
        if json_schemas:
            directives.append("- SAMPLE JSON DOCUMENT SCHEMAS (USE EXACT FIELD PATHS):")
            directives.extend(f"  * {sig}" for sig in json_schemas)

        if re.search(r"(?i)\b(?:CREATE\s+(?:TRIGGER|PROCEDURE|FUNCTION)|DELIMITER\s+//|DECLARE\s+\w+\s+CURSOR|PL/SQL|LANGUAGE\s+plpgsql)\b", combined_corpus):
            directives.append("- PROCEDURAL SQL / ADBMS CONTRACT: Follow the exact requested dialect syntax (`DELIMITER`, `BEGIN ... END`, `NEW`/`OLD`, cursors, or `PL/pgSQL`) without simplifying to SQLite.")
        elif re.search(r"(?i)\b(?:aggregation|aggregate\s*\(|\$lookup|\$group|\$unwind|\$match)\b", combined_corpus):
            directives.append("- MONGODB AGGREGATION CONTRACT: Emit valid `mongosh` pipeline stages matching exact collection and dotted field names from the sample documents.")

        if cons.strip():
            directives.append(f"- EXPLICIT CONSTRAINTS SUMMARY: {cls.compact_problem_statement(cons.strip(), max_chars=1800)}")
        if out_fmt.strip():
            directives.append(f"- EXACT OUTPUT / RESPONSE EXPECTATION: {cls.compact_problem_statement(out_fmt.strip(), max_chars=1800)}")
        if ex_lines:
            directives.append("- SAMPLE CASES TO TRACE & SATISFY 100%:")
            directives.extend(ex_lines)
        if tests_txt.strip():
            directives.append(
                "- VISIBLE PLATFORM TESTS / FAILURE ASSERTIONS (MUST PASS EVERY CASE):\n"
                + cls.compact_problem_statement(tests_txt.strip(), max_chars=4500)
            )

        return {
            "archetype": eff_arch,
            "prompt_block": "\n".join(directives),
            "route_specs": route_specs,
            "explicit_delete_statuses": sorted(delete_statuses),
            "db_uri_warnings": db_ctx["warnings"],
        }

