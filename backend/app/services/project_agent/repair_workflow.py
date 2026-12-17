"""
FastAC — Phase 7 Run, Analyze, Diagnose & Targeted Repair Workflow
Parses compiler / test failure output, diagnoses root cause, and generates targeted minimal fixes.
"""

import re
from typing import Dict, List, Optional
from app.core.logging import get_logger
from app.services.project_agent.patch_engine import PatchEngine

logger = get_logger("fastac.project.repair")


MAX_REPAIR_ATTEMPTS = 3


class RepairWorkflow:
    """Orchestrates diagnostic error analysis and targeted repair patch generation."""

    # Java / Maven compiler error pattern: [ERROR] /path/to/File.java:[line,col] error: message
    COMPILER_ERROR_RE = re.compile(
        r"(?:\[ERROR\]\s+)?([a-zA-Z0-9_\-\.\/\\\:]+\.java):\[?(\d+)[,\:]?(\d*)\]?:?\s*(error:\s*.+)",
        re.MULTILINE,
    )

    @classmethod
    def parse_error_output(cls, output_text: str) -> List[Dict]:
        """Parses error output into structured diagnostic records."""
        diagnostics = []
        lines = output_text.splitlines()
        for i, line in enumerate(lines):
            match = cls.COMPILER_ERROR_RE.search(line)
            if match:
                file_path = match.group(1).replace("\\", "/")
                # Extract relative path if absolute
                if "/src/" in file_path:
                    file_path = "src/" + file_path.split("/src/", 1)[1]

                line_num = int(match.group(2))
                error_msg = match.group(4).strip()

                # Capture subsequent continuation lines (e.g. symbol: class Optional)
                j = i + 1
                while j < len(lines) and (lines[j].startswith(" ") or lines[j].startswith("\t")):
                    continuation = lines[j].strip()
                    if continuation:
                        error_msg += " " + continuation
                    j += 1

                diagnostics.append({
                    "file_path": file_path,
                    "line_number": line_num,
                    "error_message": error_msg,
                    "category": cls._categorize_error(error_msg),
                })

        # Fallback if generic error without line format
        if not diagnostics and ("error" in output_text.lower() or "exception" in output_text.lower()):
            diagnostics.append({
                "file_path": "unknown",
                "line_number": 0,
                "error_message": output_text.splitlines()[0][:200],
                "category": "COMPILATION_ERROR",
            })

        return diagnostics

    @classmethod
    def generate_targeted_fix(
        cls,
        diagnostic: Dict,
        file_content: str,
        attempt_number: int = 1,
    ) -> Dict:
        """
        Synthesizes a minimal targeted patch to resolve a specific diagnostic error.
        """
        if attempt_number > MAX_REPAIR_ATTEMPTS:
            return {
                "status": "STOPPED_MAX_ATTEMPTS",
                "message": f"Reached maximum repair attempts ({MAX_REPAIR_ATTEMPTS}). User intervention required.",
                "patch": None,
            }

        error_msg = diagnostic.get("error_message", "").lower()
        file_path = diagnostic.get("file_path", "")
        modified_content = file_content
        fix_explanation = f"Targeted repair for: {diagnostic.get('error_message')}"

        # Common Fix 1: Missing Optional import in Java
        if "cannot find symbol" in error_msg and "class optional" in error_msg:
            if "import java.util.Optional;" not in modified_content:
                # Add import right after package or at top
                if "package " in modified_content:
                    idx = modified_content.find(";\n")
                    if idx != -1:
                        modified_content = modified_content[:idx + 2] + "\nimport java.util.Optional;\n" + modified_content[idx + 2:]
                else:
                    modified_content = "import java.util.Optional;\n" + modified_content
                fix_explanation = "Added missing 'import java.util.Optional;' statement."

        # Common Fix 2: Semicolon missing
        elif "';' expected" in error_msg:
            line_num = diagnostic.get("line_number", 1)
            lines = modified_content.splitlines()
            if 0 < line_num <= len(lines):
                target_l = lines[line_num - 1]
                if not target_l.rstrip().endswith(";"):
                    lines[line_num - 1] = target_l.rstrip() + ";"
                    modified_content = "\n".join(lines)
                    fix_explanation = f"Added missing semicolon at line {line_num}."

        diff = PatchEngine.generate_unified_diff(file_content, modified_content, file_path)

        return {
            "status": "PROPOSED",
            "attempt": attempt_number,
            "file_path": file_path,
            "explanation": fix_explanation,
            "diff_content": diff,
            "new_content": modified_content,
        }

    @classmethod
    async def generate_targeted_fix_async(
        cls,
        diagnostic: Dict,
        file_content: str,
        attempt_number: int = 1,
        provider=None,
        db=None,
        user_id: Optional[str] = None,
        request=None,
        response=None,
    ) -> Dict:
        """
        Synthesizes a targeted repair patch, using deterministic heuristics first and
        escalating to AIGateway when an unrecognized compiler or runtime error requires synthesis.
        """
        heuristic = cls.generate_targeted_fix(diagnostic, file_content, attempt_number)
        if heuristic.get("status") != "PROPOSED" or heuristic.get("new_content") != file_content:
            return heuristic

        from app.ai.provider_manager import ProviderManager
        from app.services.ai_gateway.gateway import AIGateway

        if provider is None:
            try:
                provider = ProviderManager.get_provider()
            except Exception:
                return heuristic

        if getattr(provider, "provider_name", "") == "mock":
            return heuristic

        file_path = diagnostic.get("file_path", "")
        err_msg = diagnostic.get("error_message", "")
        line_num = diagnostic.get("line_number", 0)
        prompt = (
            f"Fix the following compiler/runtime diagnostic error in '{file_path}' (near line {line_num}).\n\n"
            f"DIAGNOSTIC:\n{err_msg}\n\n"
            f"CURRENT FILE CONTENT:\n```\n{file_content}\n```\n\n"
            f"Return ONLY the complete corrected file inside triple backticks, changing only what is required to fix the error."
        )
        try:
            from app.ai.openrouter_provider import is_free_openrouter_model
            raw = await AIGateway.execute_text(
                prompt=prompt,
                system_prompt="You are a build diagnostic repair agent. Return only the repaired complete file content inside markdown code fences.",
                primary_provider=provider,
                is_free_tier=is_free_openrouter_model(getattr(provider, "model_name", None)),
                user_id=user_id,
                request=request,
                response=response,
                db=db,
                feature_name="project_intelligence",
                event_name="code_debugged",
            )
            match = re.search(r"```(?:[a-zA-Z0-9_+-]*)\n(.*?)```", raw, re.DOTALL)
            candidate = match.group(1).strip() if match else raw.strip()
            if candidate and len(candidate) >= 15 and "Mock Explanation" not in candidate:
                diff = PatchEngine.generate_unified_diff(file_content, candidate, file_path)
                return {
                    "status": "PROPOSED",
                    "attempt": attempt_number,
                    "file_path": file_path,
                    "explanation": f"AI-synthesized targeted repair for: {err_msg}",
                    "diff_content": diff,
                    "new_content": candidate,
                }
        except Exception as err:
            logger.warning("RepairWorkflow AI escalation failed for '%s': %s", file_path, err)

        return heuristic

    @staticmethod
    def _categorize_error(msg: str) -> str:
        msg_l = msg.lower()
        if "cannot find symbol" in msg_l or "cannot be resolved" in msg_l:
            return "MISSING_SYMBOL"
        if "incompatible types" in msg_l or "type mismatch" in msg_l:
            return "TYPE_MISMATCH"
        if "expected" in msg_l or "syntax error" in msg_l:
            return "SYNTAX_ERROR"
        return "COMPILATION_ERROR"

