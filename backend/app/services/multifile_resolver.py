"""
FastAC — Phase 7.5 Multi-File Dependency Resolver & Typed Contract Extractor
Provides:
1. Dependency-aware topological sort for multi-file workspace generation.
2. Typed interface/contract extraction to replace brittle text slicing.
3. Cycle handling and fallback heuristics.
"""

import os
import re
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple
from collections import defaultdict, deque
import logging

logger = logging.getLogger("fastac.multifile")

HARD_TOOLING_CONFIG_BASENAMES: frozenset[str] = frozenset({
    "eslint.config.js",
    "eslint.config.mjs",
    "eslint.config.cjs",
    "eslint.config.ts",
    ".eslintrc",
    ".eslintrc.js",
    ".eslintrc.cjs",
    ".eslintrc.json",
    ".eslintrc.yml",
    ".eslintrc.yaml",
    "prettier.config.js",
    "prettier.config.mjs",
    "prettier.config.cjs",
    ".prettierrc",
    ".prettierrc.json",
    ".prettierrc.js",
    ".prettierrc.cjs",
    ".prettierrc.yml",
    ".prettierrc.yaml",
    ".prettierignore",
    "stylelint.config.js",
    ".stylelintrc",
    ".stylelintrc.json",
    ".editorconfig",
    ".gitignore",
    ".gitattributes",
    ".browserslistrc",
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "npm-shrinkwrap.json",
    "mvnw",
    "mvnw.cmd",
    "gradlew",
    "gradlew.bat",
    "help.md",
    "readme.md",
})

BUILD_AND_BUNDLER_CONFIG_BASENAMES: frozenset[str] = frozenset({
    "vite.config.ts",
    "vite.config.js",
    "vite.config.mjs",
    "vite.config.mts",
    "vitest.config.ts",
    "vitest.config.js",
    "vitest.config.mjs",
    "jest.config.js",
    "jest.config.ts",
    "jest.config.mjs",
    "postcss.config.js",
    "postcss.config.cjs",
    "postcss.config.mjs",
    "tailwind.config.js",
    "tailwind.config.ts",
    "tailwind.config.cjs",
    "next.config.js",
    "next.config.mjs",
    "next.config.ts",
    "babel.config.js",
    "babel.config.json",
    "webpack.config.js",
    "rollup.config.js",
    "craco.config.js",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "tsconfig.base.json",
    "jsconfig.json",
    "package.json",
    "pom.xml",
    "build.gradle",
    "build.gradle.kts",
    "settings.gradle",
    "settings.gradle.kts",
    "appsettings.json",
    "appsettings.development.json",
    "appsettings.production.json",
    "launchsettings.json",
    "pyproject.toml",
    "requirements.txt",
    "setup.py",
    "setup.cfg",
    "go.mod",
    "go.sum",
    "dockerfile",
    "docker-compose.yml",
    "docker-compose.yaml",
})

CONTEXT_NOISE_CONFIG_BASENAMES: frozenset[str] = HARD_TOOLING_CONFIG_BASENAMES | frozenset({
    "vite.config.ts",
    "vite.config.js",
    "vite.config.mjs",
    "vite.config.mts",
    "vitest.config.ts",
    "vitest.config.js",
    "vitest.config.mjs",
    "jest.config.js",
    "jest.config.ts",
    "jest.config.mjs",
    "postcss.config.js",
    "postcss.config.cjs",
    "postcss.config.mjs",
    "tailwind.config.js",
    "tailwind.config.ts",
    "tailwind.config.cjs",
    "next.config.js",
    "next.config.mjs",
    "next.config.ts",
    "babel.config.js",
    "babel.config.json",
    "webpack.config.js",
    "rollup.config.js",
    "craco.config.js",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "tsconfig.base.json",
    "jsconfig.json",
})


def sanitize_workspace_filename(filename: str) -> str:
    """Strips IDE decoration/diagnostic suffixes (e.g. ' • 1 problem in this file', ', readonly') cleanly."""
    clean = (filename or "").strip()
    clean = re.sub(
        r"\s*[•·]\s*(?:\d+\s+(?:problems?|errors?|warnings?)\s+in\s+this\s+file|contains\s+emphasized\s+items|modified|readonly|untracked|ignored|deleted|added|renamed|git\b).*$",
        "",
        clean,
        flags=re.IGNORECASE,
    )
    clean = re.sub(r",\s*(?:readonly|modified|pinned|preview)\s*$", "", clean, flags=re.IGNORECASE)
    clean = re.sub(r"(\.[a-zA-Z0-9]{1,8})\s+\d+\+?\s*$", r"\1", clean)
    return clean.strip()


def is_pure_tooling_noise_file(filename: str) -> bool:
    """Returns True for lint/formatter/bundler/tsconfig/lock files that add prompt noise without code contracts."""
    base = os.path.basename(sanitize_workspace_filename(filename).replace("\\", "/")).lower()
    if not base:
        return False
    if base in CONTEXT_NOISE_CONFIG_BASENAMES:
        return True
    return base.startswith(("eslint.config.", ".eslintrc", "prettier.config.", ".prettierrc", "tsconfig.", "vitest.config.", "jest.config.", "vite.config."))


def _count_braces_outside_literals(line: str, in_block_comment: bool = False) -> Tuple[int, bool]:
    """Counts net curly brace delta ({ minus }) ignoring string/char literals and comments."""
    delta = 0
    in_string: Optional[str] = None
    i = 0
    n = len(line)
    while i < n:
        ch = line[i]
        nxt = line[i + 1] if i + 1 < n else ""
        if in_block_comment:
            if ch == "*" and nxt == "/":
                in_block_comment = False
                i += 2
                continue
            i += 1
            continue
        if in_string:
            if ch == "\\":
                i += 2
                continue
            if ch == in_string:
                in_string = None
            i += 1
            continue
        if ch == "/" and nxt == "/":
            break
        if ch == "/" and nxt == "*":
            in_block_comment = True
            i += 2
            continue
        if ch in ('"', "'"):
            in_string = ch
            i += 1
            continue
        if ch == "{":
            delta += 1
        elif ch == "}":
            delta -= 1
        i += 1
    return delta, in_block_comment


def file_order_key(name: str, all_filenames: Optional[Iterable[str]] = None) -> int:
    """Universal architectural dependency layer key for topological tie-breaking."""
    n = sanitize_workspace_filename(name).lower().replace("\\", "/")
    base_orig = os.path.basename(sanitize_workspace_filename(name))
    base_clean = os.path.basename(n)
    stem = os.path.splitext(base_clean)[0]

    if (
        n.endswith((".csproj", ".sln"))
        or is_pure_tooling_noise_file(name)
        or base_clean in BUILD_AND_BUNDLER_CONFIG_BASENAMES
        or base_clean.startswith("appsettings")
        or (n.endswith(".sql") and any(k in base_clean for k in ("schema", "ddl", "init", "seed")))
    ):
        return 0
    if any(k in n for k in ("type", "interface", "model", "schema", "dto", "entity", "enum", "exception")):
        return 1
    if base_clean.endswith(".cs") and bool(re.match(r"^I[A-Z]", base_orig)):
        return 1
    if all_filenames and stem:
        for sib in all_filenames:
            sib_low = sib.lower()
            if sib_low != n:
                sib_base = os.path.splitext(os.path.basename(sib_low))[0]
                if sib_base.startswith(stem) and any(r in sib_low for r in ("repo", "dao", "service", "controller")):
                    return 1
    if any(k in n for k in ("config", "util", "repo", "dao", "hook", "store", "slice", "helper", "security")):
        return 2
    if any(k in n for k in ("service", "api", "crud", "client", "manager")):
        return 3
    if any(k in n for k in ("component", "controller", "route", "view", "handler", "endpoint", "resource")):
        return 4
    if (
        any(k in n for k in ("app", "main", "index", "runner", "application", "server"))
        or base_clean in ("program.cs", "startup.cs")
    ):
        return 5
    if "test" in base_clean or "/test/" in n or "/tests/" in n or "src/test" in n or ".tests/" in n:
        return 7
    return 6


_JAVA_CONTROL_KEYWORDS = frozenset({
    "if", "for", "while", "switch", "catch", "synchronized", "return", "throw", "new", "super", "this", "else", "try",
})


def _strip_comments_and_strings(code: str) -> str:
    """Removes comments and string literals for accurate structural symbol scanning."""
    out: List[str] = []
    i = 0
    n = len(code)
    in_block = False
    in_line = False
    in_str: Optional[str] = None
    while i < n:
        ch = code[i]
        nxt = code[i + 1] if i + 1 < n else ""
        if in_line:
            if ch == "\n":
                in_line = False
                out.append("\n")
            i += 1
            continue
        if in_block:
            if ch == "*" and nxt == "/":
                in_block = False
                i += 2
            else:
                if ch == "\n":
                    out.append("\n")
                i += 1
            continue
        if in_str:
            if ch == "\\":
                i += 2
                continue
            if ch == in_str:
                in_str = None
            i += 1
            continue
        if ch == "/" and nxt == "/":
            in_line = True
            i += 2
            continue
        if ch == "/" and nxt == "*":
            in_block = True
            i += 2
            continue
        if ch in ('"', "'"):
            in_str = ch
            out.append(" ")
            i += 1
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def extract_file_scope(code: str, language: str = "") -> str:
    """Extracts canonical namespace (C#) or package (Java/Kotlin) declaration from source."""
    if not code:
        return ""
    clean = _strip_comments_and_strings(code)
    lang = (language or "").lower()
    if lang in ("csharp", "cs"):
        m = re.search(r"^\s*namespace\s+([A-Za-z0-9_\.]+)\s*[;{]", clean, re.MULTILINE)
        return f"ns:{m.group(1)}" if m else ""
    if lang in ("java", "kotlin", "kt", "scala"):
        m = re.search(r"^\s*package\s+([A-Za-z0-9_\.]+)\s*;", clean, re.MULTILINE)
        return f"pkg:{m.group(1)}" if m else ""
    m_cs = re.search(r"^\s*namespace\s+([A-Za-z0-9_\.]+)\s*[;{]", clean, re.MULTILINE)
    if m_cs:
        return f"ns:{m_cs.group(1)}"
    m_java = re.search(r"^\s*package\s+([A-Za-z0-9_\.]+)\s*;", clean, re.MULTILINE)
    if m_java:
        return f"pkg:{m_java.group(1)}"
    return ""


def extract_declared_types_only(code: str, filename: str) -> List[str]:
    """Extracts explicit top-level / module type or exported symbol names declared inside code."""
    base = filename.split("/")[-1].split("\\")[-1]
    ext = base.split(".")[-1].lower() if "." in base else ""
    clean = _strip_comments_and_strings(code)
    found: List[str] = []
    seen: Set[str] = set()

    def _add(sym: str) -> None:
        if sym and sym not in seen:
            seen.add(sym)
            found.append(sym)

    if ext in ("java", "kt", "scala", "cs"):
        for cm in re.findall(
            r"\b(?:public\s+|internal\s+|protected\s+|private\s+|partial\s+|abstract\s+|static\s+|sealed\s+)*"
            r"(?:class|interface|enum|record|struct)\s+([A-Za-z_][A-Za-z0-9_]*)\b",
            clean,
        ):
            _add(cm)
    elif ext in ("ts", "tsx", "js", "jsx"):
        for tm in re.findall(r"\b(?:export\s+(?:default\s+)?)?(?:class|interface|type|enum)\s+([A-Za-z_][A-Za-z0-9_]*)\b", clean):
            _add(tm)
        for cm in re.findall(r"\bexport\s+(?:const|function|let|async\s+function)\s+([A-Za-z_][A-Za-z0-9_]*)\b", clean):
            _add(cm)
    elif ext == "py":
        for pm in re.findall(r"^(?:class|async\s+def|def)\s+([A-Za-z_][A-Za-z0-9_]*)\b", clean, re.MULTILINE):
            _add(pm)
    elif ext == "go":
        for gm in re.findall(r"\btype\s+([A-Za-z_][A-Za-z0-9_]*)\s+(?:struct|interface)\b", clean):
            _add(gm)
    elif ext == "sql":
        for sm in re.findall(
            r"\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|PROCEDURE|FUNCTION)\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_\.]*)",
            clean,
            re.IGNORECASE,
        ):
            _add(sm)
    return found


def is_meaningful_context_file(code: str, filename: str = "") -> bool:
    """
    Returns True when a file carries substantive code, declarations, or build config,
    filtering out empty placeholder-only stubs (`// Write your code here`) and tooling noise configs.
    """
    if not code or not code.strip():
        return False
    if is_pure_tooling_noise_file(filename):
        return False
    low_name = sanitize_workspace_filename(filename).lower()
    if low_name.endswith((".csproj", ".sln", ".xml", ".json", ".sql", ".yml", ".yaml", ".properties")):
        return len(code.strip()) >= 5
    if low_name.endswith((".html", ".htm")):
        no_html_comments = re.sub(r"<!--[\s\S]*?-->", "", code).strip()
        return len(no_html_comments) >= 5
    if low_name.endswith((".css", ".scss")):
        no_css_comments = _strip_comments_and_strings(code).strip()
        return len(no_css_comments) >= 5

    if extract_declared_types_only(code, filename):
        return True

    stripped_no_comments = _strip_comments_and_strings(code)
    meaningful_lines = 0
    for ln in stripped_no_comments.splitlines():
        s = ln.strip()
        if not s or s in ("{", "}", "};", ";"):
            continue
        if re.match(r"^(?:package\s+[\w.]+;|using\s+[\w.]+;|import\s+[^;]+;|namespace\s+[\w.]+\s*[{;]?)$", s):
            continue
        meaningful_lines += 1
        if meaningful_lines >= 2:
            return True
    return False


def extract_file_symbols_and_imports(files: Dict[str, str]) -> Tuple[Dict[str, Set[str]], Dict[str, Set[str]]]:
    """
    Scans files to extract:
    1. declared_symbols: {filename -> set of symbols declared in this file}
    2. referenced_symbols: {filename -> set of symbols or imported file names referenced}
    """
    declared: Dict[str, Set[str]] = defaultdict(set)
    referenced: Dict[str, Set[str]] = defaultdict(set)

    # Pre-populate symbol names from filenames (e.g. User.java -> User, user_service.py -> user_service)
    for fname in files.keys():
        base = fname.split("/")[-1].split("\\")[-1]
        name_no_ext = base.split(".")[0]
        declared[fname].add(name_no_ext)

    for fname, code in files.items():
        for sym in extract_declared_types_only(code, fname):
            declared[fname].add(sym)

    for fname, code in files.items():
        for other_fname, other_symbols in declared.items():
            if other_fname == fname:
                continue
            other_base = other_fname.split("/")[-1].split("\\")[-1].split(".")[0]
            for sym in other_symbols:
                if len(sym) < 2:
                    continue
                pattern = rf"\b{re.escape(sym)}\b"
                if re.search(pattern, code):
                    referenced[fname].add(other_fname)
                    break

            rel_pattern = rf"['\"].*?{re.escape(other_base)}['\"]"
            if re.search(rel_pattern, code):
                referenced[fname].add(other_fname)

    return declared, referenced


def sort_workspace_files_topologically(files: Dict[str, str]) -> List[str]:
    """
    Constructs a dependency DAG where an edge exists U -> V if V depends on U
    (meaning U must be resolved before V).
    Performs Kahn's algorithm with architectural priority tie-breaking.
    Gracefully resolves cycles without failure.
    """
    if not files:
        return []
    if len(files) == 1:
        return list(files.keys())

    all_keys = list(files.keys())
    _, referenced = extract_file_symbols_and_imports(files)

    # Edge: U -> V (U enables V)
    adj: Dict[str, Set[str]] = defaultdict(set)
    in_degree: Dict[str, int] = {f: 0 for f in files}

    for v, deps in referenced.items():
        for u in deps:
            if u in files and u != v:
                if v not in adj[u]:
                    adj[u].add(v)
                    in_degree[v] += 1

    queue = deque(
        sorted([f for f in files if in_degree[f] == 0], key=lambda x: (file_order_key(x, all_keys), x))
    )

    result: List[str] = []

    while queue:
        u = queue.popleft()
        result.append(u)

        for v in sorted(adj[u], key=lambda x: (file_order_key(x, all_keys), x)):
            in_degree[v] -= 1
            if in_degree[v] == 0:
                queue.append(v)

        if len(queue) > 1:
            sorted_q = sorted(queue, key=lambda x: (file_order_key(x, all_keys), x))
            queue = deque(sorted_q)

    if len(result) < len(files):
        remaining = [f for f in files if f not in set(result)]
        logger.warning(
            f"Dependency cycle detected among multi-file project workspace: {remaining}. "
            "Falling back to architectural layer priority order for cyclic files."
        )
        remaining.sort(key=lambda x: (file_order_key(x, all_keys), x))
        result.extend(remaining)

    return result


def extract_typed_contracts(code: str, filename: str, language: str, strip_imports: bool = False) -> str:
    """
    Extracts a high-fidelity, concise API contract from a completed source file.
    Preserves package/namespace declarations, ALL top-level types in the file, constructors,
    interface/repository signatures, fields/properties, and method signatures while stripping bodies.
    """
    if not code or len(code.strip()) < 50:
        return code

    lang = language.lower() if language else ""
    if not lang or lang == "text":
        base = filename.split(".")[-1].lower() if "." in filename else ""
        if base in ("java", "kt"):
            lang = "java"
        elif base == "cs":
            lang = "csharp"
        elif base in ("ts", "tsx"):
            lang = "typescript"
        elif base in ("js", "jsx"):
            lang = "javascript"
        elif base == "py":
            lang = "python"
        elif base in ("cpp", "c", "h", "hpp"):
            lang = "cpp"

    if lang == "java":
        return _extract_java_contract(code, strip_imports=strip_imports)
    elif lang in ("csharp", "cs"):
        return _extract_csharp_contract(code, strip_imports=strip_imports)
    elif lang in ("typescript", "javascript"):
        return _extract_typescript_contract(code, strip_imports=strip_imports)
    elif lang == "python":
        return _extract_python_contract(code, strip_imports=strip_imports)
    else:
        return code[:1500]


def _extract_java_contract(code: str, strip_imports: bool = False) -> str:
    """
    Extracts Java package, (optional) imports, ALL top-level class/interface/enum/record headers,
    fields, constructors, and interface + public/protected/package method signatures without bodies.
    """
    lines = code.splitlines()
    output_lines: List[str] = []
    in_class = False
    is_interface = False
    is_enum = False
    current_class_name = ""
    brace_depth = 0
    in_block_comment = False
    pending_annotations: List[str] = []
    pending_sig: List[str] = []

    field_pattern = re.compile(
        r"^\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:private|public|protected)?\s*(?:static\s+)?(?:final\s+)?(?:transient\s+)?(?:volatile\s+)?"
        r"[A-Za-z_][A-Za-z0-9_<>\[\].,?\s]*\s+[A-Za-z_][A-Za-z0-9_]*\s*(?:=[^;{}]+)?;\s*$"
    )
    class_pattern = re.compile(
        r"^\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:public|protected|private)?\s*(?:abstract\s+|final\s+|static\s+|sealed\s+)*"
        r"(class|interface|enum|record)\s+([A-Za-z_][A-Za-z0-9_]*)"
    )
    ctor_pattern = re.compile(
        r"^\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:(public|protected|private)\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(?:throws\s+[^{;]+)?(?:\{|;)"
    )
    method_sig_pattern = re.compile(
        r"^\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:(public|protected|private)\s+)?(?:(?:static|final|abstract|default|synchronized|native)\s+)*"
        r"(?:<[^>]+>\s+)?([A-Za-z_][A-Za-z0-9_<>\[\].,?\s]*?)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(?:throws\s+[^{;]+)?(?:\{|;)"
    )

    def _emit_signature_buffer(sig_text: str) -> bool:
        collapsed = " ".join(part.strip() for part in sig_text.splitlines() if part.strip())
        # Check constructor match matching enclosing type name
        cm = ctor_pattern.match(collapsed)
        if cm and current_class_name and cm.group(2) == current_class_name:
            access = cm.group(1)
            params = cm.group(3).strip()
            if access == "private":
                return False
            prefix = f"{access} " if access else ""
            output_lines.extend(pending_annotations)
            output_lines.append(f"    {prefix}{current_class_name}({params});")
            return True

        mm = method_sig_pattern.match(collapsed)
        if mm:
            access = mm.group(1)
            ret_type = mm.group(2).strip()
            method_name = mm.group(3).strip()
            params = mm.group(4).strip()
            if method_name in _JAVA_CONTROL_KEYWORDS or ret_type in _JAVA_CONTROL_KEYWORDS:
                return False
            if access == "private" and not is_interface:
                return False
            prefix = f"{access} " if access else ""
            output_lines.extend(pending_annotations)
            output_lines.append(f"    {prefix}{ret_type} {method_name}({params});")
            return True
        return False

    for line in lines:
        was_in_block = in_block_comment
        delta, in_block_comment = _count_braces_outside_literals(line, in_block_comment)
        stripped = line.strip()

        if not stripped or stripped.startswith(("//", "/*", "*")) or (was_in_block and "*/" not in stripped):
            brace_depth = max(0, brace_depth + delta)
            if in_class and brace_depth <= 0:
                output_lines.append("}")
                in_class = False
                is_interface = False
                is_enum = False
                current_class_name = ""
            continue
        if was_in_block and "*/" in stripped:
            brace_depth = max(0, brace_depth + delta)
            continue

        if stripped.startswith("@") and not pending_sig:
            if not in_class or brace_depth == 1:
                pending_annotations.append(line)
            brace_depth = max(0, brace_depth + delta)
            continue

        if not in_class and stripped.startswith("package "):
            output_lines.append(line.rstrip())
            pending_annotations = []
            continue

        if not in_class and stripped.startswith("import "):
            if not strip_imports:
                output_lines.append(line.rstrip())
            pending_annotations = []
            continue

        if not in_class:
            cls_m = class_pattern.search(line)
            if cls_m:
                output_lines.extend(pending_annotations)
                pending_annotations = []
                output_lines.append(line.rstrip())
                kind = cls_m.group(1)
                current_class_name = cls_m.group(2)
                is_interface = kind == "interface"
                is_enum = kind == "enum"
                in_class = True
                brace_depth = max(0, brace_depth + delta)
                if "{" in line and brace_depth <= 0:
                    output_lines.append("}")
                    in_class = False
                    is_interface = False
                    is_enum = False
                    current_class_name = ""
                continue
            brace_depth = max(0, brace_depth + delta)
            continue

        # Inside top-level class / interface / enum / record
        if brace_depth == 0 and stripped == "{":
            output_lines.append(line.rstrip())
            brace_depth += delta
            continue

        if brace_depth == 1:
            if pending_sig:
                pending_sig.append(line)
                joined = "\n".join(pending_sig)
                if (joined.count("(") <= joined.count(")")) and ("{" in joined or ";" in joined):
                    _emit_signature_buffer(joined)
                    pending_annotations = []
                    pending_sig = []
                brace_depth = max(0, brace_depth + delta)
                if brace_depth <= 0:
                    output_lines.append("}")
                    in_class = False
                    is_interface = False
                    is_enum = False
                    current_class_name = ""
                continue

            # Preserve inner class/enum header declarators concisely
            inner_m = class_pattern.search(line)
            if inner_m and inner_m.group(2) != current_class_name:
                output_lines.extend(pending_annotations)
                pending_annotations = []
                output_lines.append(f"    {stripped.rstrip('{').strip()} {{ ... }}")
                brace_depth = max(0, brace_depth + delta)
                continue

            # Enum constants
            if is_enum and "(" not in stripped and not stripped.startswith("}") and not field_pattern.search(line):
                const_line = stripped.rstrip(";").rstrip(",").strip()
                if const_line and re.match(r"^[A-Z0-9_,\s]+$", const_line):
                    output_lines.append(f"    {stripped}")
                    brace_depth = max(0, brace_depth + delta)
                    if brace_depth <= 0:
                        output_lines.append("}")
                        in_class = False
                        is_enum = False
                        current_class_name = ""
                    continue

            # Field declarations (must not contain '(')
            if "(" not in stripped and "{" not in stripped and field_pattern.search(line):
                output_lines.extend(pending_annotations)
                pending_annotations = []
                output_lines.append(line.rstrip())
                brace_depth = max(0, brace_depth + delta)
                continue

            # Method or constructor header (single-line or multi-line)
            if "(" in stripped and not any(stripped.startswith(k) for k in ("if ", "if(", "for ", "for(", "while ", "while(", "switch ", "return ", "throw ", "static {")):
                if (stripped.count("(") <= stripped.count(")")) and ("{" in stripped or ";" in stripped):
                    _emit_signature_buffer(line)
                    pending_annotations = []
                else:
                    pending_sig = [line]
                brace_depth = max(0, brace_depth + delta)
                if brace_depth <= 0:
                    output_lines.append("}")
                    in_class = False
                    is_interface = False
                    is_enum = False
                    current_class_name = ""
                continue

        pending_annotations = []
        pending_sig = []
        brace_depth = max(0, brace_depth + delta)
        if brace_depth <= 0:
            output_lines.append("}")
            in_class = False
            is_interface = False
            is_enum = False
            current_class_name = ""

    if in_class:
        output_lines.append("}")

    result = "\n".join(output_lines).strip()
    return result if len(result) > 30 else code[:1500]


def _extract_typescript_contract(code: str, strip_imports: bool = False) -> str:
    """Extracts TS/JS exports including multi-line interfaces, types, enums, and function/class signatures."""
    lines = code.splitlines()
    output_lines: List[str] = []
    block_depth = 0
    in_exported_shape = False
    in_block_comment = False

    for line in lines:
        delta, in_block_comment = _count_braces_outside_literals(line, in_block_comment)
        stripped = line.strip()

        if in_exported_shape:
            output_lines.append(line.rstrip())
            block_depth += delta
            if block_depth <= 0:
                in_exported_shape = False
                block_depth = 0
            continue

        if stripped.startswith("import "):
            if not strip_imports:
                output_lines.append(line.rstrip())
        elif re.match(r"^export\s+(?:declare\s+)?(?:interface|type|enum)\s+", stripped):
            output_lines.append(line.rstrip())
            if delta > 0:
                in_exported_shape = True
                block_depth = delta
        elif re.match(r"^export\s+(?:default\s+)?(?:abstract\s+)?class\s+", stripped):
            output_lines.append(line.rstrip())
        elif stripped.startswith(("export const ", "export function ", "export async function ")):
            if "{" in stripped:
                sig = line.split("{")[0].rstrip() + ";"
                output_lines.append(sig)
            else:
                output_lines.append(line.rstrip())
        elif stripped.startswith("export default "):
            output_lines.append(line.rstrip())

    result = "\n".join(output_lines).strip()
    return result if len(result) > 30 else code[:1500]


def _extract_python_contract(code: str, strip_imports: bool = False) -> str:
    """Extracts Python class declarations, type hints, and def signatures."""
    lines = code.splitlines()
    output_lines: List[str] = []
    in_class = False

    def_pattern = re.compile(r"^(\s*(?:async\s+)?def\s+[A-Za-z0-9_]+\s*\(.*?\)(?:\s*->\s*[^:]+)?)\s*:\s*(?:$|#)")
    field_pattern = re.compile(r"^(\s+[A-Za-z0-9_]+)\s*:\s*([A-Za-z0-9_\[\],\s\.\'\"]+)(?:\s*=.*)?$")

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        if stripped.startswith("from ") or stripped.startswith("import "):
            if not strip_imports:
                output_lines.append(line)
            continue

        if stripped.startswith("class "):
            output_lines.append(line)
            in_class = True
            continue

        def_match = def_pattern.match(line)
        if def_match:
            sig = def_match.group(1).rstrip()
            output_lines.append(f"{sig}: ...")
            continue

        if in_class and not any(
            stripped.startswith(k)
            for k in ("if ", "for ", "while ", "try:", "except", "with ", "return ", "self.", "raise ", "pass")
        ):
            field_match = field_pattern.match(line)
            if field_match:
                attr_name = field_match.group(1).rstrip()
                attr_type = field_match.group(2).strip()
                output_lines.append(f"{attr_name}: {attr_type}")

    result = "\n".join(output_lines).strip()
    return result if len(result) > 30 else code[:1500]


def _extract_csharp_contract(code: str, strip_imports: bool = False) -> str:
    """
    Extracts C# namespace, (optional) usings, attributes, ALL top-level classes/interfaces/records/enums/structs,
    properties, constructors, and method signatures while preserving multi-type files without early cutoff.
    """
    lines = code.splitlines()
    output_lines: List[str] = []
    in_namespace_block = False
    pending_namespace_brace = False
    namespace_brace_level = 0
    in_type = False
    is_enum = False
    type_entry_depth = 0
    brace_depth = 0
    in_block_comment = False
    pending_attrs: List[str] = []
    pending_sig: List[str] = []

    type_pattern = re.compile(
        r"^\s*(?:\[[^\]]+\]\s*)*(?:public|internal|protected|private)?\s*(?:abstract|sealed|static|partial|readonly)?\s*"
        r"(class|interface|record|enum|struct)\s+([A-Za-z_][A-Za-z0-9_]*)"
    )
    prop_pattern = re.compile(
        r"^\s*(?:\[[^\]]+\]\s*)*(?:public|internal|protected)?\s*(?:static\s+|virtual\s+|override\s+|required\s+)*"
        r"[^;{}()=]+\{\s*(?:get|set|init)[^}]*\}"
    )

    for line in lines:
        delta, in_block_comment = _count_braces_outside_literals(line, in_block_comment)
        stripped = line.strip()

        if not stripped or stripped.startswith(("//", "/*", "*")):
            brace_depth = max(0, brace_depth + delta)
            if in_type and brace_depth <= type_entry_depth:
                output_lines.append("}")
                in_type = False
                is_enum = False
            continue

        if stripped.startswith("[") and not pending_sig:
            if not in_type or brace_depth <= type_entry_depth + 1:
                pending_attrs.append(line.rstrip())
            brace_depth = max(0, brace_depth + delta)
            continue

        if not in_type and (stripped.startswith("using ") or stripped.startswith("global using ")) and stripped.endswith(";"):
            if not strip_imports:
                output_lines.append(line.rstrip())
            pending_attrs = []
            continue

        if not in_type and stripped.startswith("namespace "):
            pending_attrs = []
            output_lines.append(line.rstrip())
            if delta > 0:
                in_namespace_block = True
                namespace_brace_level = brace_depth
                brace_depth += delta
            elif not stripped.endswith(";"):
                pending_namespace_brace = True
            continue

        if pending_namespace_brace and stripped == "{":
            output_lines.append(line.rstrip())
            pending_namespace_brace = False
            in_namespace_block = True
            namespace_brace_level = brace_depth
            brace_depth += delta
            continue

        if not in_type:
            tm = type_pattern.search(line)
            if tm:
                output_lines.extend(pending_attrs)
                pending_attrs = []
                kind = tm.group(1)
                type_entry_depth = brace_depth
                output_lines.append(line.rstrip())
                if kind == "record" and stripped.endswith(";") and delta == 0:
                    continue
                if kind == "enum" and delta == 0 and "}" in stripped:
                    continue
                in_type = True
                is_enum = kind == "enum"
                brace_depth = max(0, brace_depth + delta)
                if "{" in stripped and brace_depth <= type_entry_depth:
                    if not output_lines[-1].rstrip().endswith("}"):
                        output_lines.append("}")
                    in_type = False
                    is_enum = False
                continue

            brace_depth = max(0, brace_depth + delta)
            if in_namespace_block and brace_depth <= namespace_brace_level:
                output_lines.append("}")
                in_namespace_block = False
            continue

        # Inside a type declaration
        if brace_depth == type_entry_depth and stripped == "{":
            output_lines.append(line.rstrip())
            brace_depth += delta
            continue

        member_depth = type_entry_depth + 1
        if brace_depth == member_depth:
            if pending_sig:
                pending_sig.append(line)
                joined = " ".join(p.strip() for p in pending_sig)
                if joined.count("(") <= joined.count(")"):
                    sig_head = joined.split("{")[0].split("=>")[0].rstrip().rstrip(";")
                    output_lines.extend(pending_attrs)
                    output_lines.append(f"    {sig_head};")
                    pending_attrs = []
                    pending_sig = []
                brace_depth = max(0, brace_depth + delta)
                if brace_depth <= type_entry_depth:
                    output_lines.append("}")
                    in_type = False
                    is_enum = False
                continue

            if is_enum and "(" not in stripped and not stripped.startswith("}"):
                output_lines.append(f"    {stripped}")
                brace_depth = max(0, brace_depth + delta)
                if brace_depth <= type_entry_depth:
                    if not stripped.endswith("}"):
                        output_lines.append("}")
                    in_type = False
                    is_enum = False
                continue

            if prop_pattern.search(line):
                output_lines.extend(pending_attrs)
                pending_attrs = []
                output_lines.append(line.rstrip())
                brace_depth = max(0, brace_depth + delta)
                continue

            if "(" in stripped and not stripped.startswith(("if ", "if(", "for ", "for(", "while ", "while(", "switch ", "return ", "var ", "throw ")):
                if stripped.count("(") <= stripped.count(")"):
                    output_lines.extend(pending_attrs)
                    pending_attrs = []
                    sig_head = line.split("{")[0].split("=>")[0].rstrip().rstrip(";")
                    output_lines.append(f"    {sig_head.strip()};")
                else:
                    pending_sig = [line]
                brace_depth = max(0, brace_depth + delta)
                if brace_depth <= type_entry_depth:
                    output_lines.append("}")
                    in_type = False
                    is_enum = False
                continue

            # Const / readonly / field declaration
            if stripped.endswith(";") and "(" not in stripped and "{" not in stripped:
                output_lines.extend(pending_attrs)
                pending_attrs = []
                output_lines.append(line.rstrip())
                brace_depth = max(0, brace_depth + delta)
                continue

        pending_attrs = []
        pending_sig = []
        brace_depth = max(0, brace_depth + delta)
        if brace_depth <= type_entry_depth:
            output_lines.append("}")
            in_type = False
            is_enum = False

    if in_type:
        output_lines.append("}")
    if in_namespace_block:
        output_lines.append("}")

    result = "\n".join(output_lines).strip()
    return result if len(result) > 30 else code[:1500]


def is_test_context_file(filename: str, code: str = "") -> bool:
    """Identifies test suite files so their assertions are surfaced instead of stripped."""
    low = (filename or "").replace("\\", "/").lower()
    base = os.path.basename(low)
    if (
        "/test/" in low
        or "/tests/" in low
        or "src/test" in low
        or ".tests/" in low
        or base.endswith(("test.java", "tests.java", "testcase.java", "test.cs", "tests.cs", ".test.ts", ".test.tsx", ".test.js", ".spec.ts", ".spec.js", "_test.py"))
        or base.startswith("test_")
    ):
        return True
    if code and ("@Test" in code or "[Fact]" in code or "[Theory]" in code or "MockMvc" in code):
        return True
    return False


def extract_test_expectations_summary(code: str, filename: str = "") -> str:
    """
    Extracts compact high-signal test expectations (routes, expected HTTP status codes,
    assertions, and @Test method names) so main source files satisfy grading assertions.
    """
    if not code:
        return ""
    keep_re = re.compile(
        r"@Test|\[Fact\]|\[Theory\]|\bvoid\s+\w+|\basync\s+Task|\bdef\s+test_|"
        r"\bit\s*\(|\btest\s*\(|mockMvc|\bandExpect|\bstatus\s*\(|\bAssert\.|"
        r"\bexpect\s*\(|\bHttpStatusCode|\bStatusCode|assertEquals|assertEqual|"
        r"\b(?:get|post|put|patch|delete)\s*\(\s*[\"']/",
        re.IGNORECASE,
    )
    kept: List[str] = []
    for raw in code.splitlines():
        s = raw.strip()
        if not s or s.startswith(("import ", "using ", "//", "/*")):
            continue
        if s.startswith(("package ", "namespace ")):
            kept.append(raw.rstrip())
            continue
        if keep_re.search(s):
            kept.append(f"  {s[:220]}")
        if len(kept) >= 55:
            break
    result = "\n".join(kept).strip()
    return result if len(result) > 25 else code[:2000]


def build_shared_project_memory_context(
    target_filename: str,
    completed_files_context: Optional[Dict[str, str]],
    starter_code: str = "",
    file_lang: str = "java",
    max_chars: int = 40000,
    compact_threshold: int = 6,
) -> str:
    """
    Constructs high-signal cross-file shared context without truncation loss:
    1. Prepends a compact Global Project Symbol & Namespace Index across ALL meaningful files
       (explicitly preventing duplicate declarations across same namespace/package).
    2. Filters out trivial uncompleted stub placeholders so the budget is spent on real code.
    3. Prioritizes files directly referenced by target_filename or matching its domain prefix,
       followed by workspace test assertions, Models/Interfaces/Repositories/DTOs, and Services.
    """
    if not completed_files_context:
        return ""

    meaningful_entries: List[Tuple[str, str, str, List[str]]] = []
    for done_name, done_code in completed_files_context.items():
        if done_name == target_filename or not done_code:
            continue
        if not is_meaningful_context_file(done_code, done_name):
            continue
        done_lang = ""
        ext = done_name.split(".")[-1].lower() if "." in done_name else ""
        if ext == "java":
            done_lang = "java"
        elif ext == "cs":
            done_lang = "csharp"
        elif ext in ("ts", "tsx"):
            done_lang = "typescript"
        elif ext in ("js", "jsx"):
            done_lang = "javascript"
        elif ext == "py":
            done_lang = "python"
        else:
            done_lang = file_lang

        scope = extract_file_scope(done_code, done_lang)
        symbols = extract_declared_types_only(done_code, done_name)
        meaningful_entries.append((done_name, done_code, scope, symbols))

    if not meaningful_entries:
        return ""

    # Section 1: Compact Global Symbol Index covering ALL meaningful workspace files
    index_lines: List[str] = [
        "GLOBAL PROJECT SYMBOL & NAMESPACE INDEX (ALREADY DECLARED — IMPORT/REFERENCE ONLY, NEVER REDECLARE):"
    ]
    for done_name, _, scope, symbols in meaningful_entries:
        if not symbols and not scope:
            continue
        scope_tag = f" [{scope}]" if scope else ""
        sym_text = ", ".join(symbols) if symbols else os.path.basename(done_name)
        index_lines.append(f"- {done_name}{scope_tag}: {sym_text}")

    memory_parts: List[str] = []
    total_len = 0
    if len(index_lines) > 1:
        symbol_index_block = "\n".join(index_lines)[:4500] + "\n\n"
        memory_parts.append(symbol_index_block)
        total_len += len(symbol_index_block)

    # Relevance ranking for typed contracts within remaining character budget
    all_names = [e[0] for e in meaningful_entries] + [target_filename]
    target_stem = os.path.splitext(os.path.basename(target_filename))[0].lower()
    starter_lower = (starter_code or "").lower()

    def _context_relevance_key(entry: Tuple[str, str, str, List[str]]) -> Tuple[int, int, str]:
        d_name, d_code, _, d_syms = entry
        d_stem = os.path.splitext(os.path.basename(d_name))[0].lower()
        is_test = is_test_context_file(d_name, d_code)
        is_referenced = (
            d_stem in starter_lower
            or (is_test and target_stem and target_stem in d_code.lower())
            or any(re.search(rf"\b{re.escape(sym)}\b", starter_code or "") for sym in d_syms if len(sym) >= 2)
        )
        same_domain = bool(target_stem and d_stem and (target_stem.startswith(d_stem) or d_stem.startswith(target_stem)))
        rel_tier = 0 if (is_referenced or same_domain) else 1
        # Keep workspace test expectations high-priority (tier 2) rather than dropping at tier 7
        arch_tier = 2 if is_test else file_order_key(d_name, all_names)
        return (rel_tier, arch_tier, d_name)

    ranked_entries = sorted(meaningful_entries, key=_context_relevance_key)
    use_compact_contracts = len(meaningful_entries) > compact_threshold

    for done_name, done_code, _, _ in ranked_entries:
        ext = done_name.split(".")[-1].lower() if "." in done_name else ""
        done_lang = (
            "java" if ext == "java"
            else "csharp" if ext == "cs"
            else "typescript" if ext in ("ts", "tsx")
            else "javascript" if ext in ("js", "jsx")
            else "python" if ext == "py"
            else ext or file_lang
        )
        if is_test_context_file(done_name, done_code):
            snippet = extract_test_expectations_summary(done_code, done_name)
            block = f"TEST SUITE EXPECTATIONS ({done_name}):\n```{done_lang}\n{snippet}\n```\n\n"
        else:
            if use_compact_contracts and done_lang in ("java", "csharp", "typescript", "javascript", "python"):
                snippet = extract_typed_contracts(done_code, done_name, done_lang, strip_imports=True)
            else:
                snippet = done_code[:2200]
            block = f"FILE: {done_name}\n```{done_lang}\n{snippet}\n```\n\n"
        if total_len + len(block) > max_chars:
            continue
        memory_parts.append(block)
        total_len += len(block)

    return "".join(memory_parts).strip()


def _extract_scope_top_level_types(code: str, lang: str) -> List[str]:
    """
    Extracts top-level / namespace-level type declarations (`class`, `interface`, `record`,
    `enum`, `struct`) cleanly for both file-scoped and block-scoped C# namespaces as well as Java packages,
    excluding nested inner types.
    """
    if not code:
        return []
    is_cs = lang in ("csharp", "cs")
    type_decl_re = re.compile(
        r"\b(?:(?:public|internal|protected|private|abstract|sealed|static|partial|final|readonly)\s+)*"
        r"(?:class|interface|record|enum|struct)\s+([A-Za-z_][A-Za-z0-9_]*)\b"
    )
    found: List[str] = []
    seen: Set[str] = set()
    brace_depth = 0
    in_block = False
    in_ns_block = False
    pending_ns = False
    ns_depth = 0

    for line in code.splitlines():
        delta, in_block = _count_braces_outside_literals(line, in_block)
        stripped = line.strip()
        if not stripped or stripped.startswith(("//", "/*", "*")):
            brace_depth = max(0, brace_depth + delta)
            if in_ns_block and brace_depth < ns_depth:
                in_ns_block = False
            continue

        clean_line = _strip_comments_and_strings(line)
        if is_cs and re.match(r"^\s*namespace\s+[A-Za-z0-9_\.]+", clean_line):
            if delta > 0:
                in_ns_block = True
                brace_depth += delta
                ns_depth = brace_depth
            elif not stripped.endswith(";"):
                pending_ns = True
            continue

        if is_cs and pending_ns and stripped.startswith("{"):
            pending_ns = False
            in_ns_block = True
            brace_depth += delta
            ns_depth = brace_depth
            continue

        scope_level = ns_depth if in_ns_block else 0
        if brace_depth == scope_level:
            m = type_decl_re.search(clean_line)
            if m:
                tname = m.group(1)
                if tname not in seen:
                    seen.add(tname)
                    found.append(tname)

        brace_depth = max(0, brace_depth + delta)
        if in_ns_block and brace_depth < ns_depth:
            in_ns_block = False

    return found


def detect_same_scope_duplicate_types(
    code: str,
    target_filename: str,
    target_scope: str,
    language: str,
    sibling_files: Optional[Dict[str, str]],
) -> List[Tuple[str, str]]:
    """
    Detects whether `code` redeclares top-level types already defined in another meaningful
    sibling file sharing the exact same C# namespace or Java package (preventing CS0101 /
    duplicate class errors before returning generated code).
    """
    lang = (language or "").lower().strip()
    if lang not in ("csharp", "cs", "java") or not code or not sibling_files:
        return []

    effective_scope = extract_file_scope(code, lang) or target_scope
    if not effective_scope:
        return []

    gen_top_types = _extract_scope_top_level_types(code, lang)
    if not gen_top_types:
        return []

    target_norm = target_filename.replace("\\", "/").lower()
    target_stem = os.path.splitext(os.path.basename(target_filename))[0]

    sibling_owners: Dict[str, str] = {}
    for sib_name, sib_code in sibling_files.items():
        if not sib_code or sib_name.replace("\\", "/").lower() == target_norm:
            continue
        if not is_meaningful_context_file(sib_code, sib_name):
            continue
        sib_scope = extract_file_scope(sib_code, lang)
        if sib_scope != effective_scope:
            continue
        sib_types = _extract_scope_top_level_types(sib_code, lang)
        sib_stem = os.path.splitext(os.path.basename(sib_name))[0]
        for tname in sib_types:
            # Canonical stem owner keeps ownership (e.g. IAssignmentService.cs owns IAssignmentService)
            if tname == target_stem and sib_stem != target_stem:
                continue
            sibling_owners.setdefault(tname, sib_name)

    collisions: List[Tuple[str, str]] = []
    seen_collisions: Set[str] = set()
    for tname in gen_top_types:
        owner = sibling_owners.get(tname)
        if owner and tname not in seen_collisions:
            seen_collisions.add(tname)
            collisions.append((tname, owner))
    return collisions


_TODO_MARKER_RE = re.compile(
    r"(?://|--|#)\s*(?:TODO|FIXME|XXX|Write|Complete|Fill|Implement|Add|Replace)\b|/\*\s*(?:TODO|FIXME|Write|Complete|Fill)",
    re.IGNORECASE,
)
_EMPTY_FUNC_BODY_RE = re.compile(
    r"(?:\bfunction\b[^{;\n]*\([^)]*\)|=>)\s*\{\s*(?:(?://[^\n]*|/\*[\s\S]*?\*/)\s*)*\}",
    re.MULTILINE,
)


def classify_workspace_files(
    files: Dict[str, str],
    problem_statement: str = "",
    framework: str = "generic",
    ordered_files: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    """
    Universal classifier mapping workspace files to architectural roles and actions (`MODIFY` vs `READ_ONLY_PROTECT`).
    Sanitizes IDE path decorations cleanly, protects lint/bundler/lock tooling and pure bootstrap entrypoints,
    and ensures config files are never falsely promoted as editable targets.
    """
    ordered = list(ordered_files) if ordered_files is not None else sort_workspace_files_topologically(files)
    clean_all_files = [
        sanitize_workspace_filename(p).replace("\\", "/").lower()
        for p in files.keys()
    ]
    has_spa_bundler = any(
        p.endswith((".tsx", ".jsx", "vite.config.ts", "vite.config.js", "vite.config.mjs"))
        or "/src/main." in p
        or "/src/index." in p
        for p in clean_all_files
    )

    stmt_lower = (problem_statement or "").lower()
    explicitly_only_mentioned = bool(
        re.search(r"everything else is written for you|do not modify other|only modify|only edit", stmt_lower)
    )

    preliminary: List[Dict[str, Any]] = []
    for idx, fname in enumerate(ordered, 1):
        clean_fname = sanitize_workspace_filename(fname)
        fn_lower = clean_fname.replace("\\", "/").lower()
        fn_clean_lower = os.path.basename(fn_lower)
        fn_base = os.path.splitext(fn_clean_lower)[0]
        fcontent = files.get(fname, "") or ""

        has_todo_markers = bool(_TODO_MARKER_RE.search(fcontent))
        has_blank_stubs = bool(re.search(r"_{3,}", fcontent))
        has_empty_stubs = (
            "throw new UnsupportedOperationException" in fcontent
            or "notimplementedexception" in fcontent.lower()
            or "pass  # todo" in fcontent.lower()
            or "return null; // todo" in fcontent.lower()
            or bool(re.search(r"return\s+null\s*;", fcontent) and "optional.empty()" not in fcontent.lower())
            or bool(_EMPTY_FUNC_BODY_RE.search(fcontent))
        )

        mentioned_as_edit_target = bool(
            re.search(
                rf"(?:in|edit|complete|implement|modify|update|fix|write|create)\s+(?:the\s+|an?\s+)?(?:file\s+)?[`'\"]?(?:[\w./\\-]+/)?{re.escape(fn_clean_lower)}[`'\"]?",
                stmt_lower,
            )
        )

        is_hard_tooling = fn_clean_lower in HARD_TOOLING_CONFIG_BASENAMES or fn_clean_lower.startswith(
            ("eslint.config.", ".eslintrc", "prettier.config.", ".prettierrc", "tsconfig.", "vitest.config.", "jest.config.")
        )
        is_bundler_manifest = fn_clean_lower in BUILD_AND_BUNDLER_CONFIG_BASENAMES
        is_spa_shell_html = (
            fn_clean_lower == "index.html"
            and framework != "html-css-js"
            and has_spa_bundler
            and not has_todo_markers
            and not has_blank_stubs
            and not mentioned_as_edit_target
        )
        is_config_resource = fn_clean_lower.endswith((".properties", ".yml", ".yaml", ".csproj", ".sln"))
        is_infra_config = (
            (is_hard_tooling and not mentioned_as_edit_target)
            or ((is_bundler_manifest or is_config_resource) and not has_todo_markers and not has_blank_stubs and not mentioned_as_edit_target)
            or is_spa_shell_html
        )

        # Universal Architectural Role Detection
        role = "SERVICE"
        if fn_lower.endswith(".sql"):
            role = "SCHEMA" if any(k in fn_lower for k in ("schema", "ddl", "init", "seed")) else "SQL_QUERY"
        elif fn_lower.endswith((".html", ".htm")):
            role = "MARKUP"
        elif fn_lower.endswith((".css", ".scss")):
            role = "STYLESHEET"
        elif is_infra_config:
            role = "CONFIG"
        elif "test" in fn_lower:
            role = "TEST"
        elif any(k in fn_lower for k in ("model", "entity", "type", "schema", "dto")):
            role = "MODEL"
        elif any(
            sanitize_workspace_filename(s).lower() != fn_lower
            and os.path.splitext(os.path.basename(sanitize_workspace_filename(s).lower()))[0].startswith(fn_base)
            and any(r in s.lower() for r in ("repo", "controller", "service"))
            for s in files.keys()
        ):
            role = "MODEL"
        elif "repo" in fn_lower or "dao" in fn_lower:
            role = "REPOSITORY"
        elif any(k in fn_lower for k in ("controller", "component", "view")):
            role = "COMPONENT"
        elif any(k in fn_lower for k in ("app", "runner", "main")):
            role = "RUNNER"
        elif any(k in fn_lower for k in ("service", "helper", "manager")):
            role = "SERVICE"

        is_csharp_aspnet_bootstrap = (
            fn_clean_lower in ("program.cs", "startup.cs")
            and ("webapplication.createbuilder" in fcontent.lower() or "addcontrollers" in fcontent.lower())
        )
        is_java_bootstrap = (
            "@springbootapplication" in fcontent.lower()
            or (
                fn_lower.endswith("application.java")
                and not bool(re.search(r"@(?:Component|Service|RestController|Controller|Repository)\b", fcontent))
            )
            or (
                "public static void main" in fcontent
                and "commandlinerunner" not in fcontent.lower()
                and not bool(re.search(r"@(?:Component|Service|RestController|Controller|Repository)\b", fcontent))
            )
        )
        is_js_main_bootstrap = (
            fn_clean_lower.startswith(("main.", "index."))
            and fn_clean_lower.endswith((".tsx", ".jsx", ".ts", ".js"))
            and not (fn_clean_lower.startswith("index.") and framework == "html-css-js")
            and (
                fn_clean_lower.startswith("main.")
                or "/src/main." in fn_lower
                or "/src/index." in fn_lower
                or "createroot" in fcontent.lower()
                or "reactdom" in fcontent.lower()
                or "createapp" in fcontent.lower()
            )
        )
        is_main_bootstrap = is_java_bootstrap or is_js_main_bootstrap
        has_custom_runner_logic = bool(
            re.search(r"@Bean\b|implements\s+CommandLineRunner|CommandLineRunner\s+\w+\s*\(", fcontent)
        )

        has_pojo_fields = bool(re.search(r"private\s+[A-Za-z0-9_<>\[\]]+\s+[a-zA-Z0-9_]+;", fcontent))
        has_pojo_methods = bool(re.search(r"public\s+[A-Za-z0-9_<>\[\]]+\s+get[A-Z]\w*\(", fcontent))
        is_complete_pojo = (
            role == "MODEL"
            and has_pojo_fields
            and has_pojo_methods
            and not has_todo_markers
            and not has_blank_stubs
            and not has_empty_stubs
        )
        is_pure_bootstrap = (
            is_main_bootstrap
            and not has_todo_markers
            and not has_blank_stubs
            and not has_empty_stubs
            and not has_custom_runner_logic
            and not mentioned_as_edit_target
        )

        non_comment_lines = sum(
            1
            for ln in fcontent.splitlines()
            if ln.strip() and not ln.strip().startswith(("//", "#", "/*", "*"))
        )
        has_css_rule = role == "STYLESHEET" and (
            ("{" in fcontent and "}" in fcontent and ":" in fcontent)
            or bool(re.search(r"^\s*@(?:import|tailwind|use|forward|layer)\b", fcontent, re.MULTILINE))
        )
        is_data_module = fn_base in ("data", "mock", "mocks", "seed", "seeds", "fixtures", "constants")
        is_static_reference_module = (
            (
                (role == "STYLESHEET" and has_css_rule and (framework != "html-css-js" or non_comment_lines >= 6))
                or (is_data_module and non_comment_lines >= 2)
            )
            and not has_todo_markers
            and not has_blank_stubs
            and not has_empty_stubs
            and not mentioned_as_edit_target
        )

        preliminary.append({
            "idx": idx,
            "fname": fname,
            "role": role,
            "has_todo_markers": has_todo_markers and not is_infra_config,
            "has_blank_stubs": has_blank_stubs,
            "has_empty_stubs": has_empty_stubs,
            "has_explicit_work": (
                (has_todo_markers and not is_infra_config)
                or has_blank_stubs
                or has_empty_stubs
                or mentioned_as_edit_target
            ),
            "is_infra_config": is_infra_config,
            "is_pure_bootstrap": is_pure_bootstrap,
            "is_complete_pojo": is_complete_pojo,
            "is_static_reference_module": is_static_reference_module,
            "is_csharp_aspnet_bootstrap": is_csharp_aspnet_bootstrap,
            "non_comment_lines": non_comment_lines,
        })

    any_explicit_work = any(
        item["has_explicit_work"] and not item["is_infra_config"] and not item["is_pure_bootstrap"]
        for item in preliminary
    )
    has_csharp_di_targets = any(
        item["has_explicit_work"]
        and sanitize_workspace_filename(item["fname"]).lower().endswith(".cs")
        and not item["is_csharp_aspnet_bootstrap"]
        for item in preliminary
    )
    has_actionable_primary_target = any(
        not item["is_infra_config"]
        and not item["is_pure_bootstrap"]
        and not item["is_complete_pojo"]
        and not item["is_static_reference_module"]
        for item in preliminary
    )

    plan_steps: List[Dict[str, Any]] = []
    for item in preliminary:
        fname = item["fname"]
        role = item["role"]

        if item["is_infra_config"]:
            action = "READ_ONLY_PROTECT"
            reason = "Build, linter, and packaging configuration contract."
        elif item["is_pure_bootstrap"]:
            action = "READ_ONLY_PROTECT"
            reason = "Standard framework bootstrap entrypoint without custom runner logic."
        elif item["is_complete_pojo"]:
            action = "READ_ONLY_PROTECT"
            reason = "Complete entity / model POJO contract. No modifications required."
        elif item["is_csharp_aspnet_bootstrap"] and has_csharp_di_targets:
            action = "MODIFY"
            reason = f"Register newly implemented services in ASP.NET Core DI container inside {fname}."
        elif item["is_static_reference_module"] and has_actionable_primary_target:
            action = "READ_ONLY_PROTECT"
            reason = "Pre-implemented stylesheet or data reference module preserved as read-only context."
        elif (
            any_explicit_work
            and not item["has_explicit_work"]
            and (explicitly_only_mentioned or item["non_comment_lines"] >= 6)
        ):
            action = "READ_ONLY_PROTECT"
            reason = "Pre-implemented workspace module without TODOs or stubs — preserve as read-only reference contract."
        else:
            action = "MODIFY"
            if item["has_blank_stubs"]:
                reason = f"Complete fill-in-the-blank stubs ('_______') and logic in {fname}."
            elif item["has_todo_markers"] or item["has_empty_stubs"]:
                reason = f"Fulfill specific TODOs and incomplete methods in {fname}."
            else:
                reason = f"Implement required {role.lower()} specifications for {fname}."

        plan_steps.append({
            "step": item["idx"],
            "filename": fname,
            "action": action,
            "role": role,
            "reason": reason,
            "is_infra_config": item["is_infra_config"],
            "is_pure_bootstrap": item["is_pure_bootstrap"],
        })

    # Safety fallback: ONLY promote non-config, non-bootstrap files (never promote eslint.config.js / vite.config.js!)
    if not any(s["action"] == "MODIFY" for s in plan_steps) and plan_steps:
        non_config_candidates = [
            s for s in plan_steps if not s["is_infra_config"] and not s["is_pure_bootstrap"]
        ]
        if non_config_candidates:
            candidate = next(
                (s for s in non_config_candidates if s["role"] in ("RUNNER", "SERVICE", "COMPONENT", "CONTROLLER", "UI", "UTILITY")),
                non_config_candidates[-1],
            )
            candidate["action"] = "MODIFY"
            candidate["reason"] = "Primary implementation target designated for task requirements."

    return plan_steps
