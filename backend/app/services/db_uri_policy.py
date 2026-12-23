"""DB URI preservation, placeholder detection, and setup-warning helpers."""

import json
import re
from typing import Any, Dict, List, Optional, Tuple

MONGODB_ATLAS_URL = "https://www.mongodb.com/cloud/atlas"

_CREDENTIALED_URI_RE = re.compile(
    r"(?i)(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql):\/\/[^:\/\s'\"`]+:[^@\/\s'\"`]+@[^\s'\"`),;]+"
)
_LOCAL_URI_RE = re.compile(r"(?i)(?:mongodb|postgres(?:ql)?|mysql):\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?")
_PLACEHOLDER_URI_RE = re.compile(
    r"(?i)(?:\breal[_-]?db[_-]?uri\b|\byour[_-](?:mongo(?:db)?|db|database)[_-]?(?:uri|url|connection[_-]?string)\b"
    r"|<(?:your[_\s-]*)?(?:mongo(?:db)?|db|database)[^>\n]{0,40}(?:uri|url|string)>"
    r"|mongodb(?:\+srv)?:\/\/<[^>]+>|mongodb(?:\+srv)?:\/\/username:password@)"
)
_LIVE_DB_CUE_RE = re.compile(
    r"(?i)(?:mongodb\s+atlas|real\s+mongo(?:db)?\s+(?:uri|url|database)|your\s+own\s+mongo(?:db)?\s+(?:uri|url|connection)|"
    r"replace\s+(?:the\s+)?(?:placeholder|connection\s+string|mongo(?:db)?\s+uri))"
)
_CONN_ERROR_RE = re.compile(
    r"(?i)(?:MongoServerSelectionError|MongoNetworkError|MongoParseError|ECONNREFUSED[^\n]{0,40}27017|"
    r"Invalid\s+scheme,\s+expected\s+connection\s+string|URI\s+malformed|"
    r"MongoServerError[^\n]{0,80}(?:bad\s+auth|authentication\s+failed))"
)
_ENV_KEY_RE = re.compile(
    r"\b(MONGO(?:DB)?_(?:URI|URL|CONNECTION_STRING)|DATABASE_URL|DB_(?:URI|URL)|"
    r"SPRING_DATA_MONGODB_URI|spring\.data\.mongodb\.(?:uri|database))\b"
)
_DYNAMIC_ENV_RE = re.compile(
    r"""(?:process\.env\.([A-Z][A-Z0-9_]*(?:MONGO|DB|DATABASE|POSTGRES|PG|MYSQL|SQL|REDIS)[A-Z0-9_]*)|"""
    r"""os\.(?:getenv|environ\.get)\(\s*["']([A-Z][A-Z0-9_]*(?:MONGO|DB|DATABASE|POSTGRES|PG|MYSQL|SQL|REDIS)[A-Z0-9_]*)["'])"""
)
_LOCAL_DB_NAME_RE = re.compile(
    r"(?i)mongodb:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/([A-Za-z0-9_-]{1,64})"
)
_SPRING_DB_NAME_RE = re.compile(r"(?i)spring\.data\.mongodb\.database\s*[:=]\s*([A-Za-z0-9_-]{1,64})")
_ASSIGNED_DB_NAME_RE = re.compile(
    r"""\b(?:DB_NAME|DATABASE_NAME|MONGO_DB_NAME|dbName|database_name)\b\s*[:=]\s*["'`]([A-Za-z0-9_-]{1,64})["'`]"""
)
_CALL_DB_NAME_RE = re.compile(
    r"""\b(?:client\.db|getSiblingDB)\s*\(\s*["'`]([A-Za-z0-9_-]{1,64})["'`]\s*\)"""
)
_CONNECT_VAR_RE = re.compile(
    r"(?:mongoose\.connect|new\s+MongoClient|MongoClient)\s*\(\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*[,)]"
)
_URI_TOKEN_PREFIX = "__FASTAC_KEEP_URI_"
_TOKEN_RE = re.compile(r"__FASTAC_KEEP_URI_\d+__")
_DEAD_FALLBACK_RE = re.compile(
    r"""(["'`]mongodb(?:\+srv)?:\/\/[^"'`]+["'`])\s*\|\|\s*(process\.env\.[A-Za-z0-9_]+)"""
)


def swap_credentialed_uris(text: str, token_map: Optional[Dict[str, str]] = None) -> Tuple[str, Dict[str, str]]:
    tokens = dict(token_map or {})
    if not text:
        return text, tokens
    reverse = {v: k for k, v in tokens.items()}

    def _replace(match: re.Match) -> str:
        raw = match.group(0)
        if "REDACTED" in raw:
            return raw
        if raw in reverse:
            return reverse[raw]
        key = f"{_URI_TOKEN_PREFIX}{len(tokens) + 1}__"
        tokens[key] = raw
        reverse[raw] = key
        return key

    return _CREDENTIALED_URI_RE.sub(_replace, text), tokens


def restore_uri_tokens(text: str, token_map: Dict[str, str]) -> str:
    if not text or not token_map:
        return text
    out = text
    for token, raw in token_map.items():
        if token in out:
            out = out.replace(token, raw)
    return out


def fix_reversed_mongo_fallback(code: str) -> str:
    if not code or "process.env." not in code:
        return code
    return _DEAD_FALLBACK_RE.sub(r"\2 || \1", code)


def _find_undeclared_connect_vars(code_corpus: str) -> List[str]:
    missing: List[str] = []
    if not code_corpus:
        return missing
    for var in dict.fromkeys(m.group(1) for m in _CONNECT_VAR_RE.finditer(code_corpus)):
        if var in ("process", "os", "env", "config", "settings"):
            continue
        declared = bool(
            re.search(
                rf"\b(?:const|let|var)\s+{re.escape(var)}\b"
                rf"|^\s*{re.escape(var)}\s*="
                rf"|\bfunction\s+[A-Za-z0-9_$]*\s*\([^)]*\b{re.escape(var)}\b",
                code_corpus,
                re.MULTILINE,
            )
        )
        if not declared:
            missing.append(var)
    return missing


def extract_json_doc_schemas(text: str, max_collections: int = 6) -> List[str]:
    if not text or "{" not in text:
        return []
    blocks = re.findall(r"```(?:json|js|javascript|mongodb)?\s*\n([\s\S]*?)```", text, re.IGNORECASE)
    schemas: List[str] = []
    seen = set()

    def _paths(obj: Any, prefix: str = "") -> List[str]:
        found: List[str] = []
        if isinstance(obj, dict):
            for k, v in list(obj.items())[:25]:
                key = f"{prefix}.{k}" if prefix else str(k)
                found.append(key)
                if isinstance(v, dict):
                    found.extend(_paths(v, key))
                elif isinstance(v, list) and v and isinstance(v[0], dict):
                    found.extend(_paths(v[0], f"{key}[]"))
        return found

    for blk in blocks:
        raw = blk.strip()
        if not raw or (not raw.startswith("{") and not raw.startswith("[")):
            continue
        try:
            parsed = json.loads(raw)
        except Exception:
            continue
        sample = parsed[0] if isinstance(parsed, list) and parsed and isinstance(parsed[0], dict) else parsed
        if not isinstance(sample, dict):
            continue
        paths = list(dict.fromkeys(_paths(sample)))[:24]
        if not paths:
            continue
        sig = ", ".join(paths)
        if sig in seen:
            continue
        seen.add(sig)
        schemas.append(sig)
        if len(schemas) >= max_collections:
            break
    return schemas


def classify_db_uri_context(
    files: Optional[Dict[str, str]] = None,
    statement: str = "",
    test_cases_context: str = "",
    starter_code: str = "",
) -> Dict[str, Any]:
    code_parts = [starter_code or ""]
    if files:
        code_parts.extend(v or "" for v in files.values())
    code_corpus = "\n".join(code_parts)
    corpus = "\n".join([statement or "", test_cases_context or "", code_corpus])

    env_vars = list(dict.fromkeys(
        [m.group(1) for m in _ENV_KEY_RE.finditer(corpus)]
        + [m.group(1) or m.group(2) for m in _DYNAMIC_ENV_RE.finditer(corpus)]
    ))[:8]
    db_names = list(dict.fromkeys(
        [m.group(1) for m in _LOCAL_DB_NAME_RE.finditer(corpus)]
        + [m.group(1) for m in _SPRING_DB_NAME_RE.finditer(corpus)]
        + [m.group(1) for m in _ASSIGNED_DB_NAME_RE.finditer(corpus)]
        + [m.group(1) for m in _CALL_DB_NAME_RE.finditer(corpus)]
    ))[:6]

    has_mongo = bool(re.search(r"(?i)\b(?:mongodb|mongoose|mongosh|pymongo|spring\.data\.mongodb)\b", corpus))
    has_placeholder = bool(_PLACEHOLDER_URI_RE.search(corpus))
    has_live_cue = bool(_LIVE_DB_CUE_RE.search(corpus))
    has_conn_error = bool(_CONN_ERROR_RE.search(corpus))
    has_local_uri = bool(_LOCAL_URI_RE.search(code_corpus))
    has_credentialed = bool(_CREDENTIALED_URI_RE.search(code_corpus) or _TOKEN_RE.search(code_corpus))
    has_env_fallback = "process.env." in code_corpus
    undeclared_vars = _find_undeclared_connect_vars(code_corpus) if has_mongo else []
    has_redacted = "[REDACTED_DATABASE_URI_PASSWORD]" in corpus

    needs_real_uri = has_mongo and (
        has_conn_error
        or has_placeholder
        or (bool(undeclared_vars) and not has_local_uri and not has_credentialed)
        or (has_live_cue and not has_local_uri and not has_credentialed)
    )

    warnings: List[str] = []
    if needs_real_uri:
        hint_target = env_vars[0] if env_vars else (undeclared_vars[0] if undeclared_vars else "")
        env_hint = f" ({hint_target})" if hint_target else ""
        warnings.append(
            f"If test cases fail to connect, replace the placeholder URI{env_hint} with your own real MongoDB URI "
            f"(get a free cluster at {MONGODB_ATLAS_URL}). Keep your URI private."
        )

    directives: List[str] = []
    if env_vars:
        directives.append(f"Use exact DB config/env key(s): {', '.join(env_vars)}.")
    if db_names:
        directives.append(f"Use exact database name(s): {', '.join(db_names)}.")
    if _TOKEN_RE.search(corpus):
        directives.append("Preserve every `__FASTAC_KEEP_URI_*__` token verbatim — do not alter or replace it.")
    if undeclared_vars:
        directives.append(
            f"Explicitly declare {', '.join(f'`{v}`' for v in undeclared_vars)} before connecting "
            "(read from env or use a clear placeholder string) so the code does not throw a ReferenceError/NameError."
        )
    if has_mongo and has_env_fallback:
        directives.append(
            "For JS/TS fallback URIs, always order as `process.env.<VAR> || \"<local_uri>\"` "
            "(never put the literal string before `process.env`)."
        )
    if needs_real_uri:
        directives.append("Never invent a fake MongoDB Atlas URL or password. Preserve placeholder/env variable usage cleanly.")

    return {
        "has_mongo": has_mongo,
        "needs_real_uri": needs_real_uri,
        "has_redacted_uri": has_redacted,
        "env_vars": env_vars,
        "db_names": db_names,
        "undeclared_uri_vars": undeclared_vars,
        "warnings": warnings,
        "directives": directives,
    }


def extract_stack_facts(files: Optional[Dict[str, str]]) -> List[str]:
    if not files:
        return []
    facts: List[str] = []
    for path, content in files.items():
        if not content:
            continue
        low = path.lower()
        if low.endswith("pom.xml"):
            from app.services.project_indexer.parsers.config_parser import ConfigParser
            info = ConfigParser.parse_pom_xml(content)
            ver = info.get("spring_boot_version")
            deps = {d.get("artifact_id", "").lower() for d in info.get("dependencies", [])}
            if ver:
                ns = "jakarta.*" if ver.startswith("3") or ver.startswith("4") else "javax.*"
                facts.append(f"Maven Spring Boot {ver} (use {ns} imports).")
            if "spring-boot-starter-data-mongodb" in deps:
                facts.append("Database driver: Spring Data MongoDB (`@Document`, `MongoRepository`).")
            if "spring-boot-starter-data-jpa" in deps:
                facts.append("Database driver: Spring Data JPA (`@Entity`, `JpaRepository`).")
        elif low.endswith("build.gradle") or low.endswith("build.gradle.kts"):
            if "spring-boot-starter-data-mongodb" in content:
                facts.append("Database driver: Spring Data MongoDB (`@Document`, `MongoRepository`).")
            if "spring-boot-starter-data-jpa" in content:
                facts.append("Database driver: Spring Data JPA (`@Entity`, `JpaRepository`).")
            if re.search(r"spring-boot[\"']?\s*[,:]?\s*[\"']?[34]\.", content):
                facts.append("Spring Boot 3/4 (use `jakarta.*` imports).")
        elif low.endswith("package.json"):
            try:
                pkg = json.loads(content)
            except Exception:
                continue
            deps = {**(pkg.get("dependencies") or {}), **(pkg.get("devDependencies") or {})}
            if "mongoose" in deps:
                facts.append("Node MongoDB library: `mongoose`.")
            elif "mongodb" in deps:
                facts.append("Node MongoDB library: native `mongodb` driver.")
            if "express" in deps:
                facts.append("Node web framework: `express`.")
    return list(dict.fromkeys(facts))
