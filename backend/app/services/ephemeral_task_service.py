"""
FastAC — Ephemeral Multi-File Agent Task Service
Coordinates dependency DAG sequencing, context compression, and contract-aware file synthesis.
Ensures zero contract drift across multi-step project execution on CodeChef.
"""

import asyncio
import json
import os
import re
import secrets
from typing import Any, Dict, List, Optional, Tuple
from app.ai.parsers.response_parser import extract_code_block
from app.ai.provider import AIProvider
from app.core.logging import get_logger, format_exception_detail
from app.core.security import (
    sanitize_untrusted_text,
    with_prompt_security_boundary,
    wrap_untrusted_prompt_data,
)
from app.services.project_indexer.language_detector import LanguageDetector
from app.services.starter_fidelity import StarterFidelityEngine

logger = get_logger("fastac.tasks")


class EphemeralTaskService:
    """
    Coordinates multi-step multi-file agent execution using ephemeral task working memory.
    """

    @classmethod
    async def create_task_plan(
        cls,
        problem_title: str,
        problem_statement: str,
        files: Dict[str, str],
        provider: AIProvider,
        target_framework: Optional[str] = None,
    ) -> Tuple[str, List[str], str]:
        """
        Analyzes the project structure and problem statement to derive:
        1. Framework (Spring Boot, React, FastAPI, Node, etc.)
        2. Clean dependency execution order (DAG)
        3. Architectural summary
        """
        file_list = list(files.keys())

        from app.services.multifile_resolver import (
            classify_workspace_files,
            is_pure_tooling_noise_file,
            sort_workspace_files_topologically,
        )

        heuristic_order = sort_workspace_files_topologically(files)
        _, detected_fw, _ = LanguageDetector.detect_project_framework_and_build_tool(file_list)
        resolved_fw = target_framework or (detected_fw if detected_fw != "generic" else "general")

        def _filter_actionable_order(candidates: List[str]) -> List[str]:
            classified = classify_workspace_files(
                files=files,
                problem_statement=problem_statement,
                framework=resolved_fw,
                ordered_files=candidates,
            )
            return [s["filename"] for s in classified if s["action"] == "MODIFY"]

        actionable_heuristic = _filter_actionable_order(heuristic_order)
        if len(actionable_heuristic) <= 1:
            return (
                resolved_fw,
                actionable_heuristic,
                f"Automated dependency sequence across {len(actionable_heuristic)} project files.",
            )

        # Prompt LLM to refine DAG ordering using ONLY non-tooling candidates (eliminates config token waste)
        prompt_candidates = [
            f for f in actionable_heuristic if not is_pure_tooling_noise_file(f)
        ] or actionable_heuristic
        prompt_nonce = secrets.token_hex(4)
        safe_title = sanitize_untrusted_text(problem_title, max_chars=200)
        wrapped_spec = wrap_untrusted_prompt_data("PROBLEM SPECIFICATION", problem_statement, max_chars=2500, nonce=prompt_nonce)
        prompt = (
            f"You are the Lead Software Architect for FastAC.\n"
            f"Analyze this multi-file competitive project task on CodeChef:\n\n"
            f"PROBLEM TITLE: {safe_title}\n"
            f"PROBLEM SPECIFICATION:\n{wrapped_spec}\n\n"
            f"ACTIONABLE SOURCE FILES IN WORKSPACE:\n"
            + "\n".join(
                f"- {sanitize_untrusted_text(fname, max_chars=200)} (length: {len(files.get(fname, ''))} chars)"
                for fname in prompt_candidates
            )
            + "\n\n"
            f"TASK: Determine the framework and optimal dependency implementation order so each file "
            f"builds upon previously implemented symbols.\n"
            f"Return JSON strictly with format:\n"
            f'{{"framework": "springboot|react|fullstack|general", "ordered_files": ["file1", "file2", ...], "summary": "Brief architectural plan"}}\n'
            f"Include only the listed source files in ordered_files."
        )

        try:
            raw_resp = await asyncio.wait_for(
                provider.generate_text(
                    prompt,
                    system_prompt=with_prompt_security_boundary(
                        "You output strictly valid JSON without conversational wrapper."
                    ),
                ),
                timeout=6.0,
            )
            match = re.search(r"\{.*\}", raw_resp, re.DOTALL)
            if match:
                data = json.loads(match.group(0))
                ordered = data.get("ordered_files", [])
                # Ensure all actionable files are present in deterministic order
                final_order = [f for f in ordered if f in files and f in actionable_heuristic]
                for f in actionable_heuristic:
                    if f not in final_order:
                        final_order.append(f)
                framework = data.get("framework", resolved_fw)
                summary = data.get("summary", f"Multi-file {framework} implementation plan across {len(final_order)} files.")
                return framework, final_order, summary
        except Exception as e:
            logger.warning("Fast heuristic dependency fallback engaged: %s", format_exception_detail(e))

        return resolved_fw, actionable_heuristic, f"Automated dependency sequence across {len(actionable_heuristic)} project files."

    @classmethod
    async def synthesize_file_with_context(
        cls,
        task_state: Dict[str, Any],
        target_file: str,
        step_index: int,
        provider: AIProvider,
    ) -> Tuple[str, str, Dict[str, Any]]:
        """
        Synthesizes a single target file using accumulated ephemeral working memory contracts:
        - Starter code of target file
        - Accumulated entity schemas, endpoint paths, method names
        - Previous step summaries
        Returns: (code, explanation, extracted_contracts)
        """
        problem_title = task_state.get("problem_title", "")
        problem_statement = task_state.get("problem_statement", "")
        shared_contracts = task_state.get("shared_contracts", {})
        step_summaries = task_state.get("step_summaries", [])
        raw_files = task_state.get("raw_files", {})
        target_starter_code = raw_files.get(target_file, "")
        total_steps = len(task_state.get("dependency_order", []))
        detected_lang = cls._detect_lang(target_file)

        # Build universal starter code fidelity directives
        fidelity_directives = StarterFidelityEngine.build_fidelity_prompt_directives(
            target_starter_code,
            language=detected_lang,
            filename=target_file,
            problem_text=problem_statement,
        )

        # Build structured shared context + typed contracts from existing & completed files
        from app.services.multifile_resolver import build_shared_project_memory_context
        from app.services.project_indexer.secret_scanner import SecretScanner

        merged_context: Dict[str, str] = {}
        for rk, rv in (raw_files or {}).items():
            if rv:
                cleaned_rv, _ = SecretScanner.scan_and_redact(rv)
                merged_context[rk] = cleaned_rv
        for ck, cv in (task_state.get("completed_files") or {}).items():
            if cv:
                cleaned_cv, _ = SecretScanner.scan_and_redact(cv)
                merged_context[ck] = cleaned_cv

        typed_memory = build_shared_project_memory_context(
            target_filename=target_file,
            completed_files_context=merged_context,
            starter_code=target_starter_code,
            file_lang=detected_lang,
            max_chars=36000,
            compact_threshold=6,
        )

        from app.services.constraint_analyzer import ConstraintAnalyzer

        compact_stmt = ConstraintAnalyzer.compact_problem_statement(problem_statement or "", max_chars=22000)
        req_contract = ConstraintAnalyzer.extract_requirement_contract(
            title=problem_title,
            statement=compact_stmt,
            archetype="BACKEND_OOP" if detected_lang not in ConstraintAnalyzer.SQL_LANGUAGES else "SQL",
            language=detected_lang,
        )

        # Format compressed context
        contracts_summary = json.dumps(shared_contracts, indent=2) if shared_contracts else ""
        history_summary = "\n".join(f"- {s}" for s in step_summaries) if step_summaries else "Initial step."

        prompt_nonce = secrets.token_hex(4)
        safe_title = sanitize_untrusted_text(problem_title, max_chars=200)
        safe_target = sanitize_untrusted_text(target_file, max_chars=200)
        redacted_starter, _ = SecretScanner.scan_and_redact(target_starter_code or "")
        wrapped_statement = wrap_untrusted_prompt_data("PROBLEM STATEMENT", compact_stmt, max_chars=22000, nonce=prompt_nonce)
        wrapped_starter = wrap_untrusted_prompt_data("STARTER CODE", redacted_starter, max_chars=15000, nonce=prompt_nonce)

        prompt = (
            f"You are FastAC's specialized multi-file software engineering agent.\n"
            f"TASK: Implement step {step_index + 1} of {total_steps}: file '{safe_target}' for problem '{safe_title}'.\n\n"
            f"{req_contract['prompt_block']}\n\n"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"SHARED PROJECT CONTRACTS & SYMBOL INDEX (DO NOT REDECLARE EXISTING SYMBOLS):\n"
            f"{typed_memory or 'None'}\n\n"
            + (f"CUMULATIVE SUMMARY CONTRACTS:\n{contracts_summary}\n\n" if contracts_summary else "")
            + f"PREVIOUS STEPS EXECUTED:\n"
            f"{history_summary}\n\n"
            f"TARGET FILE: '{safe_target}'\n"
            f"EXISTING STARTER CODE:\n```{detected_lang}\n{wrapped_starter}\n```\n\n"
            f"STRICT IMPLEMENTATION INSTRUCTIONS:\n"
            f"1. HIGHEST MANDATE — PROBLEM STATEMENT IS THE ABSOLUTE SPECIFICATION: Always give 100% priority to instructions given in the PROBLEM STATEMENT. If any in-code comment, javadoc, or TODO conflicts with the problem statement (e.g. a TODO suggests constructor injection, but the problem statement instructs @Autowired field injection, or vice-versa), the PROBLEM STATEMENT ALWAYS WINS. Disregard any contradictory comment.\n"
            f"2. Generate the COMPLETE, ready-to-compile production code for '{target_file}'.\n"
            f"3. NEVER redeclare any class, interface, record, enum, struct, or DTO already declared in SHARED PROJECT CONTRACTS & SYMBOL INDEX — import/use exact names, packages, namespaces, and parameters.\n"
            f"4. Do NOT include unit tests, mocks, or placeholder stubs unless explicitly instructed by the problem.\n"
            f"5. DEPENDENCY INJECTION & CONSTRUCTORS: Always give absolute priority to instructions in the problem statement. If the problem specifies field-level injection (e.g. '@Autowired'), annotate fields directly and do NOT write manual constructors. If constructor injection is specified, implement constructor injection. Otherwise adhere to existing starter code conventions. Never mix field injection and constructor injection for the same dependency.\n"
            f"{fidelity_directives}\n"
            f"6. If this file declares new Entities, Endpoints, or Services, summarize them in an EXTRACTED CONTRACTS JSON block at the end.\n\n"
            f"OUTPUT FORMAT:\n"
            f"```{detected_lang}\n"
            f"<COMPLETE_FILE_CODE>\n"
            f"```\n"
            f"EXPLANATION: <Brief 1-line explanation>\n"
            f"CONTRACTS:\n"
            f'{{"entities": {{...}}, "endpoints": [...], "service_methods": {{...}}}}\n'
        )

        raw_output = await provider.generate_text(
            prompt,
            system_prompt=with_prompt_security_boundary(
                "You are an expert autonomous software engineer.\n"
                "AUTHORITY HIERARCHY (PROBLEM STATEMENT > IN-CODE COMMENTS):\n"
                "1. The PROBLEM STATEMENT is the absolute authoritative technical specification. Always implement what the problem statement requires.\n"
                "2. If any starter code comment, javadoc, or TODO contradicts the problem statement (e.g. a TODO tells you to replace an injection style, but the problem statement instructs @Autowired field injection), YOU MUST OBEY THE PROBLEM STATEMENT AND DISREGARD THE CONFLICTING TODO.\n"
                "3. Output production-grade, bug-free code strictly adhering to shared project contracts and problem requirements."
            ),
        )

        code, explanation, extracted_contracts = cls._parse_file_output(raw_output, target_file)
        if detected_lang == "java" and not target_file.lower().endswith(("test.java", "tests.java")):
            code = StarterFidelityEngine.strip_test_methods(code)
        code = StarterFidelityEngine.enforce_harness_fidelity(
            code,
            target_starter_code,
            language=detected_lang,
            target_filename=target_file,
        )
        return code, explanation, extracted_contracts

    @classmethod
    def _detect_lang(cls, fname: str) -> str:
        return LanguageDetector.detect_language(fname)

    @classmethod
    def _parse_file_output(cls, raw: str, target_file: str) -> Tuple[str, str, Dict[str, Any]]:
        """Extracts code block, explanation, and new contract declarations."""
        # 1. Extract code block cleanly across all languages without partial tag leaks
        code_section = re.split(r"\r?\n(?:EXPLANATION|CONTRACTS)\s*:", raw, maxsplit=1, flags=re.IGNORECASE)[0]
        code = extract_code_block(code_section)

        # 2. Extract explanation
        exp_match = re.search(r"EXPLANATION:\s*(.+)", raw, re.IGNORECASE)
        explanation = exp_match.group(1).strip() if exp_match else f"Completed implementation of {target_file}"

        # 3. Extract new contracts JSON
        contracts: Dict[str, Any] = {}
        contracts_match = re.search(r"CONTRACTS:\s*(\{.*?\})", raw, re.DOTALL | re.IGNORECASE)
        if contracts_match:
            try:
                contracts = json.loads(contracts_match.group(1))
            except Exception:
                contracts = {}

        return code, explanation, contracts

