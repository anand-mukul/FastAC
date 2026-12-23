"""
FastAC — Phase 7 Coordinated Multi-File Code Generator
Generates targeted, synchronized code patches across multiple project files preserving conventions.
"""

import re
from typing import Dict, List, Optional
from app.ai.parsers.response_parser import extract_code_block
from app.core.logging import get_logger
from app.services.project_agent.patch_engine import PatchEngine

logger = get_logger("fastac.project.codegen")


class CodeGenerator:
    """Generates coordinated multi-file patch structures."""

    @staticmethod
    def _extract_code_block(raw_text: str) -> str:
        """Extracts code from markdown fences if returned by LLM."""
        return extract_code_block(raw_text)

    @classmethod
    def generate_patches_for_task(
        cls,
        task_description: str,
        plan: Dict,
        files_by_path: Dict[str, Dict],
    ) -> List[Dict]:
        """
        Deterministic structural patch scaffold (synchronous fallback).
        Returns patch dictionaries matching PatchEngine expectations.
        """
        patches: List[Dict] = []
        affected_files = plan.get("affected_files", [])

        for file_path in affected_files:
            file_record = files_by_path.get(file_path)
            if not file_record:
                continue

            orig_content = file_record.get("content", "")
            orig_hash = file_record.get("content_hash", "")
            modified_content = orig_content
            explanation = f"Prepared structural context for {file_path}: {task_description}"
            diff_text = PatchEngine.generate_unified_diff(orig_content, modified_content, file_path)

            patches.append({
                "file_path": file_path,
                "operation": "modify",
                "original_hash": orig_hash,
                "new_content": modified_content,
                "diff_content": diff_text,
                "explanation": explanation,
                "status": "pending",
            })

        return patches

    @classmethod
    async def generate_patches_for_task_async(
        cls,
        task_description: str,
        plan: Dict,
        files_by_path: Dict[str, Dict],
        provider=None,
        db=None,
        user_id: Optional[str] = None,
        request=None,
        response=None,
    ) -> List[Dict]:
        """
        AI-backed coordinated multi-file patch synthesizer routing through AIGateway.
        Synthesizes real updated source code per affected file and generates unified diffs.
        Falls back cleanly to scaffold metadata if no healthy provider is available in offline/mock tests.
        """
        from app.ai.provider_manager import ProviderManager
        from app.services.ai_gateway.gateway import AIGateway

        affected_files = plan.get("affected_files", [])
        if not affected_files:
            return []

        if provider is None:
            try:
                provider = ProviderManager.get_provider()
            except Exception as err:
                logger.warning("CodeGenerator fallback: no provider configured (%s)", err)
                return cls.generate_patches_for_task(task_description, plan, files_by_path)

        is_mock = getattr(provider, "provider_name", "") == "mock"
        from app.services.constraint_analyzer import ConstraintAnalyzer
        from app.services.db_uri_policy import (
            classify_db_uri_context,
            extract_stack_facts,
            fix_reversed_mongo_fallback,
            restore_uri_tokens,
            swap_credentialed_uris,
        )

        from app.services.project_indexer.secret_scanner import SecretScanner
        raw_map = {p: (rec.get("content", "") or "") for p, rec in files_by_path.items()}
        uri_tokens: Dict[str, str] = {}
        for p in list(raw_map.keys()):
            swapped, uri_tokens = swap_credentialed_uris(raw_map[p], uri_tokens)
            raw_map[p], _ = SecretScanner.scan_and_redact(swapped)
        req_contract = ConstraintAnalyzer.extract_requirement_contract(statement=task_description)
        stack_facts = extract_stack_facts(raw_map)
        db_ctx = classify_db_uri_context(files=raw_map, statement=task_description)
        sig_lines: List[str] = []
        for p, text in raw_map.items():
            sigs = re.findall(
                r"^\s*(?:public\s+|export\s+|async\s+|def\s+|@(?:Get|Post|Put|Delete|Patch|Request)Mapping\b)[^\n{]{3,110}",
                text,
                re.MULTILINE,
            )
            if sigs:
                sig_lines.append(f"{p}: " + " | ".join(s.strip() for s in sigs[:8]))
        sig_summary = "\n".join(sig_lines)[:3500]
        extra_rules = "\n".join(
            part for part in (
                req_contract["prompt_block"],
                "STACK FACTS:\n" + "\n".join(f"- {f}" for f in stack_facts) if stack_facts else "",
                "DB / URI RULES:\n" + "\n".join(f"- {d}" for d in db_ctx["directives"]) if db_ctx["directives"] else "",
            ) if part
        )

        patches: List[Dict] = []
        resolved_context = ""

        for file_path in affected_files:
            file_record = files_by_path.get(file_path)
            if not file_record:
                continue

            orig_content = file_record.get("content", "")
            safe_orig = raw_map.get(file_path, orig_content)
            orig_hash = file_record.get("content_hash", "")
            modified_content = orig_content
            explanation = f"Updated {file_path} for task: {task_description}"

            if not is_mock and orig_content:
                prompt = (
                    f"Implement the following task on project file '{file_path}'.\n\n"
                    f"{extra_rules}\n\n"
                    f"TASK DESCRIPTION:\n{task_description}\n\n"
                    f"CROSS-FILE SIGNATURES:\n{sig_summary or 'None'}\n\n"
                    f"SHARED RESOLVED CONTEXT:\n{resolved_context[:4000] or 'None'}\n\n"
                    f"ORIGINAL FILE CONTENT ({file_path}):\n```\n{safe_orig}\n```\n\n"
                    f"Return ONLY the complete updated content for '{file_path}' inside a single markdown code block preserving imports, package declarations, and signatures."
                )
                try:
                    if request is not None:
                        request.state.ai_heavy_tier = True
                    raw = await AIGateway.execute_text(
                        prompt=prompt,
                        system_prompt="You are a senior software engineer producing surgical multi-file code patches. Return only valid updated code inside triple backticks.",
                        primary_provider=provider,
                        is_free_tier=False,
                        user_id=user_id,
                        request=request,
                        response=response,
                        db=db,
                        feature_name="project_intelligence",
                        event_name="code_generated",
                    )
                    candidate = cls._extract_code_block(raw)
                    if candidate and len(candidate) >= 15 and "Mock Explanation" not in candidate:
                        modified_content = restore_uri_tokens(fix_reversed_mongo_fallback(candidate), uri_tokens)
                        resolved_context += f"\n--- {file_path} ---\n{candidate[:1200]}\n"
                except Exception as err:
                    logger.warning("CodeGenerator AI synthesis skipped for '%s': %s", file_path, err)

            diff_text = PatchEngine.generate_unified_diff(orig_content, modified_content, file_path)
            patches.append({
                "file_path": file_path,
                "operation": "modify",
                "original_hash": orig_hash,
                "new_content": modified_content,
                "diff_content": diff_text,
                "explanation": explanation,
                "status": "pending",
            })

        return patches

