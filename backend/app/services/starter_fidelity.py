"""
FastAC — Starter Code Fidelity & Asset Preservation Engine
Ensures that predefined helper functions, member state collections, and utility
methods in assignment starter code are:
1. Explicitly referenced in LLM prompt directives for preservation.
2. Stripped of leaked test annotations and test methods in production components.
"""

import re
from typing import List, Dict, Any, Optional, Tuple


class StarterFidelityEngine:
    """
    Engine promoting fidelity to predefined starter code assets:
    - Detects partial/function-only judge harnesses vs full standalone programs.
    - Directs LLMs to preserve leading comments, commented types, and existing helpers.
    - Deterministically strips hallucinated main()/duplicate commented structs/boilerplate.
    - Strips leaked test annotations and test methods from production components.
    """

    @staticmethod
    def _find_matching_brace_end(source: str, open_brace_idx: int) -> int:
        """Finds the character index immediately after the closing brace matching open_brace_idx."""
        src_len = len(source)
        depth = 0
        in_string = False
        in_char = False
        in_line_comment = False
        in_block_comment = False
        string_char = ''

        i = open_brace_idx
        while i < src_len:
            ch = source[i]
            next_ch = source[i + 1] if i + 1 < src_len else ''

            if in_line_comment:
                if ch == '\n':
                    in_line_comment = False
            elif in_block_comment:
                if ch == '*' and next_ch == '/':
                    in_block_comment = False
                    i += 1
            elif in_string:
                if ch == '\\':
                    i += 1
                elif ch == string_char:
                    in_string = False
            elif in_char:
                if ch == '\\':
                    i += 1
                elif ch == "'":
                    in_char = False
            else:
                if ch == '/' and next_ch == '/':
                    in_line_comment = True
                    i += 1
                elif ch == '/' and next_ch == '*':
                    in_block_comment = True
                    i += 1
                elif ch in ('"', '`'):
                    in_string = True
                    string_char = ch
                elif ch == "'":
                    in_char = True
                elif ch == '{':
                    depth += 1
                elif ch == '}':
                    depth -= 1
                    if depth == 0:
                        return i + 1
            i += 1
        return -1

    @staticmethod
    def _scan_top_level_brace_blocks(source: str) -> List[Tuple[int, int, bool]]:
        """
        Scans depth-0 brace blocks `{ ... }` while ignoring strings, chars, comments,
        and nested braces inside top-level decorator/annotation parentheses (e.g. `@Component({...})`).
        Returns list of `(open_brace_idx, close_idx_exclusive, is_closed)`.
        """
        blocks: List[Tuple[int, int, bool]] = []
        src_len = len(source)
        brace_depth = 0
        paren_depth = 0
        ignored_brace_depth = 0
        open_idx = -1

        in_line_comment = False
        in_block_comment = False
        in_string = False
        in_char = False
        string_char = ''

        i = 0
        while i < src_len:
            ch = source[i]
            next_ch = source[i + 1] if i + 1 < src_len else ''

            if in_line_comment:
                if ch == '\n':
                    in_line_comment = False
            elif in_block_comment:
                if ch == '*' and next_ch == '/':
                    in_block_comment = False
                    i += 1
            elif in_string:
                if ch == '\\':
                    i += 1
                elif ch == string_char:
                    in_string = False
            elif in_char:
                if ch == '\\':
                    i += 1
                elif ch == "'":
                    in_char = False
            else:
                if ch == '/' and next_ch == '/':
                    in_line_comment = True
                    i += 1
                elif ch == '/' and next_ch == '*':
                    in_block_comment = True
                    i += 1
                elif ch in ('"', '`'):
                    in_string = True
                    string_char = ch
                elif ch == "'":
                    in_char = True
                elif brace_depth == 0:
                    if ignored_brace_depth > 0:
                        if ch == '{':
                            ignored_brace_depth += 1
                        elif ch == '}':
                            ignored_brace_depth -= 1
                    elif ch == '(':
                        paren_depth += 1
                    elif ch == ')':
                        paren_depth = max(0, paren_depth - 1)
                    elif ch == ';':
                        paren_depth = 0
                    elif ch == '{':
                        if paren_depth > 0:
                            ignored_brace_depth += 1
                        else:
                            brace_depth = 1
                            open_idx = i
                else:
                    if ch == '{':
                        brace_depth += 1
                    elif ch == '}':
                        brace_depth -= 1
                        if brace_depth == 0 and open_idx != -1:
                            blocks.append((open_idx, i + 1, True))
                            open_idx = -1
            i += 1

        if brace_depth > 0 and open_idx != -1:
            blocks.append((open_idx, src_len, False))
        return blocks

    @staticmethod
    def _find_last_top_level_semicolon(segment: str) -> int:
        """
        Finds the index of the last `;` outside strings, comments, parens, brackets, and braces.
        Returns -1 if none found.
        """
        last_semi = -1
        seg_len = len(segment)
        paren_depth = 0
        brace_depth = 0
        bracket_depth = 0

        in_line_comment = False
        in_block_comment = False
        in_string = False
        in_char = False
        string_char = ''

        i = 0
        while i < seg_len:
            ch = segment[i]
            next_ch = segment[i + 1] if i + 1 < seg_len else ''

            if in_line_comment:
                if ch == '\n':
                    in_line_comment = False
            elif in_block_comment:
                if ch == '*' and next_ch == '/':
                    in_block_comment = False
                    i += 1
            elif in_string:
                if ch == '\\':
                    i += 1
                elif ch == string_char:
                    in_string = False
            elif in_char:
                if ch == '\\':
                    i += 1
                elif ch == "'":
                    in_char = False
            else:
                if ch == '/' and next_ch == '/':
                    in_line_comment = True
                    i += 1
                elif ch == '/' and next_ch == '*':
                    in_block_comment = True
                    i += 1
                elif ch in ('"', '`'):
                    in_string = True
                    string_char = ch
                elif ch == "'":
                    in_char = True
                elif ch == '(':
                    paren_depth += 1
                elif ch == ')':
                    paren_depth = max(0, paren_depth - 1)
                elif ch == '{':
                    brace_depth += 1
                elif ch == '}':
                    brace_depth = max(0, brace_depth - 1)
                elif ch == '[':
                    bracket_depth += 1
                elif ch == ']':
                    bracket_depth = max(0, bracket_depth - 1)
                elif ch == ';' and paren_depth == 0 and brace_depth == 0 and bracket_depth == 0:
                    last_semi = i
            i += 1
        return last_semi

    @staticmethod
    def _strip_leading_annotations(text: str) -> str:
        """Strips leading `@Annotation` / `@Annotation(...)` decorators from a declaration header."""
        s = text.lstrip()
        while s.startswith("@"):
            m = re.match(r"^@[A-Za-z_][A-Za-z0-9_.]*", s)
            if not m:
                break
            pos = m.end()
            while pos < len(s) and s[pos] in " \t\r\n":
                pos += 1
            if pos < len(s) and s[pos] == "(":
                depth = 0
                in_str = False
                str_ch = ""
                while pos < len(s):
                    c = s[pos]
                    if in_str:
                        if c == "\\":
                            pos += 1
                        elif c == str_ch:
                            in_str = False
                    else:
                        if c in ('"', "'", "`"):
                            in_str = True
                            str_ch = c
                        elif c == "(":
                            depth += 1
                        elif c == ")":
                            depth -= 1
                            if depth == 0:
                                pos += 1
                                break
                    pos += 1
            s = s[pos:].lstrip()
        return s

    @staticmethod
    def _has_depth0_assignment_or_arrow(text: str) -> bool:
        """Detects `=` or `=>` / `->` at `()<>` depth 0 outside strings/comments."""
        p = 0
        a = 0
        in_str = False
        in_ch = False
        s_ch = ""
        i = 0
        n = len(text)
        while i < n:
            c = text[i]
            nxt = text[i + 1] if i + 1 < n else ""
            if in_str:
                if c == "\\":
                    i += 1
                elif c == s_ch:
                    in_str = False
            elif in_ch:
                if c == "\\":
                    i += 1
                elif c == "'":
                    in_ch = False
            else:
                if c in ('"', "`"):
                    in_str = True
                    s_ch = c
                elif c == "'":
                    in_ch = True
                elif c == "(":
                    p += 1
                elif c == ")":
                    p = max(0, p - 1)
                elif c == "<":
                    a += 1
                elif c == ">":
                    if p == 0 and a == 0:
                        pass
                    else:
                        a = max(0, a - 1)
                elif p == 0 and a == 0:
                    if c == "=":
                        return True
                    if c == "-" and nxt == ">":
                        return True
            i += 1
        return False

    @classmethod
    def _parse_type_declaration_header(cls, header_raw: str) -> Optional[Dict[str, Any]]:
        """
        Parses a top-level brace block header into `{kind, name, header, is_public}` if it
        declares a class/struct/interface/enum/record, or returns None for functions/initializers.
        """
        # Locate actual start of declaration (after leading blank lines / standalone comment blocks)
        lines = header_raw.splitlines(keepends=True)
        in_block_comment = False
        decl_offset = 0
        for line in lines:
            stripped = line.strip()
            if in_block_comment:
                decl_offset += len(line)
                if "*/" in stripped:
                    in_block_comment = False
                continue
            if not stripped:
                decl_offset += len(line)
                continue
            if stripped.startswith("//"):
                decl_offset += len(line)
                continue
            if stripped.startswith("/*"):
                decl_offset += len(line)
                if "*/" not in stripped[2:]:
                    in_block_comment = True
                continue
            break

        header_clean = header_raw[decl_offset:].strip()
        if not header_clean:
            return None

        nc = cls._strip_comments(header_clean, is_python=False).strip()
        nc_no_ann = cls._strip_leading_annotations(nc)
        if cls._has_depth0_assignment_or_arrow(nc_no_ann):
            return None

        # Strip optional C++ `template <...>` prefix
        nc_body = nc_no_ann
        if nc_body.startswith("template"):
            t_m = re.match(r"^template\s*<", nc_body)
            if t_m:
                pos = t_m.end() - 1
                depth = 0
                while pos < len(nc_body):
                    if nc_body[pos] == "<":
                        depth += 1
                    elif nc_body[pos] == ">":
                        depth -= 1
                        if depth == 0:
                            pos += 1
                            break
                    pos += 1
                nc_body = nc_body[pos:].lstrip()

        m = re.match(
            r"^(?P<mods>(?:(?:public|protected|private|abstract|final|static|sealed|non-sealed|"
            r"strictfp|export|default|declare|partial|unsafe|readonly)\s+)*)"
            r"(?P<kind>class|struct|interface|enum|record)\s+"
            r"(?P<name>[A-Za-z_][A-Za-z0-9_]*)\b",
            nc_body,
        )
        if not m:
            return None

        return {
            "kind": m.group("kind"),
            "name": m.group("name"),
            "header": header_clean,
            "decl_offset": decl_offset,
            "is_public": bool(re.search(r"\bpublic\b", m.group("mods") or "")),
        }

    @classmethod
    def _extract_member_method_name(cls, member_header_raw: str) -> Optional[str]:
        """Extracts method name from a depth-1 member header inside a type, or None if not a method."""
        nc = cls._strip_comments(member_header_raw, is_python=False).strip()
        if not nc:
            return None
        nc_no_ann = cls._strip_leading_annotations(nc)
        if cls._has_depth0_assignment_or_arrow(nc_no_ann):
            return None
        # Ignore nested types (e.g. static class Node)
        if re.match(
            r"^(?:(?:public|protected|private|abstract|final|static|sealed|non-sealed|readonly)\s+)*"
            r"(?:class|struct|interface|enum|record)\s+[A-Za-z_]",
            nc_no_ann,
        ):
            return None

        # Find parameter list `(` outside generics `<...>`
        angle_depth = 0
        paren_idx = -1
        for idx, ch in enumerate(nc_no_ann):
            if ch == "<":
                angle_depth += 1
            elif ch == ">":
                angle_depth = max(0, angle_depth - 1)
            elif ch == "(" and angle_depth == 0:
                paren_idx = idx
                break
        if paren_idx <= 0:
            return None

        prefix = nc_no_ann[:paren_idx].rstrip()
        name_m = re.search(r"([A-Za-z_][A-Za-z0-9_]*)$", prefix)
        if not name_m:
            return None

        method_name = name_m.group(1)
        if method_name in {"if", "for", "while", "switch", "catch", "synchronized", "return", "new", "else", "sizeof"}:
            return None
        return method_name

    @classmethod
    def extract_top_level_types(cls, source: str, language: str = "java") -> List[Dict[str, Any]]:
        """
        Extracts top-level brace-delimited types (`class`, `struct`, `interface`, `enum`, `record`)
        along with their depth-1 member methods and boundaries.
        """
        if not source or "{" not in source:
            return []
        lang = (language or "java").lower().strip()
        if lang in ("python", "python3", "py", "sql", "html", "css"):
            return []

        types: List[Dict[str, Any]] = []
        blocks = cls._scan_top_level_brace_blocks(source)
        prev_end = 0

        for open_idx, close_idx, is_closed in blocks:
            between = source[prev_end:open_idx]
            last_semi = cls._find_last_top_level_semicolon(between)
            decl_region_start = prev_end + (last_semi + 1 if last_semi != -1 else 0)
            header_raw = source[decl_region_start:open_idx]

            next_prev_end = close_idx
            if is_closed and close_idx < len(source):
                semi_m = re.match(r"[ \t]*;", source[close_idx:])
                if semi_m:
                    next_prev_end += semi_m.end()

            parsed = cls._parse_type_declaration_header(header_raw)
            if not parsed:
                prev_end = next_prev_end
                continue

            type_start = decl_region_start + parsed["decl_offset"]
            body_start = open_idx + 1
            body_end = close_idx - 1 if is_closed else close_idx
            body = source[body_start:body_end]

            methods: List[Dict[str, Any]] = []
            m_prev_end = 0
            for m_open, m_close, m_closed in cls._scan_top_level_brace_blocks(body):
                if not m_closed:
                    break
                m_between = body[m_prev_end:m_open]
                m_semi = cls._find_last_top_level_semicolon(m_between)
                m_region_start = m_prev_end + (m_semi + 1 if m_semi != -1 else 0)
                m_header_raw = body[m_region_start:m_open]
                m_name = cls._extract_member_method_name(m_header_raw)

                if m_name:
                    # Preserve method's indentation while skipping blank separator lines
                    line_offset = 0
                    for ln in m_header_raw.splitlines(keepends=True):
                        if ln.strip():
                            break
                        line_offset += len(ln)
                    m_abs_start = body_start + m_region_start + line_offset
                    m_abs_end = body_start + m_close

                    # Removal start preserves inline end-of-line comments on previous line if any
                    rem_offset = 0
                    nl_idx = m_between.find("\n", m_semi + 1 if m_semi != -1 else 0)
                    if nl_idx != -1:
                        rem_start_rel = m_semi + 1 if m_semi != -1 else 0
                        same_line_tail = body[m_prev_end + rem_start_rel : m_prev_end + nl_idx]
                        if not same_line_tail.strip() or same_line_tail.lstrip().startswith("//"):
                            rem_offset = len(same_line_tail)
                    m_removal_start = body_start + m_region_start + rem_offset
                    if m_removal_start > m_abs_start:
                        m_removal_start = m_abs_start

                    methods.append({
                        "name": m_name,
                        "start": m_abs_start,
                        "removal_start": m_removal_start,
                        "end": m_abs_end,
                        "code": source[m_abs_start:m_abs_end],
                    })

                m_prev_end = m_close

            types.append({
                "kind": parsed["kind"],
                "name": parsed["name"],
                "header": parsed["header"],
                "is_public": parsed["is_public"],
                "is_closed": is_closed,
                "type_start": type_start,
                "open_brace": open_idx,
                "close_idx": close_idx,
                "methods": methods,
                "method_names": [m["name"] for m in methods],
                "has_main": any(m["name"] == "main" for m in methods),
            })
            prev_end = next_prev_end

        return types

    @staticmethod
    def _strip_comments(source: str, is_python: bool = False) -> str:
        """Removes comments to inspect active declarations without matching commented-out types/stubs."""
        if is_python:
            return re.sub(r"#[^\n]*", "", source)
        cleaned = re.sub(r"/\*.*?\*/", "", source, flags=re.DOTALL)
        return re.sub(r"//[^\n]*", "", cleaned)

    @staticmethod
    def _is_trivial_placeholder_comment_line(stripped: str, is_python: bool = False) -> bool:
        """Detects empty/underscore/TODO stub comment lines that should never be force-preserved."""
        if not stripped:
            return True
        if is_python:
            return bool(
                re.match(r"^#+\s*[_*=\-~.\s]*$", stripped)
                or re.match(r"^#+\s*(?:TODO|FIXME|XXX)\b.*$", stripped, re.I)
                or re.match(
                    r"^#+\s*(?:(?:write|enter|add|type|put|begin|complete|fill|implement)\s+)?"
                    r"(?:your\s+)?(?:code|solution|query|sql|answer|logic|program)"
                    r"(?:\s+(?:goes\s+)?(?:here|below))?[.!: ]*$",
                    stripped,
                    re.I,
                )
            )
        return bool(
            re.match(r"^/{2,}\s*[_*=\-~.\s]*$", stripped)
            or re.match(r"^/{2,}\s*(?:TODO|FIXME|XXX)\b.*$", stripped, re.I)
            or re.match(
                r"^/{2,}\s*(?:(?:write|enter|add|type|put|begin|complete|fill|implement)\s+)?"
                r"(?:your\s+)?(?:code|solution|query|sql|answer|logic|program)"
                r"(?:\s+(?:goes\s+)?(?:here|below))?[.!: ]*$",
                stripped,
                re.I,
            )
            or re.match(
                r"^/\*+\s*(?:[_*=\-~.\s]*|(?:TODO|FIXME|XXX)\b.*|"
                r"(?:write|enter|add|your)\s+.*?(?:code|solution|query|here).*?)\s*\*+/$",
                stripped,
                re.I,
            )
        )

    @classmethod
    def _extract_leading_comments(cls, source: str, is_python: bool = False) -> str:
        """
        Extracts substantive leading contiguous comment blocks (e.g. commented struct Node definitions),
        while ignoring bare placeholder comments such as `// ___`, `// TODO`, or `// Write your code here`.
        """
        lines = source.splitlines()
        collected: List[str] = []
        in_block_comment = False

        for line in lines:
            stripped = line.strip()
            if not stripped:
                if collected:
                    collected.append(line)
                continue
            if not is_python:
                if in_block_comment:
                    collected.append(line)
                    if "*/" in stripped:
                        in_block_comment = False
                    continue
                if stripped.startswith("//"):
                    collected.append(line)
                    continue
                if stripped.startswith("/*"):
                    collected.append(line)
                    if "*/" not in stripped[2:]:
                        in_block_comment = True
                    continue
                break
            else:
                if stripped.startswith("#"):
                    collected.append(line)
                    continue
                break

        # Strip leading/trailing blank lines or purely single-line placeholder comments (never break /* ... */ blocks)
        in_blk = False
        has_substantive = False
        for ln in collected:
            st = ln.strip()
            if not is_python:
                if in_blk:
                    has_substantive = True
                    if "*/" in st:
                        in_blk = False
                    continue
                if st.startswith("/*") and "*/" not in st[2:]:
                    in_blk = True
                    has_substantive = True
                    continue
            if st and not cls._is_trivial_placeholder_comment_line(st, is_python=is_python):
                has_substantive = True

        if not has_substantive:
            return ""

        while collected and (
            not collected[0].strip()
            or cls._is_trivial_placeholder_comment_line(collected[0].strip(), is_python=is_python)
        ):
            collected.pop(0)
        while collected and (
            not collected[-1].strip()
            or cls._is_trivial_placeholder_comment_line(collected[-1].strip(), is_python=is_python)
        ):
            collected.pop()
        return "\n".join(collected) if collected else ""

    @staticmethod
    def _strip_python_indented_block(source: str, header_regex: re.Pattern) -> str:
        """Removes Python blocks (e.g. `if __name__ == '__main__':`, `class Node:`) by indentation."""
        while True:
            m = header_regex.search(source)
            if not m:
                break
            start_idx = m.start()
            line_start = source.rfind("\n", 0, start_idx) + 1
            header_line = source[line_start:source.find("\n", start_idx) if "\n" in source[start_idx:] else len(source)]
            base_indent = len(header_line) - len(header_line.lstrip())
            lines = source[line_start:].splitlines(keepends=True)
            cut_len = len(lines[0])
            for ln in lines[1:]:
                s = ln.strip()
                if not s:
                    cut_len += len(ln)
                    continue
                indent = len(ln) - len(ln.lstrip())
                if indent <= base_indent:
                    break
                cut_len += len(ln)
            source = source[:line_start].rstrip() + "\n" + source[line_start + cut_len:].lstrip()
        return source

    @classmethod
    def analyze_starter_template(cls, starter_code: str, language: str = "cpp") -> Dict[str, Any]:
        """
        Inspects starter code to determine whether it is a partial/function-only harness
        and extracts leading comment blocks, commented-out helper types, and entrypoint status.
        """
        if not starter_code or not starter_code.strip():
            return {
                "has_starter": False,
                "is_partial_harness": False,
                "has_entrypoint": False,
                "has_includes_or_imports": False,
                "leading_comments": "",
                "commented_types": [],
                "function_names": [],
            }

        lang = (language or "cpp").lower().strip()
        is_python = lang in ("python", "python3", "py")
        active_code = cls._strip_comments(starter_code, is_python=is_python)

        has_entrypoint = bool(
            re.search(
                r"\b(?:signed|int|void)\s+main\s*\(|\b(?:public\s+|private\s+|internal\s+)?static\s+(?:async\s+)?(?:Task(?:<int>)?|int|void)\s+[Mm]ain\s*\("
                r"|\bWebApplication\.CreateBuilder\s*\(|\bfunc\s+main\s*\(|if\s+__name__\s*==\s*['\"]__main__['\"]",
                active_code,
            )
            or (is_python and bool(re.search(r"^def\s+main\s*\(", active_code, re.M)))
        )

        has_includes_or_imports = bool(
            re.search(
                r"^\s*(?:#include\b|using\s+(?:namespace\b|[A-Za-z_][A-Za-z0-9_.]*\s*;)|namespace\s+[A-Za-z_][A-Za-z0-9_.]*\s*[;{]|import\s+|from\s+\S+\s+import\b|package\s+)",
                active_code,
                re.M,
            )
        )

        # Extract type names defined inside comments (e.g. // struct Node { ... };) that aren't active
        comment_lines = (
            re.findall(r"#([^\n]*)", starter_code)
            if is_python
            else (re.findall(r"//([^\n]*)", starter_code) + re.findall(r"/\*(.*?)\*/", starter_code, re.S))
        )
        comment_blob = "\n".join(comment_lines)
        raw_commented_types = re.findall(r"\b(?:struct|class)\s+([A-Za-z_][A-Za-z0-9_]*)\b", comment_blob)
        commented_types: List[str] = []
        for tname in raw_commented_types:
            if not re.search(rf"\b(?:struct|class)\s+{re.escape(tname)}\b", active_code) and tname not in commented_types:
                commented_types.append(tname)

        # Detect callable or class skeletons in starter code
        if is_python:
            fn_names = re.findall(r"^\s*def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(", active_code, re.M)
            has_callable_or_class = bool(fn_names or re.search(r"^\s*class\s+[A-Za-z_]\w*", active_code, re.M))
        else:
            fn_matches = re.findall(
                r"\b([A-Za-z_][A-Za-z0-9_]*)\s*\([^;{}]*\)\s*(?:const\s*)?(?:throws\s+[\w,\s]+)?\{",
                active_code,
            )
            skip_kw = {"if", "for", "while", "switch", "catch", "else", "do", "sizeof", "return"}
            fn_names = [fn for fn in fn_matches if fn not in skip_kw]
            has_callable_or_class = bool(
                fn_names or re.search(r"\b(?:class|struct|interface|record|enum)\s+[A-Za-z_]\w*", active_code)
            )

        has_todo_hint = bool(
            re.search(
                r"(?://|#|/\*)\s*(?:write\s+(?:your\s+)?code|todo|complete|fill|your\s+code)",
                starter_code,
                re.IGNORECASE,
            )
        )
        # Check if brace-delimited starter code has unclosed braces (indicates truncated viewport read)
        active_no_strings = re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', "", active_code)
        is_truncated_braces = (not is_python) and (active_no_strings.count("{") > active_no_strings.count("}"))

        # Spring Boot / ASP.NET modules with explicit package/namespace declarations are full modules, not bare snippets
        is_java_package_component = bool(
            (lang == "java" and re.search(r"^\s*package\s+[a-zA-Z0-9_\.]+;", active_code, re.M))
            or (lang in ("csharp", "cs") and re.search(r"^\s*namespace\s+[A-Za-z0-9_.]+", active_code, re.M))
        )

        is_partial_harness = bool(
            not has_entrypoint
            and not is_truncated_braces
            and not is_java_package_component
            and (has_callable_or_class or bool(commented_types))
        )

        leading_comments = cls._extract_leading_comments(starter_code, is_python=is_python)

        return {
            "has_starter": True,
            "is_partial_harness": is_partial_harness,
            "has_entrypoint": has_entrypoint,
            "has_includes_or_imports": has_includes_or_imports,
            "leading_comments": leading_comments,
            "commented_types": commented_types,
            "function_names": fn_names,
        }

    @classmethod
    def _rename_java_identifier_safe(cls, source: str, old_name: str, new_name: str) -> str:
        """Renames a top-level Java class identifier outside string/char literals and comments."""
        if not old_name or not new_name or old_name == new_name:
            return source
        token_re = re.compile(
            r'("""[\s\S]*?"""|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|//[^\n]*|/\*[\s\S]*?\*/)|'
            rf"(?<![.\w$])\b({re.escape(old_name)})\b(?![\w$])"
        )

        def _sub(match: re.Match) -> str:
            if match.group(1) is not None:
                return match.group(1)
            return new_name

        return token_re.sub(_sub, source)

    @classmethod
    def enforce_java_filename_contract(
        cls,
        generated_code: str,
        target_filename: Optional[str],
        starter_code: str = "",
    ) -> str:
        """
        Enforces Java JLS §7.6 inside a named `.java` compilation unit:
        - No top-level `public` type may differ in name from the file stem (`Codechef.java` -> `Codechef`).
        - If no top-level type matches the file stem, renames a generic/single entrypoint class
          (e.g. `public class Main` -> `Codechef`) when starter did not lock another non-generic public API class.
        - Strips illegal `public` modifiers from auxiliary top-level types if `<Stem>` is already present.
        """
        if not generated_code or not target_filename:
            return generated_code

        base_name = target_filename.replace("\\", "/").split("/")[-1].strip()
        fn_m = re.match(r"^([A-Za-z_$][A-Za-z0-9_$]*)\.java$", base_name)
        if not fn_m:
            return generated_code
        expected_stem = fn_m.group(1)

        gen_types = cls.extract_top_level_types(generated_code, language="java")
        if not gen_types:
            return generated_code

        starter_types = cls.extract_top_level_types(starter_code or "", language="java")
        starter_names = {st["name"] for st in starter_types}
        has_stem_type = any(gt["name"] == expected_stem for gt in gen_types)

        updated = generated_code
        if not has_stem_type:
            generic_names = {"Main", "Solution", "Program", "App"}
            rename_candidate: Optional[Dict[str, Any]] = None

            if len(gen_types) == 1:
                only = gen_types[0]
                if only["kind"] == "class" and (
                    only["is_public"]
                    or only["has_main"]
                    or only["name"] in generic_names
                    or only["name"] not in starter_names
                ):
                    rename_candidate = only
            else:
                public_cands = [gt for gt in gen_types if gt["is_public"] and gt["kind"] == "class"]
                if len(public_cands) == 1 and (
                    public_cands[0]["has_main"]
                    or public_cands[0]["name"] in generic_names
                    or expected_stem in starter_names
                    or public_cands[0]["name"] not in starter_names
                ):
                    rename_candidate = public_cands[0]
                else:
                    generic_entry = [
                        gt for gt in gen_types
                        if gt["kind"] == "class" and gt["has_main"] and gt["name"] in generic_names
                    ]
                    if len(generic_entry) == 1 and (
                        expected_stem in starter_names or generic_entry[0]["name"] not in starter_names
                    ):
                        rename_candidate = generic_entry[0]

            if rename_candidate and rename_candidate["name"] != expected_stem:
                old_name = rename_candidate["name"]
                # Rename class + constructor + references if safe
                updated = cls._rename_java_identifier_safe(updated, old_name, expected_stem)
                gen_types = cls.extract_top_level_types(updated, language="java")

        # Finally guarantee JLS §7.6: strip `public ` from any top-level type whose name != expected_stem
        edits: List[Tuple[int, int, str]] = []
        for gt in gen_types:
            if gt["is_public"] and gt["name"] != expected_stem:
                if updated[gt["type_start"]:].startswith("public "):
                    edits.append((gt["type_start"], gt["type_start"] + len("public "), ""))
        if edits:
            for start, end, rep in sorted(edits, key=lambda e: e[0], reverse=True):
                updated = updated[:start] + rep + updated[end:]

        return updated

    @staticmethod
    def _find_java_package_spans(source: str) -> List[Tuple[int, int, str]]:
        """
        Finds exact character spans `(start, end, pkg_name)` for non-comment, non-string
        `package <pkg>;` declarations in Java/Kotlin/Scala source.
        """
        if not source or "package" not in source:
            return []

        n = len(source)
        # Build comment/string-masked copy preserving offsets 1:1
        chars = list(source)
        i = 0
        in_line = False
        in_block = False
        in_str = False
        in_char = False
        in_text_block = False

        while i < n:
            ch = source[i]
            nxt = source[i + 1] if i + 1 < n else ""
            if in_line:
                if ch == "\n":
                    in_line = False
                else:
                    chars[i] = " "
            elif in_block:
                chars[i] = "\n" if ch == "\n" else " "
                if ch == "*" and nxt == "/":
                    if i + 1 < n:
                        chars[i + 1] = " "
                    in_block = False
                    i += 1
            elif in_text_block:
                chars[i] = "\n" if ch == "\n" else " "
                if source.startswith('"""', i):
                    chars[i : i + 3] = [" ", " ", " "]
                    in_text_block = False
                    i += 2
            elif in_str:
                chars[i] = "\n" if ch == "\n" else " "
                if ch == "\\" and i + 1 < n:
                    chars[i + 1] = "\n" if source[i + 1] == "\n" else " "
                    i += 1
                elif ch == '"':
                    in_str = False
            elif in_char:
                chars[i] = " "
                if ch == "\\" and i + 1 < n:
                    chars[i + 1] = " "
                    i += 1
                elif ch == "'":
                    in_char = False
            else:
                if ch == "/" and nxt == "/":
                    chars[i] = " "
                    chars[i + 1] = " "
                    in_line = True
                    i += 1
                elif ch == "/" and nxt == "*":
                    chars[i] = " "
                    chars[i + 1] = " "
                    in_block = True
                    i += 1
                elif source.startswith('"""', i):
                    chars[i : i + 3] = [" ", " ", " "]
                    in_text_block = True
                    i += 2
                elif ch == '"':
                    chars[i] = " "
                    in_str = True
                elif ch == "'":
                    chars[i] = " "
                    in_char = True
            i += 1

        masked = "".join(chars)
        spans: List[Tuple[int, int, str]] = []
        for m in re.finditer(r"^[ \t]*(package\s+([A-Za-z_][A-Za-z0-9_.]*)\s*;)", masked, re.MULTILINE):
            spans.append((m.start(1), m.end(1), m.group(2)))
        return spans

    @classmethod
    def extract_java_package(cls, source: str) -> str:
        """Extracts the primary non-comment Java/Kotlin/Scala `package` declaration, or ''."""
        spans = cls._find_java_package_spans(source or "")
        return spans[0][2] if spans else ""

    @staticmethod
    def infer_java_package_from_path(filename: Optional[str]) -> str:
        """
        Infers canonical JVM package from relative source-root paths (`src/main/java/...`,
        `src/test/java/...`, `app/...`, `lib/...`) or explicit reverse-DNS directories
        (`com/example/demo/...`), returning '' for flat filenames.
        """
        if not filename:
            return ""
        norm = filename.replace("\\", "/").strip()
        if not norm.lower().endswith((".java", ".kt", ".kts", ".scala")):
            return ""
        norm = re.sub(r"^(?:~|/home/[^/]+)/(?:workspace/)?", "", norm).lstrip("/")
        m = re.search(
            r"(?:src/(?:main|test)/(?:java|kotlin|scala)/|src/(?:java|kotlin|scala)/|app/|lib/)"
            r"([A-Za-z_][A-Za-z0-9_]*(?:/[A-Za-z_][A-Za-z0-9_]*)*)/[^/]+$",
            norm,
        )
        if m:
            return m.group(1).replace("/", ".")
        rev = re.match(
            r"^((?:com|org|net|io|edu|gov|dev|app|in|co)/(?:[A-Za-z_][A-Za-z0-9_]*/)+)[^/]+$",
            norm,
        )
        if rev:
            return rev.group(1).rstrip("/").replace("/", ".")
        return ""

    @staticmethod
    def _leading_header_comment_end(source: str) -> int:
        """Returns character offset immediately after leading whitespace/comment blocks."""
        n = len(source)
        i = 0
        while i < n:
            while i < n and source[i] in " \t\r\n":
                i += 1
            if i + 1 < n and source[i] == "/" and source[i + 1] == "/":
                nl = source.find("\n", i)
                i = n if nl == -1 else nl + 1
                continue
            if i + 1 < n and source[i] == "/" and source[i + 1] == "*":
                end = source.find("*/", i + 2)
                if end == -1:
                    break
                i = end + 2
                continue
            break
        return i

    @classmethod
    def enforce_java_package_contract(
        cls,
        generated_code: str,
        target_filename: Optional[str] = None,
        starter_code: str = "",
        expected_package: Optional[str] = None,
        allow_override_existing: bool = True,
    ) -> str:
        """
        Ensures a Java compilation unit keeps its required `package <pkg>;` declaration:
        - Never invents a package for standalone default-package CP files.
        - Restores a dropped `package ...;` after any leading header comments (and deduplicates extras).
        - Aligns mismatched non-test package declarations with canonical path/starter package.
        """
        if not generated_code or not generated_code.strip():
            return generated_code

        canonical_pkg = (
            (expected_package or "").strip()
            or cls.infer_java_package_from_path(target_filename)
            or cls.extract_java_package(starter_code or "")
        )
        if not canonical_pkg:
            return generated_code

        spans = cls._find_java_package_spans(generated_code)
        updated = generated_code
        if spans:
            # Remove duplicate package declarations from right to left first
            for start, end, _ in sorted(spans[1:], key=lambda x: x[0], reverse=True):
                updated = (updated[:start].rstrip() + "\n" + updated[end:].lstrip()).strip()
            first_start, first_end, existing_pkg = spans[0]
            if allow_override_existing and existing_pkg != canonical_pkg:
                updated = f"{updated[:first_start]}package {canonical_pkg};{updated[first_end:]}"
            return updated

        insert_pos = cls._leading_header_comment_end(updated)
        prefix = updated[:insert_pos].rstrip()
        suffix = updated[insert_pos:].lstrip()
        if prefix:
            return f"{prefix}\n\npackage {canonical_pkg};\n\n{suffix}" if suffix else f"{prefix}\n\npackage {canonical_pkg};"
        return f"package {canonical_pkg};\n\n{suffix}" if suffix else f"package {canonical_pkg};"

    @classmethod
    def enforce_harness_fidelity(
        cls,
        generated_code: str,
        starter_code: Optional[str],
        language: str = "cpp",
        target_filename: Optional[str] = None,
        expected_package: Optional[str] = None,
        allow_override_existing_package: bool = True,
    ) -> str:
        """
        Deterministically protects partial-harness starter templates and compilation unit contracts
        when an upstream LLM injects main(), redefines commented helper structs, adds standalone
        C++ headers/using directives, deletes substantive leading starter comments, drops Java
        `package` declarations, or emits a wrong Java public class name inside a named `.java` tab.
        """
        if not generated_code:
            return generated_code

        lang = (language or "cpp").lower().strip()
        is_python = lang in ("python", "python3", "py")
        cleaned = generated_code.replace("\r\n", "\n").strip()

        # Scrub echoed leading blank-slot placeholders (e.g. `// ___`)
        cleaned_lines = cleaned.splitlines()
        while cleaned_lines and (
            not cleaned_lines[0].strip()
            or cls._is_trivial_placeholder_comment_line(cleaned_lines[0].strip(), is_python=is_python)
        ):
            cleaned_lines.pop(0)
        if cleaned_lines:
            cleaned = "\n".join(cleaned_lines).strip()

        if not starter_code or not starter_code.strip():
            if lang == "java":
                if expected_package or target_filename:
                    cleaned = cls.enforce_java_package_contract(
                        cleaned,
                        target_filename=target_filename,
                        starter_code="",
                        expected_package=expected_package,
                        allow_override_existing=allow_override_existing_package,
                    )
                if target_filename:
                    cleaned = cls.enforce_java_filename_contract(cleaned, target_filename, starter_code="")
            return cleaned

        meta = cls.analyze_starter_template(starter_code, language=language)
        if not meta["has_starter"]:
            if lang == "java":
                if expected_package or target_filename:
                    cleaned = cls.enforce_java_package_contract(
                        cleaned,
                        target_filename=target_filename,
                        starter_code=starter_code,
                        expected_package=expected_package,
                        allow_override_existing=allow_override_existing_package,
                    )
                if target_filename:
                    cleaned = cls.enforce_java_filename_contract(cleaned, target_filename, starter_code="")
            return cleaned

        if meta["is_partial_harness"]:
            # 1. Remove hallucinated main() entrypoint when starter code had none
            if not meta["has_entrypoint"]:
                if is_python:
                    cleaned = cls._strip_python_indented_block(
                        cleaned,
                        re.compile(r"^[ \t]*if\s+__name__\s*==\s*['\"]__main__['\"]\s*:", re.M),
                    )
                    if "main" not in meta["function_names"]:
                        cleaned = cls._strip_python_indented_block(
                            cleaned,
                            re.compile(r"^[ \t]*def\s+main\s*\([^)]*\)\s*(?:->[^:]+)?\s*:", re.M),
                        )
                        cleaned = re.sub(r"^\s*main\s*\(\s*\)\s*$", "", cleaned, flags=re.M)
                else:
                    main_pattern = re.compile(
                        r"^[ \t]*(?:(?:public|private|protected)\s+static\s+|static\s+|inline\s+)?(?:signed|int|void|func)\s+main\s*\([^)]*\)\s*\{",
                        re.M,
                    )
                    while True:
                        m = main_pattern.search(cleaned)
                        if not m:
                            break
                        open_brace = m.end() - 1
                        end_idx = cls._find_matching_brace_end(cleaned, open_brace)
                        if end_idx == -1:
                            break
                        cleaned = (cleaned[:m.start()].rstrip() + "\n" + cleaned[end_idx:].lstrip()).strip()

            # 2. Remove uncommented duplicate definitions of types that starter code intentionally commented out
            for ctype in meta["commented_types"]:
                if is_python:
                    cleaned = cls._strip_python_indented_block(
                        cleaned,
                        re.compile(rf"^[ \t]*class\s+{re.escape(ctype)}\b[^\n]*:", re.M),
                    )
                else:
                    type_pat = re.compile(
                        rf"^[ \t]*(?:typedef\s+)?(?:struct|class)\s+{re.escape(ctype)}\b(?:\s*:\s*[^{{]+)?\s*\{{",
                        re.M,
                    )
                    while True:
                        m = type_pat.search(cleaned)
                        if not m:
                            break
                        open_brace = m.end() - 1
                        end_idx = cls._find_matching_brace_end(cleaned, open_brace)
                        if end_idx == -1:
                            break
                        # Consume trailing struct typedef/semicolon if present
                        tail = cleaned[end_idx:]
                        semi_m = re.match(r"[ \t]*[A-Za-z0-9_]*[ \t]*;", tail)
                        if semi_m:
                            end_idx += semi_m.end()
                        cleaned = (cleaned[:m.start()].rstrip() + "\n" + cleaned[end_idx:].lstrip()).strip()

            # 3. Strip standalone C/C++ driver headers/boilerplate if starter snippet omitted all headers
            if not meta["has_includes_or_imports"] and lang in ("cpp", "c++", "c"):
                cleaned = re.sub(
                    r"^[ \t]*#include\s*<(?:bits/stdc\+\+\.h|iostream|cstdio|stdio\.h|cstdlib|stdlib\.h)>\s*\n?",
                    "",
                    cleaned,
                    flags=re.M,
                )
                cleaned = re.sub(r"^[ \t]*using\s+namespace\s+std\s*;\s*\n?", "", cleaned, flags=re.M)
                cleaned = re.sub(
                    r"^[ \t]*(?:typedef\s+long\s+long\s+ll|using\s+ll\s*=\s*long\s+long)\s*;\s*\n?",
                    "",
                    cleaned,
                    flags=re.M,
                )
                cleaned = cleaned.strip()

        # 4. Restore missing/altered Java package declaration before leading comment restoration
        # so header comments stay above `package ...;` as in Spring Boot starter templates.
        if lang == "java":
            cleaned = cls.enforce_java_package_contract(
                cleaned,
                target_filename=target_filename,
                starter_code=starter_code,
                expected_package=expected_package,
                allow_override_existing=allow_override_existing_package,
            )

        # 5. Restore starter's leading comment block (e.g. // struct Node { ... };) if stripped or abbreviated
        leading = meta["leading_comments"]
        if leading:
            leading_norm_lines = [ln.rstrip() for ln in leading.splitlines() if ln.strip()]
            gen_leading = cls._extract_leading_comments(cleaned, is_python=is_python)
            gen_leading_norm_lines = [ln.rstrip() for ln in gen_leading.splitlines() if ln.strip()]
            cleaned_norm = "\n".join(ln.rstrip() for ln in cleaned.splitlines())
            leading_norm = "\n".join(leading_norm_lines)

            exact_present = bool(leading_norm_lines) and (
                gen_leading_norm_lines[: len(leading_norm_lines)] == leading_norm_lines
                or leading_norm in cleaned_norm
            )
            if not exact_present:
                gen_lower = gen_leading.lower()
                replaced_header = bool(gen_leading and cleaned.startswith(gen_leading)) and (
                    any(
                        f"struct {t}".lower() in gen_lower or f"class {t}".lower() in gen_lower
                        for t in meta["commented_types"]
                    )
                    or any(
                        ln.strip()[:18] in gen_leading
                        for ln in leading_norm_lines
                        if len(ln.strip()) >= 6
                    )
                )
                target_body = cleaned[len(gen_leading):].lstrip() if replaced_header else cleaned.lstrip()
                cleaned = f"{leading}\n\n{target_body}"

        # 5. Repair multi-top-level-type structural violations and Java filename JLS §7.6 contract
        if not is_python:
            cleaned = cls._repair_misplaced_top_level_types(cleaned, starter_code, language=language)
            cleaned = cls._repair_cross_type_private_field_access(cleaned, starter_code, language=language)
        if lang == "java" and target_filename:
            cleaned = cls.enforce_java_filename_contract(cleaned, target_filename, starter_code=starter_code)

        return cleaned.strip()

    @classmethod
    def _repair_misplaced_top_level_types(
        cls,
        generated_code: str,
        starter_code: str,
        language: str = "java",
    ) -> str:
        """
        Deterministically repairs generated multi-class files when an upstream LLM merges methods
        (including `main()` or utility methods) from one top-level type into another or drops
        the separate top-level driver/entry class wrapper.
        No-op for single-class files or partial single-type harnesses.
        """
        starter_types = cls.extract_top_level_types(starter_code, language=language)
        if len(starter_types) < 2:
            return generated_code

        gen_types = cls.extract_top_level_types(generated_code, language=language)
        if not gen_types:
            return generated_code

        lang = (language or "java").lower().strip()
        is_c_family = lang in ("cpp", "c++", "c")
        starter_by_name = {st["name"]: st for st in starter_types}
        starter_index = {st["name"]: idx for idx, st in enumerate(starter_types)}
        gen_by_name = {gt["name"]: gt for gt in gen_types}
        missing_starter = [st for st in starter_types if st["name"] not in gen_by_name]

        methods_for_owner: Dict[str, List[str]] = {}
        edits: List[Tuple[int, int, str]] = []
        modified_classes = False

        for gt in gen_types:
            if not gt["is_closed"] or gt["name"] not in starter_by_name:
                continue
            st_gt = starter_by_name[gt["name"]]
            gt_starter_methods = set(st_gt["method_names"])

            moved_from_gt: List[Dict[str, Any]] = []
            for m in gt["methods"]:
                if m["name"] in gt_starter_methods:
                    continue

                owners = [
                    st for st in starter_types
                    if st["name"] != gt["name"] and m["name"] in st["method_names"]
                ]
                target_owner: Optional[str] = None
                if len(owners) == 1:
                    target_owner = owners[0]["name"]
                elif len(owners) == 0 and m["name"] == "main" and not st_gt["has_main"]:
                    public_missing = [st for st in missing_starter if st["is_public"]]
                    if len(public_missing) == 1:
                        target_owner = public_missing[0]["name"]
                    elif len(missing_starter) == 1:
                        target_owner = missing_starter[0]["name"]

                if target_owner:
                    methods_for_owner.setdefault(target_owner, []).append(m["code"])
                    moved_from_gt.append(m)

            if moved_from_gt:
                modified_classes = True
                for m in moved_from_gt:
                    edits.append((m["removal_start"], m["end"], ""))

            # Restore non-public visibility on existing type if LLM erroneously added `public`
            if (moved_from_gt or missing_starter) and not st_gt["is_public"] and gt["is_public"]:
                if generated_code[gt["type_start"]:].startswith("public "):
                    edits.append((gt["type_start"], gt["type_start"] + len("public "), ""))

        if not methods_for_owner and not modified_classes:
            return generated_code

        # Group insertions so each point in generated_code receives at most one edit tuple
        insertions_at_pos: Dict[Tuple[int, str], List[str]] = {}
        anchor_gt = next((gt for gt in gen_types if gt["name"] in starter_by_name and gt["is_closed"]), gen_types[-1])

        for st in starter_types:
            owner_name = st["name"]
            extracted_list = methods_for_owner.get(owner_name)
            if not extracted_list:
                continue
            joined_methods = "\n\n".join(extracted_list)

            if owner_name in gen_by_name:
                target_gt = gen_by_name[owner_name]
                if target_gt["is_closed"]:
                    pos = target_gt["close_idx"] - 1
                    insertions_at_pos.setdefault((pos, "inside"), []).append(f"\n\n{joined_methods}\n")
            else:
                close_delim = "};" if is_c_family else "}"
                class_block = f"{st['header']} {{\n{joined_methods}\n{close_delim}"
                # Decide whether missing type came before or after an existing starter type
                st_idx = starter_index[owner_name]
                after_anchors = [
                    gt for gt in gen_types
                    if gt["name"] in starter_index and starter_index[gt["name"]] < st_idx and gt["is_closed"]
                ]
                before_anchors = [
                    gt for gt in gen_types
                    if gt["name"] in starter_index and starter_index[gt["name"]] > st_idx
                ]
                if after_anchors:
                    chosen = after_anchors[-1]
                    insertions_at_pos.setdefault((chosen["close_idx"], "after"), []).append(f"\n\n{class_block}")
                elif before_anchors:
                    chosen = before_anchors[0]
                    insertions_at_pos.setdefault((chosen["type_start"], "before"), []).append(f"{class_block}\n\n")
                elif anchor_gt["is_closed"]:
                    insertions_at_pos.setdefault((anchor_gt["close_idx"], "after"), []).append(f"\n\n{class_block}")

        for (pos, _kind), snippets in insertions_at_pos.items():
            edits.append((pos, pos, "".join(snippets)))

        # Apply edits from right to left to keep all offsets valid
        repaired = generated_code
        for start, end, replacement in sorted(edits, key=lambda e: (e[0], e[1]), reverse=True):
            repaired = repaired[:start] + replacement + repaired[end:]

        # Tidy extra blank lines before closing braces left by method extraction
        repaired = re.sub(r"\n(?:[ \t]*\n)+([ \t]*\})", r"\n\1", repaired)
        repaired = re.sub(r"\n{3,}", "\n\n", repaired)
        return repaired.strip()

    @classmethod
    def _repair_cross_type_private_field_access(
        cls,
        generated_code: str,
        starter_code: str,
        language: str = "java",
    ) -> str:
        """
        Ensures Java/C# fields inside one top-level class that are directly accessed via `obj.field`
        by another top-level class are not mistakenly declared `private`.
        """
        lang = (language or "java").lower().strip()
        if lang not in ("java", "csharp", "cs"):
            return generated_code

        starter_types = cls.extract_top_level_types(starter_code, language=language)
        if len(starter_types) < 2:
            return generated_code

        gen_types = cls.extract_top_level_types(generated_code, language=language)
        if len(gen_types) < 2:
            return generated_code

        private_field_re = re.compile(
            r"^([ \t]*)private\s+((?:(?:final|static|volatile|transient|readonly)\s+)*"
            r"[\w<>\[\],.? ]+?\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:=[^;\n]+)?;\s*)$",
            re.MULTILINE,
        )

        edits: List[Tuple[int, int, str]] = []
        for idx, t in enumerate(gen_types):
            if not t["is_closed"]:
                continue
            body_start = t["open_brace"] + 1
            body_end = t["close_idx"] - 1
            body = generated_code[body_start:body_end]

            other_code = "\n".join(
                generated_code[o["open_brace"] + 1 : o["close_idx"] - 1 if o["is_closed"] else o["close_idx"]]
                for j, o in enumerate(gen_types)
                if j != idx
            )
            other_nc = cls._strip_comments(other_code, is_python=False)

            for fm in private_field_re.finditer(body):
                field_name = fm.group(3)
                # Direct field access from another class (e.g. `names.items`, excluding `.items()` and `this.items`)
                if re.search(rf"(?<!\bthis)\.\b{re.escape(field_name)}\b(?!\s*\()", other_nc):
                    indent = fm.group(1)
                    decl_rest = fm.group(2)
                    rep = f"{indent}internal {decl_rest}" if lang in ("csharp", "cs") else f"{indent}{decl_rest}"
                    edits.append((body_start + fm.start(), body_start + fm.end(), rep))

        if not edits:
            return generated_code

        updated = generated_code
        for start, end, replacement in sorted(edits, key=lambda e: (e[0], e[1]), reverse=True):
            updated = updated[:start] + replacement + updated[end:]
        return updated

    @classmethod
    def extract_predefined_helpers(cls, source: str, language: str = "java") -> List[Dict[str, Any]]:
        """
        Extracts working predefined helper methods from starter code that are not empty TODO stubs.
        """
        if not source or not source.strip():
            return []

        lang = (language or "java").lower()
        if lang in ("java", "csharp", "cs", "cpp", "c", "c++"):
            return cls._extract_brace_helpers(source)
        elif lang in ("python", "python3", "py"):
            return cls._extract_python_helpers(source)
        return []

    @classmethod
    def _extract_brace_helpers(cls, source: str) -> List[Dict[str, Any]]:
        method_regex = re.compile(
            r"((?:@\w+(?:\([^\)]*\))?\s*)*"
            r"(?:public|protected|private|static|final|\s)*"
            r"[\w<>\[\],\s]+?\s+([a-zA-Z0-9_]+)\s*\([^)]*\)\s*(?:throws\s+[\w,\s]+)?)\s*\{",
            re.MULTILINE,
        )

        ignored_keywords = {
            "class", "interface", "record", "enum", "if", "for", "while",
            "catch", "switch", "synchronized", "static", "new", "return", "main",
        }

        helpers: List[Dict[str, Any]] = []
        src_len = len(source)

        for match in method_regex.finditer(source):
            full_sig = match.group(1).strip()
            method_name = match.group(2).strip()
            start_idx = match.start()
            open_brace_idx = match.end() - 1

            if method_name in ignored_keywords:
                continue

            # Skip unit test methods: test methods are never helpers
            if re.search(r"@Test\b", full_sig):
                continue

            # Robust brace matching ignoring strings and comments
            end_idx = cls._find_matching_brace_end(source, open_brace_idx)
            if end_idx != -1:
                full_method_text = source[start_idx:end_idx]
                inner_body = source[open_brace_idx + 1:end_idx - 1].strip()
                normalized_inner = re.sub(r"\s+", " ", inner_body)

                # Identify if this is a TODO placeholder, incomplete task stub, or stub exception
                has_todo = bool(re.search(
                    r"//\s*(?:TODO|FIXME|XXX|Write|Complete|Fill|Implement|Replace)\b|/\*\s*(?:TODO|FIXME|Write|Complete|Fill)",
                    full_method_text,
                    re.IGNORECASE,
                ))

                is_stub = (
                    has_todo
                    or normalized_inner in ("return null;", "return 0;", "return false;", "return;", "")
                    or bool(re.match(r"^throw\s+new\s+\w+Exception\([^)]*\)\s*;?$", normalized_inner))
                )

                if not is_stub and len(inner_body) > 10:
                    helpers.append({
                        "name": method_name,
                        "signature": full_sig,
                        "code": full_method_text.strip(),
                    })

        return helpers

    @classmethod
    def _extract_python_helpers(cls, source: str) -> List[Dict[str, Any]]:
        """
        Extracts python helper functions that have working bodies.
        """
        lines = source.split("\n")
        helpers: List[Dict[str, Any]] = []
        i = 0
        while i < len(lines):
            line = lines[i]
            m = re.match(r"^(\s*)def\s+([a-zA-Z0-9_]+)\s*\(([^)]*)\)\s*(?:->\s*[^:]+)?\s*:", line)
            if m:
                indent = len(m.group(1))
                name = m.group(2)
                if name.startswith("__") and name.endswith("__"):
                    i += 1
                    continue
                start_line = i
                i += 1
                body_lines = []
                while i < len(lines):
                    curr = lines[i]
                    if not curr.strip():
                        body_lines.append(curr)
                        i += 1
                        continue
                    curr_indent = len(curr) - len(curr.lstrip())
                    if curr_indent <= indent:
                        break
                    body_lines.append(curr)
                    i += 1

                full_text = "\n".join(lines[start_line:i])
                inner = "\n".join(body_lines).strip()
                has_todo = bool(re.search(r"#\s*(?:TODO|FIXME|Write|Complete|Implement)\b", full_text, re.IGNORECASE))
                is_stub = (
                    has_todo
                    or inner in ("pass", "return None", "...", "raise NotImplementedError")
                )
                if not is_stub and len(inner) > 5:
                    helpers.append({
                        "name": name,
                        "signature": line.strip(),
                        "code": full_text.strip(),
                    })
                continue
            i += 1
        return helpers

    @classmethod
    def extract_member_fields(cls, source: str) -> List[Dict[str, Any]]:
        """
        Extracts member fields, in particular in-memory state collections.
        """
        field_pattern = re.compile(
            r"^\s*((?:private|protected|public)\s+(?:final\s+)?(?:static\s+)?[\w<>\[\],\s]+?\s+([a-zA-Z0-9_]+)\s*(?:=\s*[^;]+)?\s*;)",
            re.MULTILINE,
        )
        fields = []
        for m in field_pattern.finditer(source):
            full_decl = m.group(1).strip()
            field_name = m.group(2).strip()
            is_collection = bool(re.search(r"\b(?:List|Map|Set|Queue|Deque|ArrayList|HashMap|HashSet)<", full_decl))
            fields.append({
                "name": field_name,
                "declaration": full_decl,
                "is_collection": is_collection,
            })
        return fields

    @classmethod
    def build_language_contract_directives(
        cls,
        language: str = "java",
        filename: str = "",
        language_dialect: Optional[str] = None,
        has_sample_cases: bool = False,
        problem_text: str = "",
    ) -> str:
        """
        Universal language/domain directives applicable even when starter_code is empty:
        - Java compilation unit (`<Stem>.java`) JLS §7.6 public class contract.
        - SQL projection, dialect, and deterministic ORDER BY deduction from Expected Output.
        - Cross-language deterministic map/grouped output key-ordering checks.
        """
        lang = (language or "").lower().strip()
        directives: List[str] = []

        if lang == "java" and filename:
            base = filename.replace("\\", "/").split("/")[-1].strip()
            fn_m = re.match(r"^([A-Za-z_$][A-Za-z0-9_$]*)\.java$", base)
            if fn_m:
                stem = fn_m.group(1)
                directives.append(
                    f"   - TARGET JAVA FILE CONTRACT (`{base}`):\n"
                    f"     The active editor compilation unit is `{base}`. Any `public` top-level type MUST be named `{stem}`.\n"
                    f"     NEVER declare `public class Main` inside `{base}`; use `{stem}` (e.g. `class {stem}` or `public class {stem}`)."
                )
            path_pkg = cls.infer_java_package_from_path(filename)
            if path_pkg:
                directives.append(
                    f"   - JAVA PACKAGE CONTRACT: Declared package MUST be `package {path_pkg};`. NEVER omit or alter it."
                )

        if lang in ("sql", "mysql", "postgresql", "postgres", "sqlite", "sqlite3", "mssql", "oracle", "plsql"):
            dialect_label = language_dialect or ("Standard SQL / PostgreSQL" if lang == "sql" else lang.upper())
            directives.append(
                f"   - SQL EXECUTION & DETERMINISM CONTRACT ({dialect_label}):\n"
                "     1. Emit clean executable SQL statements ONLY, terminating EVERY query with a semicolon `;` (no Markdown prose).\n"
                "     2. Match `Expected Output` column names and exact column ordering character-for-character.\n"
                "     3. IMPLICIT `ORDER BY` DEDUCTION (CRITICAL): Carefully compare the row sequence in `Expected Output` against input tables.\n"
                "        Even if the prompt omits sorting instructions, whenever `Expected Output` follows a deterministic key sequence "
                "(e.g. sorted by primary/foreign key such as `o.order_id`, `p.product_id`, or identifier, even on JOIN/LEFT JOIN/FULL OUTER JOIN), "
                "you MUST append an explicit `ORDER BY` clause so the engine returns rows in that exact sequence.\n"
                "     4. Respect dialect semantics (e.g. avoid PostgreSQL-only features in MySQL/SQLite)."
            )
        elif has_sample_cases or re.search(r"\b(?:map|dictionary|group|groupingBy|dept|summary)\b", problem_text or "", re.I):
            if lang in ("java", "cpp", "c++", "python", "python3", "javascript", "typescript", "go", "csharp", "cs"):
                directives.append(
                    "   - DETERMINISTIC OUTPUT KEY-ORDERING CHECK:\n"
                    "     When printing grouped/map/dictionary outputs against Sample/Expected Output, inspect the exact key order in Expected Output. "
                    "If keys appear sorted (ascending or descending, e.g. alphabetical or reverse-alphabetical) rather than arbitrary hash or insertion order, "
                    "use sorted associative containers (e.g. `TreeMap` / `TreeMap<>(Comparator.reverseOrder())` in Java, `std::map` in C++, `sorted(...)` in Python) so traversal order matches exactly."
                )

        return "\n".join(directives)

    @classmethod
    def build_fidelity_prompt_directives(
        cls,
        starter_code: str,
        language: str = "java",
        filename: str = "",
        language_dialect: Optional[str] = None,
        has_sample_cases: bool = False,
        problem_text: str = "",
    ) -> str:
        """
        Generates universal prompt directives enforcing:
        1. Target file & language determinism contracts (even on empty starters).
        2. Mandatory reuse and preservation of predefined starter helper functions & member collections.
        3. Top-level class/type ownership & cross-class field visibility.
        4. Pre-written TODO-slot and I/O preservation.
        """
        directives: List[str] = []
        lang = (language or "java").lower().strip()

        lang_contract = cls.build_language_contract_directives(
            language=lang,
            filename=filename,
            language_dialect=language_dialect,
            has_sample_cases=has_sample_cases,
            problem_text=problem_text,
        )
        if lang_contract:
            directives.append(lang_contract)

        if not starter_code or not starter_code.strip():
            return "\n".join(directives)

        helpers = cls.extract_predefined_helpers(starter_code, language=lang)
        fields = cls.extract_member_fields(starter_code)

        if helpers:
            helper_names = [f"'{h['name']}()'" for h in helpers]
            directives.append(
                f"   - PREDEFINED HELPER FUNCTIONS (REUSE & PRESERVATION):\n"
                f"     The starter code in '{filename or 'this file'}' defines working helper method(s): {', '.join(helper_names)}.\n"
                f"     1. REUSE: Call and leverage these existing helper methods where appropriate in your solution rather than rewriting redundant duplicate logic.\n"
                f"     2. PRESERVATION: Retain the declarations of these helper methods ({', '.join(helper_names)}) in your final output. Do NOT omit or rewrite them.\n"
            )

        collection_fields = [f for f in fields if f["is_collection"]]
        if collection_fields:
            col_names = [f"'{f['name']}'" for f in collection_fields]
            directives.append(
                f"   - IN-MEMORY DATA STORAGE FIDELITY:\n"
                f"     This class uses in-memory state via {', '.join(col_names)} (e.g. {collection_fields[0]['declaration']}).\n"
                f"     Implement required endpoints/logic by directly operating on this in-memory collection and calling existing helper methods.\n"
                f"     Preserve the field declaration intact at the top of the class.\n"
            )

        meta = cls.analyze_starter_template(starter_code, language=language)
        if meta["leading_comments"]:
            directives.append(
                "   - PRESERVE STARTER COMMENTS: Keep the starter code's leading/reference comments "
                "(such as commented-out Node/ListNode/TreeNode struct or class definitions) verbatim and commented out.\n"
            )
        if meta["commented_types"]:
            types_str = ", ".join(meta["commented_types"])
            directives.append(
                f"   - DO NOT REDEFINE COMMENTED TYPES: The type(s) ({types_str}) are commented out because the hidden "
                f"judge driver already defines them. Do NOT uncomment or write a new definition for {types_str}.\n"
            )
        if meta["is_partial_harness"]:
            directives.append(
                "   - PARTIAL HARNESS MODE (NO main()): This starter code is a function/class-only harness without an entrypoint. "
                "Complete ONLY the existing function/class preserving exact signatures. NEVER add int main(), public static void main, "
                "if __name__ == '__main__', test harnesses, or stdin/stdout driver loops.\n"
            )

        starter_pkg = cls.extract_java_package(starter_code) if lang == "java" else ""
        if starter_pkg and not cls.infer_java_package_from_path(filename):
            directives.append(
                f"   - PRESERVE JAVA PACKAGE DECLARATION: `{filename or 'this file'}` declares `package {starter_pkg};`. "
                "Keep `package {pkg};` exact and NEVER drop it.".replace("{pkg}", starter_pkg)
            )

        starter_types = cls.extract_top_level_types(starter_code, language=language)
        if len(starter_types) == 1 and starter_types[0]["kind"] == "class":
            st0 = starter_types[0]
            stem_hint = ""
            if filename:
                base = filename.replace("\\", "/").split("/")[-1].strip()
                fn_m = re.match(r"^([A-Za-z_$][A-Za-z0-9_$]*)\.java$", base)
                if fn_m:
                    stem_hint = fn_m.group(1)
            # Only lock single starter class name when it doesn't conflict with the active .java tab name
            if not (lang == "java" and stem_hint and st0["name"] != stem_hint and st0["is_public"]):
                vis_note = " (preserving exact class name and visibility)" if not st0["is_public"] else ""
                directives.append(
                    f"   - ENTRYPOINT CLASS NAME CONTRACT: Preserve `{st0['name']}`{vis_note}; do NOT rename it to `Main` or `Solution`.\n"
                )
        elif len(starter_types) >= 2:
            ownership_lines = []
            for idx, t in enumerate(starter_types, 1):
                methods_desc = ", ".join(f"`{m}()`" for m in t["method_names"]) if t["method_names"] else "(fields/constructors)"
                role_tag = " [public / entrypoint]" if t["is_public"] or t["has_main"] else ""
                ownership_lines.append(f"     {idx}. `{t['header']}`{role_tag} -> owns: {methods_desc}")
            directives.append(
                "   - TOP-LEVEL TYPE & METHOD OWNERSHIP CONTRACT (DO NOT MERGE OR DROP TYPES):\n"
                f"     This file declares {len(starter_types)} separate top-level types whose boundaries and modifiers MUST remain intact:\n"
                + "\n".join(ownership_lines) + "\n"
                "     STRICT STRUCTURAL RULES:\n"
                "     * NEVER merge methods (especially `main()` or utilities) from one top-level class into another top-level class.\n"
                "     * NEVER drop any top-level class declaration or add `public` to non-public helper classes.\n"
                "     * CROSS-TYPE FIELD ACCESS: Do NOT mark a field `private` if another class in this file accesses `obj.field` directly; preserve default/accessible visibility.\n"
            )

        has_todo = bool(
            re.search(r"(?://|#|/\*)\s*(?:TODO|FIXME|XXX)\b", starter_code, re.IGNORECASE)
        )
        if has_todo and meta["has_entrypoint"]:
            scanner_note = (
                " Inside pre-written `Scanner` loops/prompts that use token reads (e.g. `nextInt()`) without a `nextLine()` flush, "
                "use `sc.next()` for single-token strings unless the problem explicitly specifies multi-word lines with spaces.\n"
                if "Scanner" in starter_code
                else "\n"
            )
            directives.append(
                "   - EXACT TODO-SLOT & PRE-WRITTEN I/O FIDELITY:\n"
                "     Replace ONLY `TODO`/`FIXME` lines and empty/stub bodies cleanly in place.\n"
                "     Preserve existing imports/includes, pre-written prompts, conditionals, and trailing resource cleanup (e.g. `sc.close()`) verbatim."
                f"{scanner_note}"
            )

        return "\n".join(directives)

    @classmethod
    def strip_test_methods(cls, code: str) -> str:
        """
        Removes any @Test methods and MockMvc calls that leaked into a non-test production file.
        Uses robust brace counting to ensure clean, surgical excision without syntax errors.
        """
        if not code or "@Test" not in code:
            return code

        # Regex to locate @Test annotation and its method header
        test_pattern = re.compile(
            r"([ \t]*@Test(?:\([^\)]*\))?\s*(?:@\w+(?:\([^\)]*\))?\s*)*"
            r"(?:public|protected|private|\s)*"
            r"[\w<>\[\],\s]+?\s+([a-zA-Z0-9_]+)\s*\([^)]*\)\s*(?:throws\s+[\w,\s]+)?)\s*\{",
            re.MULTILINE,
        )

        cleaned = code
        while True:
            m = test_pattern.search(cleaned)
            if not m:
                break
            start_idx = m.start()
            open_brace_idx = m.end() - 1
            end_idx = cls._find_matching_brace_end(cleaned, open_brace_idx)

            if end_idx != -1:
                cleaned = cleaned[:start_idx].rstrip() + "\n" + cleaned[end_idx:].lstrip()
            else:
                next_brace = cleaned.find("}", open_brace_idx)
                if next_brace != -1:
                    cleaned = cleaned[:start_idx].rstrip() + "\n" + cleaned[next_brace + 1:].lstrip()
                else:
                    break

        return cleaned

    @classmethod
    def heal_missing_assets(
        cls,
        generated_code: str,
        starter_code: str,
        language: str = "java",
        target_filename: Optional[str] = None,
    ) -> str:
        """Applies deterministic starter harness preservation and file-contract enforcement."""
        return cls.enforce_harness_fidelity(
            generated_code,
            starter_code,
            language=language,
            target_filename=target_filename,
        )
