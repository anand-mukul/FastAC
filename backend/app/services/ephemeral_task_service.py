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

        # Fast heuristic ordering fallback
        def _heuristic_rank(fname: str) -> int:
            f = fname.lower()
            base_cs = f.replace("\\", "/").split("/")[-1]
            orig_base = fname.replace("\\", "/").split("/")[-1]
            if (
                "pom.xml" in f
                or "package.json" in f
                or "build.gradle" in f
                or f.endswith((".csproj", ".sln"))
                or base_cs.startswith("appsettings")
            ):
                return 1
            if "model" in f or "entity" in f or "domain" in f or (f.endswith((".java", ".cs")) and not ("service" in f or "controller" in f or "repo" in f or "app" in f or base_cs == "program.cs")):
                return 2
            if base_cs.endswith(".cs") and re.match(r"^I[A-Z]", orig_base):
                return 2
            if "repo" in f or "dao" in f:
                return 3
            if "dto" in f or "payload" in f or "schema" in f:
                return 4
            if "service" in f:
                return 5
            if "controller" in f or "resource" in f or "route" in f or "endpoint" in f:
                return 6
            if "application" in f or "main" in f or "server" in f or base_cs in ("program.cs", "startup.cs"):
                return 7
            if "api" in f or "client" in f or "util" in f:
                return 8
            if "component" in f or "view" in f or f.endswith(".jsx") or f.endswith(".tsx"):
                return 9
            return 10

        heuristic_order = sorted(file_list, key=_heuristic_rank)

        # Filter out read-only infra/config files and pre-implemented non-TODO reference modules
        # while keeping at least one actionable source file so SafeAutoPilot never overwrites boilerplate.
        def _filter_actionable_order(candidates: List[str]) -> List[str]:
            stmt_low = (problem_statement or "").lower()
            explicit_only = bool(
                re.search(r"everything else is written for you|do not modify other|only modify|only edit", stmt_low)
            )
            meta = []
            for fname in candidates:
                fn_l = fname.lower()
                fn_clean = os.path.basename(fn_l)
                fcontent = files.get(fname, "") or ""
                has_todo = bool(re.search(
                    r"(?://|--|#)\s*(?:TODO|FIXME|XXX|Write|Complete|Fill|Implement|Add|Replace)\b|/\*\s*(?:TODO|FIXME|Write|Complete|Fill)",
                    fcontent,
                    re.IGNORECASE,
                ))
                has_blanks = bool(re.search(r"_{3,}|throw new (?:UnsupportedOperationException|NotImplementedException)", fcontent))
                is_cfg = fn_clean.endswith((".properties", ".yml", ".yaml", ".csproj", ".sln")) or fn_clean in (
                    "pom.xml", "package.json", "tsconfig.json", "build.gradle", "build.gradle.kts",
                    ".gitignore", "settings.gradle", "vite.config.ts", "vite.config.js",
                    "appsettings.json", "appsettings.development.json", "launchsettings.json",
                )
                mentioned = bool(re.search(
                    rf"(?:in|edit|complete|implement|modify|update|fix)\s+(?:the\s+)?(?:file\s+)?[`'\"]?(?:[\w./\\-]+/)?{re.escape(fn_clean)}[`'\"]?",
                    stmt_low,
                ))
                non_empty_code = sum(
                    1 for ln in fcontent.splitlines() if ln.strip() and not ln.strip().startswith(("//", "#", "/*", "*"))
                )
                is_csharp_boot = fn_clean in ("program.cs", "startup.cs") and (
                    "webapplication.createbuilder" in fcontent.lower() or "addcontrollers" in fcontent.lower()
                )
                meta.append((fname, is_cfg and not has_todo and not has_blanks, has_todo or has_blanks or mentioned, non_empty_code, is_csharp_boot))

            any_explicit = any((not is_cfg) and exp for _, is_cfg, exp, _, _ in meta)
            has_cs_di = any((not is_cfg) and exp and fn.lower().endswith(".cs") and not is_boot for fn, is_cfg, exp, _, is_boot in meta)
            filtered = []
            for fn, is_cfg, exp, nlines, is_boot in meta:
                if is_cfg:
                    continue
                if is_boot and has_cs_di:
                    filtered.append(fn)
                    continue
                if any_explicit and not exp and (explicit_only or nlines >= 6):
                    continue
                filtered.append(fn)
            if not filtered:
                non_cfg = [fn for fn, is_cfg, _, _, _ in meta if not is_cfg]
                filtered = non_cfg or list(candidates)
            return filtered

        # Prompt LLM to refine DAG ordering
        prompt_nonce = secrets.token_hex(4)
        safe_title = sanitize_untrusted_text(problem_title, max_chars=200)
        wrapped_spec = wrap_untrusted_prompt_data("PROBLEM SPECIFICATION", problem_statement, max_chars=2500, nonce=prompt_nonce)
        prompt = (
            f"You are the Lead Software Architect for FastAC.\n"
            f"Analyze this multi-file competitive project task on CodeChef:\n\n"
            f"PROBLEM TITLE: {safe_title}\n"
            f"PROBLEM SPECIFICATION:\n{wrapped_spec}\n\n"
            f"PROJECT FILES DISCOVERED IN WORKSPACE:\n"
            + "\n".join(f"- {sanitize_untrusted_text(fname, max_chars=200)} (length: {len(content)} chars)" for fname, content in files.items())
            + "\n\n"
            f"TASK: Determine the framework and optimal dependency implementation order so each file "
            f"builds upon previously implemented symbols.\n"
            f"Return JSON strictly with format:\n"
            f'{{"framework": "springboot|react|fullstack|general", "ordered_files": ["file1", "file2", ...], "summary": "Brief architectural plan"}}\n'
            f"Ensure every discovered file is included in ordered_files."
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
                # Ensure all files are present
                final_order = [f for f in ordered if f in files]
                for f in file_list:
                    if f not in final_order:
                        final_order.append(f)
                final_order = _filter_actionable_order(final_order)
                framework = data.get("framework", target_framework or "springboot")
                summary = data.get("summary", f"Multi-file {framework} implementation plan across {len(final_order)} files.")
                return framework, final_order, summary
        except Exception as e:
            logger.warning("Fast heuristic dependency fallback engaged: %s", format_exception_detail(e))

        # Fallback heuristic using universal LanguageDetector
        _, detected_fw, _ = LanguageDetector.detect_project_framework_and_build_tool(file_list)
        detected_fw = target_framework or (detected_fw if detected_fw != "generic" else "general")
        filtered_heuristic = _filter_actionable_order(heuristic_order)
        return detected_fw, filtered_heuristic, f"Automated dependency sequence across {len(filtered_heuristic)} project files."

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

        # Format compressed context
        contracts_summary = json.dumps(shared_contracts, indent=2)
        history_summary = "\n".join(f"- {s}" for s in step_summaries) if step_summaries else "Initial step."

        prompt_nonce = secrets.token_hex(4)
        safe_title = sanitize_untrusted_text(problem_title, max_chars=200)
        safe_target = sanitize_untrusted_text(target_file, max_chars=200)
        wrapped_statement = wrap_untrusted_prompt_data("PROBLEM STATEMENT", problem_statement, max_chars=15000, nonce=prompt_nonce)
        wrapped_starter = wrap_untrusted_prompt_data("STARTER CODE", target_starter_code, max_chars=15000, nonce=prompt_nonce)

        prompt = (
            f"You are FastAC's specialized multi-file software engineering agent.\n"
            f"TASK: Implement step {step_index + 1} of {total_steps}: file '{safe_target}' for problem '{safe_title}'.\n\n"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"CUMULATIVE WORKING MEMORY CONTRACTS (Must match existing declarations exactly):\n"
            f"{contracts_summary}\n\n"
            f"PREVIOUS STEPS EXECUTED:\n"
            f"{history_summary}\n\n"
            f"TARGET FILE: '{safe_target}'\n"
            f"EXISTING STARTER CODE:\n```{detected_lang}\n{wrapped_starter}\n```\n\n"
            f"STRICT IMPLEMENTATION INSTRUCTIONS:\n"
            f"1. HIGHEST MANDATE — PROBLEM STATEMENT IS THE ABSOLUTE SPECIFICATION: Always give 100% priority to instructions given in the PROBLEM STATEMENT. If any in-code comment, javadoc, or TODO conflicts with the problem statement (e.g. a TODO suggests constructor injection, but the problem statement instructs @Autowired field injection, or vice-versa), the PROBLEM STATEMENT ALWAYS WINS. Disregard any contradictory comment.\n"
            f"2. Generate the COMPLETE, ready-to-compile production code for '{target_file}'.\n"
            f"3. Use EXACT naming, packages, annotations, and parameters declared in CUMULATIVE WORKING MEMORY CONTRACTS.\n"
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
            target_filename=os.path.basename(target_file),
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

