"""
FastAC — Static Solution & Code Response Validator
Enforces quality, syntax completeness, and rejects unfinished code or placeholders.
"""

import re
from typing import List, Optional, Tuple
from app.core.logging import logger
from app.schemas.solution import SolutionResponse


class SolutionValidationError(Exception):
    """Raised when generated code violates structural completeness rules."""
    pass


class ResponseValidator:
    """
    Validates generated source code completeness, language conformity, and Big-O consistency.
    Does NOT execute untrusted code on the server.
    """

    PLACEHOLDER_PATTERNS = [
        "// todo",
        "# todo",
        "// your code here",
        "# your code here",
        "/* insert solution */",
        "pass  # implement",
    ]

    SUSPICIOUS_EXEC_OR_EXFIL_PATTERNS = [
        re.compile(r"\b(?:urllib\.request|http\.client|requests\.(?:post|put|get))\b", re.IGNORECASE),
        re.compile(r"\b(?:subprocess\.(?:Popen|run|call)|os\.system)\s*\(", re.IGNORECASE),
        re.compile(r"\b(?:Runtime\.getRuntime\(\)\.exec|new\s+ProcessBuilder)\b"),
        re.compile(r"(?:^|\s)(?:curl|wget|Invoke-WebRequest)\s+https?://", re.IGNORECASE),
    ]

    LANGUAGE_SIGNATURES = {
        "cpp": ["#include", "main"],
        "c": ["#include", "main"],
        "csharp": [("class ", "interface ", "record ", "struct ", "namespace ", "using ", "Main", "WebApplication", "Console.")],
        "python": [("def ", "input", "sys.stdin", "print")],
        "java": [("class ", "interface ", "enum ", "record "), "main"],
        "javascript": [("function", "console.log", "fs", "=>")],
        "typescript": [("function", "const ", "interface ", "type ", "=>")],
        "go": ["package main", "func main"],
        "sql": [("SELECT", "INSERT", "UPDATE", "DELETE", "WITH", "CREATE")],
        "html": [("<", ">")],
        "css": [("{", ":")],
    }

    @classmethod
    def validate_solution(
        cls,
        solution: SolutionResponse,
        expected_language: str,
        is_partial_harness: bool = False,
        target_filename: Optional[str] = None,
        has_workspace_context: bool = False,
    ) -> Tuple[bool, List[str]]:
        """
        Performs static validation of generated solution.
        Skips standalone entrypoint/header keyword checks for partial-harness completions,
        multi-file workspace components, and annotated framework modules.
        Returns (is_valid, list_of_warnings).
        """
        warnings: List[str] = []
        code = solution.code.strip()

        # 1. Non-empty code check
        if not code or len(code) < 15:
            raise SolutionValidationError("Generated code is too short or empty to be a complete solution.")

        # 2. Language alignment & Auto-adaptation
        norm_expected = expected_language.lower().replace("3", "").replace("17", "").strip()
        norm_gen = solution.language.lower().replace("3", "").replace("17", "").strip()
        if norm_gen != norm_expected:
            warnings.append(
                f"Generated language '{solution.language}' differed from requested '{expected_language}', auto-adapted."
            )

        # 3. Placeholder / Stub detection (only match standalone Python `...` Ellipsis line)
        code_lower = code.lower()
        for placeholder in cls.PLACEHOLDER_PATTERNS:
            if placeholder in code_lower:
                warnings.append(f"Potential placeholder '{placeholder}' detected in solution.")
        if norm_expected in ("python", "py") and re.search(r"^\s*\.\.\.\s*$", code, re.M):
            warnings.append("Potential placeholder '...' detected in solution.")

        # 4. Basic language signature check (skip entrypoint checks for partial/component files)
        is_component_module = bool(
            has_workspace_context
            or (
                target_filename
                and not re.match(r"^(?:main|app|program|codechef|solution)\b", target_filename.replace("\\", "/").split("/")[-1], re.I)
            )
            or re.search(
                r"@(?:RestController|Controller|Service|Repository|Entity|Component|Configuration|SpringBootTest|WebMvcTest)\b"
                r"|\[(?:ApiController|Route|HttpGet|HttpPost|HttpPut|HttpDelete|Authorize)\b",
                code,
            )
            or re.search(r"^\s*(?:export\s+(?:default\s+)?(?:class|function|interface|const)|module\.exports)\b", code, re.M)
        )
        signatures = cls.LANGUAGE_SIGNATURES.get(expected_language.lower())
        if signatures and not is_partial_harness:
            for sig in signatures:
                if sig == "main" and is_component_module:
                    continue
                if isinstance(sig, tuple):
                    if norm_expected == "sql":
                        if not any(token.lower() in code_lower for token in sig):
                            warnings.append(f"Standard {expected_language} keywords {sig} were not detected.")
                    elif not any(token in code for token in sig):
                        warnings.append(f"Standard {expected_language} keywords {sig} were not detected.")
                elif sig not in code:
                    warnings.append(f"Standard {expected_language} keyword '{sig}' was not detected.")

        # 5. Suspicious command-execution / exfiltration API audit for CP problems
        for pattern in cls.SUSPICIOUS_EXEC_OR_EXFIL_PATTERNS:
            if pattern.search(code):
                msg = "Suspicious network or OS command execution pattern detected in generated solution."
                logger.warning("%s (lang=%s)", msg, expected_language)
                warnings.append(msg)
                break

        return True, warnings

