"""
FastAC — Universal Pre-Return Verification & Self-Repair Harness
Provides static AST syntax checking (`tree-sitter-language-pack`), SQL dialect/AST
validation (`sqlglot`), Java JLS §7.6 filename compliance checks, and safe read-only
in-memory SQLite fixture dry-run comparison against extracted Expected Output tables.
Zero problem-specific hardcoding.
"""

from __future__ import annotations

import re
import sqlite3
import time
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from app.schemas.problem import ProblemRequest
from app.schemas.solution import SolutionResponse
from app.services.constraint_analyzer import ConstraintAnalyzer
from app.services.starter_fidelity import StarterFidelityEngine

try:
    import sqlglot
    from sqlglot import errors as sqlglot_errors
    from sqlglot import exp as sqlglot_exp

    HAS_SQLGLOT = True
except ImportError:
    sqlglot = None  # type: ignore
    sqlglot_errors = None  # type: ignore
    sqlglot_exp = None  # type: ignore
    HAS_SQLGLOT = False

try:
    import tree_sitter_language_pack as tlp
    from tree_sitter import Parser

    HAS_TREE_SITTER = True
except ImportError:
    tlp = None  # type: ignore
    Parser = None  # type: ignore
    HAS_TREE_SITTER = False


_EXTENSION_TO_TS_LANG: Dict[str, str] = {
    ".java": "java",
    ".cs": "csharp",
    ".py": "python",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".hh": "cpp",
    ".c": "c",
    ".h": "c",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".tsx": "tsx",
    ".go": "go",
    ".sql": "sql",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
}

_LANG_NAME_TO_TS_LANG: Dict[str, str] = {
    "java": "java",
    "csharp": "csharp",
    "c#": "csharp",
    "cs": "csharp",
    "c_sharp": "csharp",
    "dotnet": "csharp",
    "aspnet": "csharp",
    "python": "python",
    "python3": "python",
    "py": "python",
    "cpp": "cpp",
    "c++": "cpp",
    "c": "c",
    "javascript": "javascript",
    "js": "javascript",
    "node": "javascript",
    "typescript": "typescript",
    "ts": "typescript",
    "tsx": "tsx",
    "jsx": "javascript",
    "go": "go",
    "golang": "go",
    "sql": "sql",
    "mysql": "sql",
    "postgresql": "sql",
    "postgres": "sql",
    "sqlite": "sql",
    "sqlite3": "sql",
    "html": "html",
    "css": "css",
}

_DIALECT_TO_SQLGLOT: Dict[str, Optional[str]] = {
    "sql": None,
    "mysql": "mysql",
    "postgresql": "postgres",
    "postgres": "postgres",
    "sqlite": "sqlite",
    "sqlite3": "sqlite",
    "tsql": "tsql",
    "mssql": "tsql",
    "oracle": "oracle",
    "plsql": "oracle",
}

_TABLE_NAME_STOPWORDS = {
    "table",
    "tables",
    "schema",
    "schemas",
    "input",
    "inputs",
    "output",
    "outputs",
    "expected",
    "sample",
    "example",
    "examples",
    "data",
    "given",
    "following",
    "below",
    "above",
    "note",
    "notes",
    "explanation",
    "query",
    "task",
    "result",
    "results",
}

_PARSER_CACHE: Dict[str, Any] = {}


@dataclass
class ExtractedTable:
    name: Optional[str]
    headers: List[str]
    rows: List[List[str]]
    is_expected: bool = False


@dataclass
class VerificationResult:
    passed: bool
    issues: List[str] = field(default_factory=list)
    actual_preview: str = ""
    expected_preview: str = ""

    @property
    def error_report(self) -> str:
        return "\n".join(f"- {issue}" for issue in self.issues)


class VerificationHarness:
    """Runs fast pre-return AST + SQL dry-run verification without arbitrary code execution."""

    @staticmethod
    def resolve_ts_language(language: Optional[str], filename: Optional[str] = None) -> Optional[str]:
        """Maps language + optional file extension to a canonical tree-sitter-language-pack identifier."""
        if filename:
            lower_fn = filename.lower().strip()
            for ext, ts_lang in _EXTENSION_TO_TS_LANG.items():
                if lower_fn.endswith(ext):
                    return ts_lang
        if language:
            norm = language.lower().strip()
            return _LANG_NAME_TO_TS_LANG.get(norm)
        return None

    @staticmethod
    def _get_ts_parser(ts_lang: str) -> Optional[Any]:
        if not HAS_TREE_SITTER:
            return None
        if ts_lang in _PARSER_CACHE:
            return _PARSER_CACHE[ts_lang]
        try:
            lang_obj = tlp.get_language(ts_lang)
            parser = Parser(lang_obj)
            _PARSER_CACHE[ts_lang] = parser
            return parser
        except Exception:
            return None

    @classmethod
    def _collect_ts_errors(cls, node: Any, source_lines: List[str], out: List[str], limit: int = 3) -> None:
        if len(out) >= limit or node is None:
            return
        if node.type == "ERROR" or getattr(node, "is_missing", False):
            line_num = int(node.start_point[0]) + 1
            snippet = source_lines[line_num - 1].strip() if 0 <= line_num - 1 < len(source_lines) else ""
            kind = "Missing token" if getattr(node, "is_missing", False) else "Syntax error"
            label = f"Line {line_num}: {kind} near `{snippet[:80]}`"
            if label not in out:
                out.append(label)
            return
        for child in getattr(node, "children", ()) or ():
            cls._collect_ts_errors(child, source_lines, out, limit=limit)
            if len(out) >= limit:
                return

    @staticmethod
    def check_balanced_delimiters(code: str, ts_lang: Optional[str] = None) -> List[str]:
        """Comment- and string-aware fallback check for unbalanced (), [], {} when AST parser is unavailable."""
        lang = (ts_lang or "").lower()
        if lang == "html":
            return []

        check_braces_brackets = lang != "sql"
        pairs = {"(": ")"}
        if check_braces_brackets:
            pairs["{"] = "}"
            pairs["["] = "]"
        closers = {v: k for k, v in pairs.items()}
        stack: List[Tuple[str, int]] = []

        n = len(code)
        i = 0
        line = 1
        has_slash_comments = lang in ("java", "cpp", "c", "javascript", "typescript", "tsx", "go", "css", "csharp", "c_sharp")
        has_hash_comments = lang == "python"
        has_dash_comments = lang == "sql"
        has_backtick = lang in ("javascript", "typescript", "tsx", "go")

        while i < n:
            ch = code[i]
            if ch == "\n":
                line += 1
                i += 1
                continue

            # Line comments
            if has_slash_comments and code.startswith("//", i):
                nl = code.find("\n", i)
                i = n if nl == -1 else nl
                continue
            if has_hash_comments and ch == "#":
                nl = code.find("\n", i)
                i = n if nl == -1 else nl
                continue
            if has_dash_comments and code.startswith("--", i):
                nl = code.find("\n", i)
                i = n if nl == -1 else nl
                continue

            # Block comments
            if (has_slash_comments or has_dash_comments) and code.startswith("/*", i):
                end = code.find("*/", i + 2)
                if end == -1:
                    return [f"Line {line}: Unclosed block comment '/*'."]
                line += code.count("\n", i, end + 2)
                i = end + 2
                continue

            # Triple-quoted Python strings
            if lang == "python" and (code.startswith('"""', i) or code.startswith("'''", i)):
                quote3 = code[i : i + 3]
                j = i + 3
                while j < n:
                    if code[j] == "\\" and j + 1 < n:
                        if code[j + 1] == "\n":
                            line += 1
                        j += 2
                        continue
                    if code.startswith(quote3, j):
                        j += 3
                        break
                    if code[j] == "\n":
                        line += 1
                    j += 1
                i = j
                continue

            # Single / double / backtick strings
            if ch in ('"', "'") or (has_backtick and ch == "`"):
                quote = ch
                j = i + 1
                while j < n:
                    c2 = code[j]
                    if quote == "'" and lang == "sql" and c2 == "'" and j + 1 < n and code[j + 1] == "'":
                        j += 2
                        continue
                    if c2 == "\\" and quote != "`" and j + 1 < n and lang != "sql":
                        if code[j + 1] == "\n":
                            line += 1
                        j += 2
                        continue
                    if quote == "`" and c2 == "\\" and j + 1 < n:
                        j += 2
                        continue
                    if c2 == "\n":
                        line += 1
                        if quote != "`":
                            j += 1
                            break
                    if c2 == quote:
                        j += 1
                        break
                    j += 1
                i = j
                continue

            if ch in pairs:
                stack.append((ch, line))
            elif ch in closers:
                if not stack:
                    return [f"Line {line}: Unexpected closing delimiter '{ch}'."]
                opener, _ = stack.pop()
                if pairs[opener] != ch:
                    return [f"Line {line}: Mismatched delimiter '{ch}' (expected '{pairs[opener]}')."]
            i += 1

        if stack:
            opener, open_line = stack[-1]
            return [f"Line {open_line}: Unclosed delimiter '{opener}'."]
        return []

    @classmethod
    def verify_ast_syntax(
        cls,
        code: str,
        language: str,
        filename: Optional[str] = None,
        starter_code: Optional[str] = None,
    ) -> List[str]:
        """
        Validates syntax using tree-sitter (and Java JLS §7.6 for named .java files),
        falling back cleanly to comment/string-aware delimiter validation when offline.
        Skips false positives if partial starter template itself was non-standalone text.
        """
        issues: List[str] = []
        if not code or not code.strip():
            return ["Generated code is empty."]

        ts_lang = cls.resolve_ts_language(language, filename=filename)

        # 1. Java compilation unit + package contract check
        if ts_lang == "java":
            if filename:
                base = filename.replace("\\", "/").split("/")[-1].strip()
                m = re.match(r"^([A-Za-z_$][A-Za-z0-9_$]*)\.java$", base)
                if m:
                    expected_stem = m.group(1)
                    types = StarterFidelityEngine.extract_top_level_types(code, language="java")
                    bad_pub = [t["name"] for t in types if t["is_public"] and t["name"] != expected_stem]
                    if bad_pub:
                        issues.append(
                            f"Java file '{base}' declares `public class {bad_pub[0]}` which violates JLS §7.6 "
                            f"(must be named `{expected_stem}` or non-public)."
                        )

            expected_pkg = (
                StarterFidelityEngine.infer_java_package_from_path(filename)
                or StarterFidelityEngine.extract_java_package(starter_code or "")
            )
            if expected_pkg:
                actual_pkg = StarterFidelityEngine.extract_java_package(code)
                if not actual_pkg:
                    issues.append(
                        f"Java file '{filename or 'target'}' omitted required `package {expected_pkg};` declaration."
                    )
                elif actual_pkg != expected_pkg:
                    is_test = bool(filename and filename.lower().endswith(("test.java", "tests.java", "testcase.java")))
                    if not is_test:
                        issues.append(
                            f"Java file '{filename or 'target'}' declared `package {actual_pkg};`, "
                            f"expected `package {expected_pkg};`."
                        )

        # 2. Tree-sitter parse check (with offline structural fallback if grammar is unavailable)
        if ts_lang:
            parser = cls._get_ts_parser(ts_lang) if HAS_TREE_SITTER else None
            skip_ast_check = False
            if starter_code and starter_code.strip():
                meta = StarterFidelityEngine.analyze_starter_template(starter_code, language=language)
                if meta.get("is_partial_harness"):
                    if parser is not None:
                        try:
                            st_tree = parser.parse(starter_code.encode("utf-8"))
                            if st_tree.root_node.has_error:
                                skip_ast_check = True
                        except Exception:
                            skip_ast_check = True
                    elif cls.check_balanced_delimiters(starter_code, ts_lang):
                        skip_ast_check = True

            if not skip_ast_check:
                if parser is not None:
                    try:
                        tree = parser.parse(code.encode("utf-8"))
                        if tree.root_node.has_error:
                            found: List[str] = []
                            cls._collect_ts_errors(tree.root_node, code.splitlines(), found, limit=3)
                            prefix = f"[{filename}] " if filename else ""
                            if found:
                                issues.extend(f"{prefix}{msg}" for msg in found)
                            else:
                                issues.append(f"{prefix}Syntax tree error detected by {ts_lang} parser.")
                    except Exception:
                        pass
                else:
                    delim_issues = cls.check_balanced_delimiters(code, ts_lang)
                    prefix = f"[{filename}] " if filename else ""
                    issues.extend(f"{prefix}{msg}" for msg in delim_issues)

        return issues

    @classmethod
    def verify_explicit_http_contracts(
        cls,
        code: str,
        filename: str = "",
        language: str = "java",
        problem_text: str = "",
        test_cases_context: str = "",
    ) -> List[str]:
        """
        Deterministically detects unambiguous REST HTTP status contradictions
        between explicit question/test expectations (e.g. `Expected HTTP 200` on DELETE)
        and generated controller code (e.g. returning `204 No Content`).
        """
        if not code or not (problem_text or test_cases_context):
            return []

        lang = (language or "").lower().strip()
        if lang not in ("java", "csharp", "cs", "typescript", "javascript", "python"):
            return []

        contract = ConstraintAnalyzer.extract_requirement_contract(
            statement=problem_text,
            test_cases_context=test_cases_context,
            archetype="BACKEND_OOP",
            language=lang,
        )
        del_statuses = set(contract.get("explicit_delete_statuses") or [])
        if "200" not in del_statuses or "204" in del_statuses:
            return []

        # Inspect DELETE endpoint handlers safely across Spring Boot / ASP.NET / Express / FastAPI
        delete_handler_re = re.compile(
            r"(?:@DeleteMapping|@RequestMapping\([^\)]*RequestMethod\.DELETE|\[HttpDelete|app\.delete\s*\(|router\.delete\s*\(|@app\.delete|@router\.delete)"
            r"[\s\S]{0,900}?"
            r"(?:ResponseEntity\s*\.\s*noContent\s*\(|HttpStatus\s*\.\s*NO_CONTENT|\bNoContent\s*\(|\bstatus\s*\(\s*204\s*\)|status_code\s*=\s*204)",
            re.IGNORECASE,
        )
        if delete_handler_re.search(code):
            return [
                f"HTTP contract mismatch in '{filename or 'controller'}': problem/tests explicitly expect HTTP 200 OK on DELETE, "
                "but the DELETE handler returns 204 No Content. Change the DELETE response to HTTP 200 OK "
                "(e.g., ResponseEntity.ok(...) in Spring Boot, Ok(...) in ASP.NET Core, or status(200) in Node/Python)."
            ]
        return []

    # Universal Markdown / Box-Drawing Table Parser + SQLite Sandbox Oracle

    @staticmethod
    def _strip_markdown_decorations(text: str) -> str:
        s = re.sub(r"[`*_#>\[\]]", "", text).strip()
        s = re.sub(r"\s+", " ", s)
        return s

    @classmethod
    def _infer_preceding_table_meta(cls, context_lines: List[str]) -> Tuple[Optional[str], bool]:
        """Infers `(table_name, is_expected_output)` from lines immediately preceding a table."""
        is_expected = False
        candidate_name: Optional[str] = None

        for raw_ln in reversed(context_lines):
            clean = cls._strip_markdown_decorations(raw_ln).strip()
            if not clean:
                continue
            low = clean.lower()

            if any(k in low for k in ("expected output", "sample output", "desired output", "output table")):
                is_expected = True
                break

            if re.match(r"^(?:output|sample output|expected)\s*:?$", low):
                is_expected = True
                break

            # Look for patterns like "Table: orders", "1. customers table:", "orders:"
            m = re.match(
                r"^(?:\d+[\.\)]\s*)?(?:table\s*:?\s*)?([A-Za-z_][A-Za-z0-9_]*)(?:\s+table)?\s*:?$",
                clean,
                re.I,
            )
            if m:
                ident = m.group(1)
                if ident.lower() not in _TABLE_NAME_STOPWORDS and not re.match(r"^query\d*$", ident, re.I):
                    candidate_name = ident
                    break

            m_inline = re.search(r"\btable\s*:?\s*([A-Za-z_][A-Za-z0-9_]*)\b", clean, re.I)
            if m_inline:
                ident = m_inline.group(1)
                if ident.lower() not in _TABLE_NAME_STOPWORDS:
                    candidate_name = ident
                    break

        return candidate_name, is_expected

    @staticmethod
    def _is_pipe_separator_line(line: str) -> bool:
        inner = line.strip().strip("|").replace("|", "").replace(":", "").replace("-", "").strip()
        return inner == ""

    @staticmethod
    def _is_box_border_line(line: str) -> bool:
        stripped = line.strip()
        if not stripped:
            return False
        if re.match(r"^[┌┬┐├┼┤└┴┘─\-+\s]+$", stripped):
            return True
        return False

    @classmethod
    def extract_tables_from_text(cls, text: str, force_expected: bool = False) -> List[ExtractedTable]:
        """
        Extracts both Markdown pipe tables (`| a | b |`) and Unicode/ASCII box-drawing tables
        (`┌─┬─┐` / `│ a │ b │` / `+---+`) generically in document order.
        """
        if not text or not text.strip():
            return []

        lines = text.splitlines()
        n = len(lines)
        tables: List[ExtractedTable] = []
        expected_section_active = force_expected

        i = 0
        while i < n:
            stripped = lines[i].strip()
            low_line = cls._strip_markdown_decorations(stripped).lower()
            if any(k in low_line for k in ("expected output", "sample output")):
                expected_section_active = True
            elif any(k in low_line for k in ("sample input", "input tables", "given tables", "schema", "task", "problem statement")):
                if not force_expected and "expected output" not in low_line:
                    expected_section_active = False

            # Case 1: Markdown pipe table or ASCII/Unicode data rows (`| ... |` or `│ ... │`)
            is_pipe_row = stripped.startswith("|") and stripped.endswith("|") and stripped.count("|") >= 2
            is_box_top = stripped.startswith(("┌", "+")) and ("─" in stripped or "-" in stripped)
            is_box_row = stripped.startswith("│") and stripped.endswith("│")

            if is_box_top or is_box_row:
                ctx = lines[max(0, i - 3) : i]
                tname, prec_expected = cls._infer_preceding_table_meta(ctx)
                headers: List[str] = []
                rows: List[List[str]] = []

                j = i
                while j < n:
                    s = lines[j].strip()
                    if not s:
                        j += 1
                        break
                    if cls._is_box_border_line(s):
                        if s.startswith(("└", "+")) and headers:
                            # If followed by another box table immediately on next non-empty line, close current table
                            j += 1
                            break
                        j += 1
                        continue
                    if s.startswith(("│", "|")):
                        sep = "│" if "│" in s else "|"
                        parts = [c.strip() for c in s.strip(sep).split(sep)]
                        if not headers:
                            headers = parts
                        else:
                            if len(parts) == len(headers):
                                rows.append(parts)
                        j += 1
                        continue
                    break

                if headers and (rows or expected_section_active or prec_expected or tname):
                    tables.append(
                        ExtractedTable(
                            name=tname,
                            headers=headers,
                            rows=rows,
                            is_expected=force_expected or prec_expected or expected_section_active,
                        )
                    )
                i = max(j, i + 1)
                continue

            if is_pipe_row:
                ctx = lines[max(0, i - 3) : i]
                tname, prec_expected = cls._infer_preceding_table_meta(ctx)
                raw_block: List[str] = []
                j = i
                while j < n:
                    s = lines[j].strip()
                    if s.startswith("|") and s.endswith("|") and s.count("|") >= 2:
                        raw_block.append(s)
                        j += 1
                    else:
                        break

                parsed_rows: List[List[str]] = []
                for idx_row, rb in enumerate(raw_block):
                    if idx_row == 1 and cls._is_pipe_separator_line(rb):
                        continue
                    if cls._is_pipe_separator_line(rb):
                        continue
                    parsed_rows.append([c.strip() for c in rb.strip("|").split("|")])

                if len(parsed_rows) >= 2:
                    headers = parsed_rows[0]
                    body = [r for r in parsed_rows[1:] if len(r) == len(headers)]
                    tables.append(
                        ExtractedTable(
                            name=tname,
                            headers=headers,
                            rows=body,
                            is_expected=force_expected or prec_expected or expected_section_active,
                        )
                    )
                i = max(j, i + 1)
                continue

            i += 1

        return tables

    @staticmethod
    def _dedupe_tables(tables: List[ExtractedTable]) -> List[ExtractedTable]:
        seen = set()
        out: List[ExtractedTable] = []
        for t in tables:
            sig = (tuple(h.lower() for h in t.headers), tuple(tuple(r) for r in t.rows), t.is_expected)
            if sig in seen:
                continue
            seen.add(sig)
            out.append(t)
        return out

    @staticmethod
    def _coerce_sql_cell(raw: str) -> Any:
        val = (raw or "").strip()
        if val.upper() in ("NULL", "NONE", "N/A", "NA", "<NULL>"):
            return None
        if re.fullmatch(r"-?\d+", val):
            try:
                return int(val)
            except ValueError:
                return val
        if re.fullmatch(r"-?\d+\.\d+", val):
            try:
                return float(val)
            except ValueError:
                return val
        return val

    @classmethod
    def _infer_column_sql_type(cls, rows: List[List[str]], col_idx: int) -> str:
        coerced = [
            cls._coerce_sql_cell(r[col_idx])
            for r in rows
            if col_idx < len(r) and cls._coerce_sql_cell(r[col_idx]) is not None
        ]
        if not coerced:
            return "TEXT"
        if all(isinstance(v, int) for v in coerced):
            return "INTEGER"
        if all(isinstance(v, (int, float)) for v in coerced):
            return "REAL"
        return "TEXT"

    @classmethod
    def _format_cell_for_compare(cls, val: Any) -> str:
        if val is None:
            return "NULL"
        if isinstance(val, float):
            if val.is_integer():
                return str(int(val))
            return f"{val:.6f}".rstrip("0").rstrip(".")
        s = str(val).strip()
        if s.upper() == "NULL":
            return "NULL"
        if re.fullmatch(r"-?\d+\.\d+", s):
            try:
                f = float(s)
                if f.is_integer():
                    return str(int(f))
                return f"{f:.6f}".rstrip("0").rstrip(".")
            except ValueError:
                pass
        return s

    @classmethod
    def _format_table_preview(cls, headers: List[str], rows: List[Tuple[Any, ...]], max_rows: int = 12) -> str:
        lines = [" | ".join(headers)]
        for r in rows[:max_rows]:
            lines.append(" | ".join(cls._format_cell_for_compare(c) for c in r))
        if len(rows) > max_rows:
            lines.append(f"... ({len(rows)} total rows)")
        return "\n".join(lines)

    @staticmethod
    def _sanitize_ident(ident: str) -> str:
        cleaned = re.sub(r"[^A-Za-z0-9_]", "_", (ident or "").strip())
        if not cleaned or cleaned[0].isdigit():
            cleaned = f"col_{cleaned}"
        return cleaned

    @classmethod
    def _map_unnamed_tables_from_ast(
        cls,
        input_tables: List[ExtractedTable],
        parsed_stmts: List[Any],
    ) -> List[ExtractedTable]:
        """Assigns table names to unnamed extracted schema tables using referenced SQL AST table names."""
        if not parsed_stmts or not HAS_SQLGLOT:
            return input_tables

        referenced: List[str] = []
        for stmt in parsed_stmts:
            for tbl in stmt.find_all(sqlglot_exp.Table):
                if tbl.name and tbl.name not in referenced:
                    referenced.append(tbl.name)

        used_names = {t.name.lower() for t in input_tables if t.name}
        unassigned_names = [r for r in referenced if r.lower() not in used_names]
        if not unassigned_names:
            return input_tables

        for t in input_tables:
            if t.name:
                continue
            best_name = None
            # Prefer a referenced table whose name appears cleanly as prefix of first column (e.g. product_id -> products)
            first_col = t.headers[0].lower() if t.headers else ""
            for cand in unassigned_names:
                c_low = cand.lower().rstrip("s")
                if first_col.startswith(c_low):
                    best_name = cand
                    break
            if not best_name and len(unassigned_names) == 1:
                best_name = unassigned_names[0]
            if best_name:
                t.name = best_name
                unassigned_names.remove(best_name)
        return input_tables

    _PROCEDURAL_SQL_RE = re.compile(
        r"(?im)(?:\bDELIMITER\s+\S+|\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:PROCEDURE|FUNCTION|TRIGGER)\b|"
        r"\bDECLARE\s+\w+\s+CURSOR\b|\bLANGUAGE\s+plpgsql\b|\$\$|^\s*/\s*$|\bSIGNAL\s+SQLSTATE\b|"
        r"\bBEGIN\s+TRANSACTION\b|\bSAVEPOINT\b)"
    )
    _VALID_MONGO_STAGES = {
        "$match", "$group", "$project", "$sort", "$limit", "$skip", "$unwind", "$lookup",
        "$count", "$addFields", "$set", "$unset", "$facet", "$bucket", "$bucketAuto",
        "$sortByCount", "$out", "$merge", "$replaceRoot", "$replaceWith", "$graphLookup",
        "$redact", "$sample", "$unionWith", "$geoNear", "$fill", "$setWindowFields",
    }

    @classmethod
    def _extract_top_level_mongo_stages(cls, code: str) -> List[str]:
        stages: List[str] = []
        for match in re.finditer(r"\.aggregate\s*\(\s*\[", code):
            idx = match.end()
            n = len(code)
            bracket_depth = 1
            brace_depth = 0
            quote: Optional[str] = None
            while idx < n and bracket_depth > 0:
                ch = code[idx]
                if quote:
                    if ch == "\\":
                        idx += 2
                        continue
                    if ch == quote:
                        quote = None
                else:
                    if ch in ("'", '"', "`"):
                        quote = ch
                    elif ch == "[":
                        bracket_depth += 1
                    elif ch == "]":
                        bracket_depth -= 1
                    elif ch == "{":
                        if bracket_depth == 1 and brace_depth == 0:
                            key_m = re.match(r"\s*['\"]?(\$[a-zA-Z]+)['\"]?\s*:", code[idx + 1 : idx + 64])
                            if key_m:
                                stages.append(key_m.group(1))
                        brace_depth += 1
                    elif ch == "}":
                        brace_depth = max(0, brace_depth - 1)
                idx += 1
        return stages

    @classmethod
    def verify_mongodb_query(cls, code: str) -> List[str]:
        issues = cls.check_balanced_delimiters(code, "javascript")
        for stage in cls._extract_top_level_mongo_stages(code):
            if stage not in cls._VALID_MONGO_STAGES:
                issues.append(f"Unknown MongoDB aggregation stage `{stage}`.")
        return issues

    @classmethod
    def verify_java_cross_file_calls(cls, files: Dict[str, str]) -> List[str]:
        issues: List[str] = []
        object_methods = {"equals", "hashCode", "toString", "getClass", "notify", "notifyAll", "wait"}
        service_methods: Dict[str, set[str]] = {}
        inherited_services: set[str] = set()
        for path, code in files.items():
            if not path.lower().endswith(".java"):
                continue
            cls_match = re.search(r"\b(?:class|interface)\s+([A-Za-z0-9_]*Service)\b([^\n{]*)", code)
            if cls_match:
                name = cls_match.group(1)
                tail = cls_match.group(2) or ""
                if re.search(r"\bextends\b", tail):
                    inherited_services.add(name)
                    continue
                methods = set(re.findall(r"\b(?:public|protected)?\s*[\w<>,\[\]\s]+\s+([a-zA-Z_][A-Za-z0-9_]*)\s*\(", code))
                methods -= {"if", "for", "while", "switch", "catch", "return", name}
                service_methods[name] = methods | object_methods
        if not service_methods:
            return issues
        for path, code in files.items():
            if not path.lower().endswith(".java") or "@RestController" not in code:
                continue
            for svc_type, field_name in re.findall(r"\b([A-Za-z0-9_]*Service)\s+([a-zA-Z_][A-Za-z0-9_]*)\s*[;,)]", code):
                if svc_type in inherited_services:
                    continue
                defined = service_methods.get(svc_type)
                if not defined:
                    continue
                for called in set(re.findall(rf"\b{re.escape(field_name)}\.([a-zA-Z_][A-Za-z0-9_]*)\s*\(", code)):
                    if called not in defined:
                        issues.append(f"`{path}` calls `{field_name}.{called}(...)` which is missing from `{svc_type}`.")
        return issues

    @classmethod
    def verify_sql_against_problem(
        cls,
        sql_code: str,
        problem: ProblemRequest,
    ) -> VerificationResult:
        """
        Verifies generated SQL via `sqlglot` AST parsing and (for non-procedural queries)
        a read-only SQLite `:memory:` dry-run against extracted problem tables.
        """
        issues: List[str] = []
        if not sql_code or not sql_code.strip():
            return VerificationResult(passed=False, issues=["Generated SQL code is empty."])

        if cls._PROCEDURAL_SQL_RE.search(sql_code):
            return VerificationResult(passed=True)

        lang_norm = (problem.language_dialect or problem.selected_language or "sql").lower().strip()
        read_dialect = _DIALECT_TO_SQLGLOT.get(lang_norm)

        parsed_stmts: List[Any] = []
        if HAS_SQLGLOT:
            try:
                raw_stmts = sqlglot.parse(sql_code, read=read_dialect)
                parsed_stmts = [s for s in raw_stmts if s is not None]
                if not parsed_stmts:
                    issues.append("No executable SQL statement found after parsing.")
                    return VerificationResult(passed=False, issues=issues)
            except sqlglot_errors.ParseError as pe:
                return VerificationResult(
                    passed=False,
                    issues=[f"SQL syntax error ({lang_norm}): {str(pe)[:250]}"],
                )

        # Extract input fixture tables and expected output tables universally
        raw_tables: List[ExtractedTable] = []
        if problem.problem_statement:
            raw_tables.extend(cls.extract_tables_from_text(problem.problem_statement, force_expected=False))
        if problem.input_format:
            raw_tables.extend(cls.extract_tables_from_text(problem.input_format, force_expected=False))
        for eg in problem.examples or []:
            if eg.input:
                raw_tables.extend(cls.extract_tables_from_text(eg.input, force_expected=False))
            if eg.output:
                raw_tables.extend(cls.extract_tables_from_text(eg.output, force_expected=True))
        if problem.output_format:
            raw_tables.extend(cls.extract_tables_from_text(problem.output_format, force_expected=True))

        all_tables = cls._dedupe_tables(raw_tables)
        input_tables = [t for t in all_tables if not t.is_expected]
        expected_tables = [t for t in all_tables if t.is_expected]

        if not input_tables:
            # No fixture tables found — AST syntax parse was clean, so return pass
            return VerificationResult(passed=True)

        input_tables = cls._map_unnamed_tables_from_ast(input_tables, parsed_stmts)
        named_inputs = [t for t in input_tables if t.name]
        if not named_inputs:
            return VerificationResult(passed=True)

        # Seed isolated SQLite :memory: database
        conn = sqlite3.connect(":memory:")
        actual_previews: List[str] = []
        expected_previews: List[str] = []
        try:
            cur = conn.cursor()
            for tbl in named_inputs:
                t_ident = cls._sanitize_ident(tbl.name or "tbl")
                col_defs = []
                col_idents = []
                for idx, h in enumerate(tbl.headers):
                    c_ident = cls._sanitize_ident(h)
                    col_idents.append(c_ident)
                    c_type = cls._infer_column_sql_type(tbl.rows, idx)
                    col_defs.append(f'"{c_ident}" {c_type}')
                cur.execute(f'DROP TABLE IF EXISTS "{t_ident}"')
                cur.execute(f'CREATE TABLE "{t_ident}" ({", ".join(col_defs)})')
                placeholders = ", ".join(["?"] * len(col_idents))
                col_list_sql = ", ".join(f'"{c}"' for c in col_idents)
                for row in tbl.rows:
                    vals = [cls._coerce_sql_cell(row[idx]) for idx in range(len(col_idents))]
                    cur.execute(f'INSERT INTO "{t_ident}" ({col_list_sql}) VALUES ({placeholders})', vals)
            conn.commit()

            # Install strict read-only authorizer & 0.5s deadline before executing LLM SQL
            deadline = time.monotonic() + 0.5

            def _authorizer(action: int, arg1: Any, arg2: Any, db_name: Any, trigger: Any) -> int:
                if action in (sqlite3.SQLITE_SELECT, sqlite3.SQLITE_READ, sqlite3.SQLITE_FUNCTION):
                    return sqlite3.SQLITE_OK
                return sqlite3.SQLITE_DENY

            conn.set_authorizer(_authorizer)
            conn.set_progress_handler(lambda: 1 if time.monotonic() > deadline else 0, 10000)

            stmt_sqls: List[str] = (
                [s.sql(dialect="sqlite") for s in parsed_stmts]
                if parsed_stmts and HAS_SQLGLOT
                else [seg.strip() for seg in sql_code.split(";") if seg.strip()]
            )

            executed_results: List[Tuple[int, Any, List[str], List[Tuple[Any, ...]]]] = []
            for idx_s, s_sql in enumerate(stmt_sqls, 1):
                ast_node = parsed_stmts[idx_s - 1] if idx_s - 1 < len(parsed_stmts) else None
                # Only execute read queries under SELECT authorizer
                if ast_node is not None and HAS_SQLGLOT and not isinstance(
                    ast_node, (sqlglot_exp.Select, sqlglot_exp.Union, sqlglot_exp.Subquery, sqlglot_exp.With)
                ):
                    if not isinstance(ast_node, sqlglot_exp.Query):
                        continue
                try:
                    cur.execute(s_sql)
                    cols = [d[0] for d in (cur.description or [])]
                    rows = cur.fetchall()
                    executed_results.append((idx_s, ast_node, cols, rows))
                except sqlite3.OperationalError as op_err:
                    err_msg = str(op_err).lower()
                    # Catch genuine schema/column bugs; ignore vendor dialect function differences
                    if any(k in err_msg for k in ("no such table", "no such column", "ambiguous column name")):
                        issues.append(f"Query #{idx_s} schema error: {op_err}")
                    elif "no such function" not in err_msg and "authorized" not in err_msg:
                        issues.append(f"Query #{idx_s} SQLite execution note: {op_err}")
                except sqlite3.DatabaseError:
                    pass

            if expected_tables and executed_results and not issues:
                if len(executed_results) != len(expected_tables):
                    issues.append(
                        f"Expected {len(expected_tables)} query result(s) matching Expected Output, got {len(executed_results)}."
                    )

                pair_count = min(len(executed_results), len(expected_tables))
                for k in range(pair_count):
                    q_num, ast_node, actual_cols, actual_rows = executed_results[k]
                    exp_tbl = expected_tables[k]
                    exp_headers = exp_tbl.headers
                    exp_rows_norm = [
                        tuple(cls._format_cell_for_compare(cls._coerce_sql_cell(c)) for c in r)
                        for r in exp_tbl.rows
                    ]
                    actual_rows_norm = [
                        tuple(cls._format_cell_for_compare(c) for c in r)
                        for r in actual_rows
                    ]

                    actual_previews.append(cls._format_table_preview(actual_cols, actual_rows))
                    expected_previews.append(cls._format_table_preview(exp_headers, [tuple(r) for r in exp_tbl.rows]))

                    # Compare column names and order (case-insensitive)
                    if [c.lower() for c in actual_cols] != [h.lower() for h in exp_headers]:
                        issues.append(
                            f"Query #{q_num} column header/order mismatch: got {actual_cols}, expected {exp_headers}."
                        )
                        continue

                    # Compare row multisets
                    if Counter(actual_rows_norm) != Counter(exp_rows_norm):
                        issues.append(
                            f"Query #{q_num} result rows do not match Expected Output "
                            f"(actual {len(actual_rows_norm)} rows vs expected {len(exp_rows_norm)} rows)."
                        )
                        continue

                    # Rows match as multiset — verify exact row sequence!
                    if actual_rows_norm != exp_rows_norm:
                        has_order_by = bool(ast_node is not None and HAS_SQLGLOT and ast_node.find(sqlglot_exp.Order))
                        if not has_order_by:
                            issues.append(
                                f"Query #{q_num} returned matching rows in the WRONG SEQUENCE because `ORDER BY` is missing. "
                                "Inspect the Expected Output row order against input key columns (including joined table IDs) "
                                "and add the deterministic `ORDER BY` clause."
                            )
                        else:
                            # If ORDER BY IS present, only tolerate SQLite vs PostgreSQL NULLS FIRST/LAST differences
                            actual_no_null_diff = [r for r in actual_rows_norm if "NULL" not in r]
                            exp_no_null_diff = [r for r in exp_rows_norm if "NULL" not in r]
                            if actual_no_null_diff != exp_no_null_diff:
                                issues.append(
                                    f"Query #{q_num} `ORDER BY` order still differs from Expected Output row sequence. "
                                    "Verify the exact sort column(s) and direction against Expected Output."
                                )
        finally:
            conn.close()

        return VerificationResult(
            passed=(len(issues) == 0),
            issues=issues,
            actual_preview="\n\n".join(actual_previews),
            expected_preview="\n\n".join(expected_previews),
        )

    @classmethod
    def verify(cls, solution: SolutionResponse, problem: ProblemRequest) -> VerificationResult:
        """
        Runs all fast static + SQL dry-run checks appropriate for the problem language and files.
        """
        issues: List[str] = []
        actual_preview = ""
        expected_preview = ""

        # 1. Verify primary code AST + JLS contract
        issues.extend(
            cls.verify_ast_syntax(
                solution.code,
                problem.selected_language,
                filename=problem.target_filename,
                starter_code=problem.starter_code,
            )
        )

        # 2. Verify multi-file workspace files if present
        if solution.workspace_files:
            ws_starters = problem.workspace_files or {}
            for wf in solution.workspace_files:
                issues.extend(
                    cls.verify_ast_syntax(
                        wf.code,
                        problem.selected_language,
                        filename=wf.filename,
                        starter_code=ws_starters.get(wf.filename),
                    )
                )

        # 3. Verify explicit HTTP status contracts when API/REST endpoints are present
        http_context = f"{problem.problem_statement or ''}\n{problem.output_format or ''}"
        tests_ctx = getattr(problem, "test_cases_context", None) or ""
        issues.extend(
            cls.verify_explicit_http_contracts(
                solution.code,
                filename=problem.target_filename or "",
                language=problem.selected_language,
                problem_text=http_context,
                test_cases_context=tests_ctx,
            )
        )
        if solution.workspace_files:
            for wf in solution.workspace_files:
                issues.extend(
                    cls.verify_explicit_http_contracts(
                        wf.code,
                        filename=wf.filename,
                        language=problem.selected_language,
                        problem_text=http_context,
                        test_cases_context=tests_ctx,
                    )
                )

        # 4. Verify SQL / MongoDB against extracted schemas & Expected Output
        lang_norm = (problem.selected_language or "").lower().strip()
        dialect_norm = (problem.language_dialect or "").lower().strip()
        if lang_norm in ("mongodb", "mongosh") or dialect_norm in ("mongodb", "mongosh") or (
            problem.target_filename and problem.target_filename.lower().endswith(".mongodb")
        ):
            issues.extend(cls.verify_mongodb_query(solution.code))
        elif lang_norm in ConstraintAnalyzer.SQL_LANGUAGES or (
            problem.target_filename and problem.target_filename.lower().endswith(".sql")
        ):
            sql_res = cls.verify_sql_against_problem(solution.code, problem)
            if not sql_res.passed:
                issues.extend(sql_res.issues)
            actual_preview = sql_res.actual_preview
            expected_preview = sql_res.expected_preview

        # 5. Flag leaked redaction/token placeholders and Java cross-file mismatches
        all_outputs: Dict[str, str] = {}
        if solution.workspace_files:
            all_outputs = {wf.filename: wf.code for wf in solution.workspace_files}
        elif problem.target_filename:
            all_outputs = {problem.target_filename: solution.code}
        else:
            all_outputs = {"solution": solution.code}
        for fname, code in all_outputs.items():
            if "[REDACTED_" in (code or ""):
                issues.append(f"`{fname}` contains a redacted credential placeholder (`[REDACTED_*]`). Restore your real value.")
            if "__FASTAC_KEEP_URI_" in (code or ""):
                issues.append(f"`{fname}` contains an unrestored URI token. Verify your connection string.")
        if solution.workspace_files:
            issues.extend(cls.verify_java_cross_file_calls(all_outputs))
            for fname, code in all_outputs.items():
                if fname.lower().endswith(".mongodb"):
                    issues.extend(cls.verify_mongodb_query(code))

        # Deduplicate preserving order
        seen = set()
        unique_issues = []
        for iss in issues:
            if iss not in seen:
                seen.add(iss)
                unique_issues.append(iss)

        return VerificationResult(
            passed=(len(unique_issues) == 0),
            issues=unique_issues,
            actual_preview=actual_preview,
            expected_preview=expected_preview,
        )
