"""
FastAC — Solution Generation & Code Optimization Service
Produces complete, executable, competitive programming solutions and refactors existing code.
"""

import os
import re
import secrets
import time
from pathlib import Path
from typing import Any, AsyncIterator, Dict, Optional, Tuple
from fastapi import Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.config import settings
from app.ai.parsers.response_parser import (
    extract_code_block,
    parse_structured_response,
    strip_wrapped_code_fence,
)
from app.ai.provider import AIProvider
from app.ai.provider_manager import ProviderManager
from app.ai.router import is_tough_problem
from app.core.security import (
    sanitize_untrusted_text,
    with_prompt_security_boundary,
    wrap_untrusted_prompt_data,
)
from app.schemas.problem import ProblemRequest
from app.services.ai_gateway.gateway import AIGateway
from app.schemas.solution import (
    SolutionResponse,
    OptimizationRequest,
    OptimizationResponse,
    SolutionFixRequest,
    SolutionFixResponse,
    ComplexityAnalysis,
    ComplexityItem,
    WorkspaceFile,
)
from app.services.project_indexer.language_detector import LanguageDetector
from app.services.complexity_analyzer import ComplexityAnalyzer
from app.services.response_validator import ResponseValidator
from app.services.constraint_analyzer import ConstraintAnalyzer
from app.services.starter_fidelity import StarterFidelityEngine
from app.services.verification_harness import VerificationHarness
from app.core.logging import logger

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "ai" / "prompts"


def load_prompt_template(filename: str, fallback: str) -> str:
    path = PROMPTS_DIR / filename
    if path.exists():
        try:
            return path.read_text(encoding="utf-8")
        except Exception as e:
            logger.warning(f"Could not read prompt file {path}: {e}")
    return fallback


class SolutionGeneratorService:
    """
    Coordinates optimal code generation and code optimization.
    """

    @classmethod
    def _build_generate_prompts(cls, problem: ProblemRequest) -> Tuple[str, str]:
        """Builds shared sanitized system + user prompts for generate_solution and stream_solution."""
        safe_title = sanitize_untrusted_text(problem.title, max_chars=200)
        safe_constraints = sanitize_untrusted_text(problem.constraints or "", max_chars=5000)
        compact_stmt = ConstraintAnalyzer.compact_problem_statement(problem.problem_statement, max_chars=24000)
        safe_statement = sanitize_untrusted_text(compact_stmt, max_chars=24000)
        safe_input_fmt = sanitize_untrusted_text(problem.input_format or "", max_chars=5000)
        safe_output_fmt = sanitize_untrusted_text(problem.output_format or "", max_chars=5000)
        tests_ctx = sanitize_untrusted_text(getattr(problem, "test_cases_context", "") or "", max_chars=8000)
        course_context = (
            f"ACADEMIC LAB CONTEXT: University Course Module: {sanitize_untrusted_text(problem.course_id, max_chars=100)}\n"
            if problem.course_id
            else ""
        )

        budget = ConstraintAnalyzer.evaluate_constraints(safe_constraints or "Standard bounds", language=problem.selected_language)
        archetype = ConstraintAnalyzer.classify_problem_archetype(
            language=problem.selected_language,
            title=safe_title,
            statement=safe_statement,
            constraints=safe_constraints,
            target_filename=problem.target_filename,
            workspace_files=problem.workspace_files,
        )
        req_contract = ConstraintAnalyzer.extract_requirement_contract(
            title=safe_title,
            statement=compact_stmt,
            constraints=safe_constraints,
            input_format=safe_input_fmt,
            output_format=safe_output_fmt,
            examples=problem.examples,
            test_cases_context=tests_ctx,
            archetype=archetype,
            language=problem.selected_language,
            starter_code=problem.starter_code or "",
            workspace_files=problem.workspace_files,
        )
        graph_taxonomy = (
            ConstraintAnalyzer.analyze_graph_taxonomy(safe_title, safe_statement)
            if archetype == "ALGORITHMIC_CP"
            else {"guidance": ""}
        )

        examples_text = ""
        for i, eg in enumerate(problem.examples, 1):
            in_txt = sanitize_untrusted_text(eg.input, max_chars=8000)
            out_txt = sanitize_untrusted_text(eg.output, max_chars=8000)
            examples_text += f"Example {i}:\nInput / Schema:\n{in_txt}\nExpected Output:\n{out_txt}\n\n"

        target_fname_clean = sanitize_untrusted_text(problem.target_filename or "", max_chars=200).strip()
        lang_contract_block = StarterFidelityEngine.build_language_contract_directives(
            language=problem.selected_language,
            filename=target_fname_clean,
            language_dialect=problem.language_dialect,
            has_sample_cases=bool(problem.examples),
            problem_text=f"{safe_statement}\n{safe_output_fmt}",
        )

        starter_code_section = ""
        starter_meta = StarterFidelityEngine.analyze_starter_template(
            problem.starter_code or "", language=problem.selected_language
        )
        prompt_nonce = secrets.token_hex(4)
        if problem.starter_code and problem.starter_code.strip():
            safe_starter = wrap_untrusted_prompt_data(
                "STARTER_CODE", problem.starter_code, max_chars=15000, nonce=prompt_nonce
            )
            context_section = ""
            if problem.workspace_files:
                other_files = [
                    f"FILE: {sanitize_untrusted_text(fname, max_chars=200)}\n"
                    f"```{problem.selected_language}\n{sanitize_untrusted_text(fcontent, max_chars=3000)}\n```"
                    for fname, fcontent in problem.workspace_files.items()
                    if fcontent.strip() != problem.starter_code.strip()
                ]
                if other_files:
                    context_section = "\n\nPROJECT WORKSPACE CONTEXT (OTHER FILES FOR REFERENCE ONLY):\n" + "\n\n".join(other_files[:4])

            fidelity_rules = StarterFidelityEngine.build_fidelity_prompt_directives(
                problem.starter_code,
                language=problem.selected_language,
                filename=target_fname_clean or "Current File",
                language_dialect=problem.language_dialect,
                has_sample_cases=bool(problem.examples),
                problem_text=f"{safe_statement}\n{safe_output_fmt}",
            )
            output_scope_rule = (
                "7. Return ONLY the completed partial harness in the `code` field preserving exact starter comments and boundaries (no extra `main()`, no uncommented duplicate structs, no unrequested headers/boilerplate)."
                if starter_meta["is_partial_harness"]
                else "7. Return the full completed ready-to-compile file code in the `code` field."
            )

            starter_code_section = (
                f"\n\nCURRENT ACTIVE FILE STARTER CODE TO COMPLETE:\n"
                f"```{problem.selected_language}\n{safe_starter}\n```\n"
                f"{context_section}\n\n"
                f"CRITICAL RULES FOR ACTIVE FILE COMPLETION (LOCKED STRUCTURAL CONTRACT):\n"
                f"1. HIGHEST MANDATE — PROBLEM STATEMENT & STARTER HARNESS PRESERVATION: Always give 100% priority to technical coding requirements in the PROBLEM STATEMENT. Only override a conflicting TODO directive (e.g. a TODO suggesting constructor injection while the problem instructs `@Autowired` field injection) when it directly contradicts the problem statement. NEVER drop, alter, or rewrite starter comments or commented-out type definitions (such as `// struct Node {{ ... }};`).\n"
                f"2. SURGICAL IN-PLACE COMPLETION & CLASS BOUNDARIES: Implement ONLY incomplete bodies/markers (empty bodies, `TODO`/`FIXME`, placeholder comments, `pass`/`...`, stub returns) inside this existing file — never rewrite working scaffolding from scratch, and NEVER merge methods across separate top-level classes/types or drop the entrypoint class.\n"
                f"3. PRESERVE DECLARATIONS, I/O & CONTAINER SEMANTICS: Keep exact imports/includes, class/interface/struct/function names, access modifiers, package, annotations, parameters, return types, pre-written I/O/print/formatting loops, trailing cleanup (e.g. `close()`), and collection/map container semantics (do NOT swap hash-based vs. sorted/ordered containers unless explicitly requested by the problem statement).\n"
                f"4. Fulfill missing methods and implementation bodies cleanly inside the existing skeleton.\n"
                f"{fidelity_rules}\n"
                f"5. DEPENDENCY INJECTION & CONSTRUCTORS: Always give absolute priority to instructions in the problem statement. If the problem specifies field-level injection (e.g. '@Autowired'), annotate fields directly and do NOT write manual constructors. If constructor injection is specified, implement constructor injection. If unspecified, preserve starter code patterns. Never generate both field injection and constructor injection for the same dependency.\n"
                f"6. If this file is a production component (*.java in src/main), NEVER add @Test methods or test frameworks. Only complete and preserve @Test methods if this file is explicitly a test class (*Test.java).\n"
                f"{output_scope_rule}"
            )
        elif problem.workspace_files:
            files_desc = "\n\n".join([
                f"FILE: {sanitize_untrusted_text(fname, max_chars=200)}\n"
                f"{wrap_untrusted_prompt_data('WORKSPACE_FILE', fcontent, max_chars=10000, nonce=prompt_nonce)}"
                for fname, fcontent in problem.workspace_files.items()
            ])
            starter_code_section = (
                f"\n\nCRITICAL REQUIREMENT — MULTI-FILE PROJECT COMPLETION:\n"
                f"The user's project workspace contains the following files:\n"
                f"{files_desc}\n\n"
                f"INSTRUCTIONS:\n"
                f"1. HIGHEST MANDATE — PROBLEM STATEMENT IS THE ABSOLUTE SPECIFICATION: Always give 100% priority to technical coding requirements given in the PROBLEM STATEMENT. If any in-code comment, javadoc, or TODO conflicts with the problem statement, the PROBLEM STATEMENT ALWAYS takes absolute precedence. Disregard any contradictory comment.\n"
                f"2. Complete all missing methods and valid `// TODO` items across the files according to problem instructions.\n"
                f"3. Return the completed code for each file in the `workspace_files` list, where each item has `filename` and `code`.\n"
                f"4. PRESERVE EXISTING DECLARATIONS: Retain the exact class names, packages, and annotations present in each file's starter code.\n"
                f"5. DEPENDENCY INJECTION & CONSTRUCTORS: Always give absolute priority to instructions in the problem statement. If the problem specifies field-level injection (e.g. '@Autowired'), annotate fields directly and do NOT write manual constructors. If constructor injection is specified, implement constructor injection. If unspecified, preserve starter code patterns. Never generate both field injection and constructor injection for the same dependency.\n"
                f"6. If a file contains @Test annotations or test TODOs, fulfill all test methods and preserve all test annotations and test imports.\n"
                f"7. In the primary `code` field, include the primary completed service/runner file.\n"
                f"8. Do NOT leave any TODO placeholders or incomplete methods.\n"
            )
        elif lang_contract_block:
            starter_code_section = f"\n\nLANGUAGE & FILE CONTRACT:\n{lang_contract_block}\n"

        system_prompt = with_prompt_security_boundary(
            load_prompt_template(
                "generate.txt",
                fallback="You are a competitive programmer. Generate complete, executable source code and return pure JSON.",
            )
        )

        wrapped_statement = wrap_untrusted_prompt_data(
            "PROBLEM STATEMENT", compact_stmt, max_chars=24000, nonce=prompt_nonce
        )

        norm_lang = (problem.selected_language or "cpp").lower().strip()
        is_sql_lang = norm_lang in ConstraintAnalyzer.SQL_LANGUAGES
        cpp_extra = (
            "- For C++, include 'using namespace std;' and 'typedef long long ll;' when writing a standalone program.\n"
            if norm_lang in ("cpp", "c++")
            else ""
        )

        if starter_meta["is_partial_harness"]:
            style_directive = (
                f"CODING STYLE DIRECTIVE:\n"
                f"- Complete the provided {problem.selected_language} partial template surgically in place.\n"
                f"- Use concise, natural student variable names (e.g. n, m, low, high, mid, ans, res, cnt, val, cur, slow, fast) and clean indentation.\n"
                f"- Avoid sterile, overly verbose AI variable names like `binarySearchTreeRootNodePointer` or trivial line-by-line narration comments.\n"
                f"- Keep all original starter comments verbatim (especially commented-out structs/classes) and omit unsolicited `main()`, duplicate type definitions, or extra headers/typedefs.\n"
                f"- Output pure JSON adhering strictly to the SolutionResponse schema."
            )
        else:
            has_starter = bool(problem.starter_code and problem.starter_code.strip())
            style_directive = (
                f"CODING STYLE DIRECTIVE:\n"
                f"- Write clean, natural, idiomatic {problem.selected_language} code"
                + ("." if is_sql_lang else " with concise student variable names.")
                + "\n"
                f"- Avoid sterile, overly verbose variable names or trivial line-by-line narration comments.\n"
                + (
                    "- Preserve all starter scaffolding, signatures, container semantics, and pre-written I/O/print loops verbatim; apply any stylistic variation strictly inside newly written logic of incomplete bodies.\n"
                    if has_starter
                    else cpp_extra
                )
                + f"- Generate complete, ready-to-execute output in {problem.selected_language}. Do not truncate code or leave placeholders.\n"
                f"- Output pure JSON adhering strictly to the SolutionResponse schema."
            )

        dialect_suffix = f" ({problem.language_dialect})" if problem.language_dialect else ""
        target_file_line = f"TARGET FILE: {target_fname_clean}\n" if target_fname_clean else ""
        acceptance_gate = (
            "PRE-OUTPUT VERIFICATION GATE (MANDATORY BEFORE EMITTING CODE):\n"
            "- Trace your solution mentally against every Sample Case, edge case, constraint bound, sorting/formatting rule, and explicit test expectation above.\n"
            "- Verify exact HTTP status codes (`200` vs `201` vs `204`, `401` vs `403`, `400`/`404`), route paths, JSON field names, SQL column/row ordering, and integer/complexity bounds.\n"
            "- Behavioral correctness against the problem statement & test cases ALWAYS outweighs coding style or refactoring preferences.\n"
        )
        user_prompt = (
            f"Generate an optimal solution for this problem:\n\n"
            f"TITLE: {safe_title}\n"
            f"TARGET LANGUAGE: {problem.selected_language}{dialect_suffix}\n"
            f"{target_file_line}"
            f"PLATFORM: {problem.platform or 'CodeChef'}\n"
            f"{course_context}\n"
            f"{req_contract['prompt_block']}\n\n"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"INPUT FORMAT:\n{safe_input_fmt or 'Standard input'}\n\n"
            f"OUTPUT FORMAT:\n{safe_output_fmt or 'Standard output'}\n\n"
            f"CONSTRAINTS:\n{safe_constraints or 'Standard bounds'}\n"
            f"(Execution Target: {budget['recommended_complexity']})\n\n"
            f"SAMPLE EXAMPLES:\n{examples_text or 'None supplied'}\n"
            f"{graph_taxonomy['guidance']}\n"
            f"{starter_code_section}\n\n"
            f"{acceptance_gate}\n"
            f"{style_directive}"
        )
        return system_prompt, user_prompt

    @classmethod
    def _build_harness_preservation_rules(
        cls,
        source_code: str,
        language: str,
        target_filename: Optional[str] = None,
        language_dialect: Optional[str] = None,
    ) -> str:
        """Build starter/comment preservation & file-contract instructions shared across optimize & fix flows."""
        directives = StarterFidelityEngine.build_fidelity_prompt_directives(
            source_code,
            language=language,
            filename=target_filename or "Current File",
            language_dialect=language_dialect,
        )
        return (
            f"\n{directives}\n"
            "Do NOT rewrite from scratch: preserve all substantive starter comments verbatim, keep existing function/class signatures, "
            "and never inject main() or duplicate commented helper types on partial templates."
            if directives
            else "\nPreserve existing comments and function/class structure cleanly."
        )

    @classmethod
    def _finalize_solution(cls, solution: SolutionResponse, problem: ProblemRequest) -> SolutionResponse:
        """Applies Big-O normalization, starter & filename contract healing, and static validation."""
        solution.complexity = ComplexityAnalyzer.validate_complexity(solution.complexity)

        if solution and problem.selected_language and problem.selected_language.lower() in ("java", "generic"):
            def _heal_autowired(src: str) -> str:
                return re.sub(
                    r"(@Autowired\s*\n?\s*private)\s+final\s+([A-Za-z0-9_<>]+)\s+([A-Za-z0-9_]+);",
                    r"\1 \2 \3;",
                    src,
                )

            solution.code = _heal_autowired(solution.code)
            if solution.workspace_files:
                for wf in solution.workspace_files:
                    wf.code = _heal_autowired(wf.code)

        is_partial_harness = False
        if problem.starter_code and problem.starter_code.strip():
            is_partial_harness = StarterFidelityEngine.analyze_starter_template(
                problem.starter_code, language=problem.selected_language
            )["is_partial_harness"]

        solution.code = strip_wrapped_code_fence(solution.code)
        if solution.workspace_files:
            for wf in solution.workspace_files:
                wf.code = strip_wrapped_code_fence(wf.code)

        solution.code = StarterFidelityEngine.heal_missing_assets(
            solution.code,
            problem.starter_code or "",
            language=problem.selected_language,
            target_filename=problem.target_filename,
        )
        if solution.workspace_files:
            ws_starters = problem.workspace_files or {}
            for wf in solution.workspace_files:
                wf_starter = ws_starters.get(wf.filename, "")
                wf.code = StarterFidelityEngine.heal_missing_assets(
                    wf.code,
                    wf_starter,
                    language=problem.selected_language,
                    target_filename=wf.filename,
                )

        if problem.selected_language.lower() in ("java", "csharp", "cs") and not any(k in (problem.title or "").lower() for k in ("test", "tests", "testcase")):
            solution.code = StarterFidelityEngine.strip_test_methods(solution.code)

        from app.services.db_uri_policy import classify_db_uri_context, fix_reversed_mongo_fallback
        solution.code = fix_reversed_mongo_fallback(solution.code)
        if solution.workspace_files:
            for wf in solution.workspace_files:
                wf.code = fix_reversed_mongo_fallback(wf.code)

        _, warnings = ResponseValidator.validate_solution(
            solution,
            problem.selected_language,
            is_partial_harness=is_partial_harness,
            target_filename=problem.target_filename,
            has_workspace_context=bool(problem.workspace_files),
        )
        if warnings:
            solution.warnings.extend(warnings)
        db_ctx = classify_db_uri_context(
            files=problem.workspace_files,
            statement=problem.problem_statement or "",
            test_cases_context=getattr(problem, "test_cases_context", "") or "",
            starter_code=problem.starter_code or "",
        )
        for msg in db_ctx["warnings"]:
            if msg not in solution.warnings:
                solution.warnings.append(msg)
        return solution

    @classmethod
    async def _verify_and_repair_solution(
        cls,
        solution: SolutionResponse,
        problem: ProblemRequest,
        started_at: float,
        provider: Optional[AIProvider] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> SolutionResponse:
        """
        Runs fast AST + SQL dry-run verification; if deterministic checks fail and latency
        headroom allows, performs at most one targeted self-repair via diagnose_and_fix_solution.
        """
        v_result = VerificationHarness.verify(solution, problem)
        if v_result.passed:
            return solution

        elapsed = time.monotonic() - started_at
        budget_limit = float(getattr(settings, "AI_CASCADE_TOTAL_TIMEOUT_SECONDS", 60.0))
        if (budget_limit - elapsed) < 12.0:
            logger.info(
                "Skipping pre-return self-repair (%.1fs remaining). Issues: %s",
                max(0.0, budget_limit - elapsed),
                v_result.issues[:2],
            )
            solution.warnings.extend(v_result.issues)
            return solution

        if solution.workspace_files and not problem.target_filename:
            solution.warnings.extend(v_result.issues)
            return solution

        logger.warning(
            "Verification harness caught %d issue(s); running single-shot repair: %s",
            len(v_result.issues),
            v_result.issues[:2],
        )

        try:
            fix_req = SolutionFixRequest(
                problem=problem,
                current_code=solution.code,
                selected_language=problem.selected_language,
                error_message=f"Pre-return verification failed:\n{v_result.error_report}",
                expected_output=v_result.expected_preview or None,
                actual_output=v_result.actual_preview or None,
            )
            fix_res = await cls.diagnose_and_fix_solution(
                fix_req,
                provider=provider,
                http_request=request,
                response=response,
                db=db,
                user_id=user_id,
            )
            if not fix_res or not fix_res.fixed_code or len(fix_res.fixed_code.strip()) < 10:
                solution.warnings.extend(v_result.issues)
                return solution

            candidate = solution.model_copy(update={"code": fix_res.fixed_code})
            candidate = cls._finalize_solution(candidate, problem)
            recheck = VerificationHarness.verify(candidate, problem)
            if recheck.passed or len(recheck.issues) < len(v_result.issues):
                if not recheck.passed:
                    candidate.warnings.extend(recheck.issues)
                return candidate
        except Exception as repair_err:
            logger.warning("Pre-return self-repair pass failed non-fatally: %s", repair_err)

        solution.warnings.extend(v_result.issues)
        return solution

    @classmethod
    async def generate_solution(
        cls,
        problem: ProblemRequest,
        provider: Optional[AIProvider] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> SolutionResponse:
        started_at = time.monotonic()
        if provider is None:
            provider = ProviderManager.get_provider()

        if problem.workspace_files and len(problem.workspace_files) > 1 and not (problem.starter_code and problem.starter_code.strip()):
            try:
                return await cls.generate_multifile_solution(
                    problem,
                    provider=provider,
                    request=request,
                    response=response,
                    db=db,
                    user_id=user_id,
                )
            except Exception as mf_err:
                logger.warning(f"Sequential multi-file pipeline warning: {mf_err}. Falling back to standard pipeline...")

        from app.services.db_uri_policy import restore_uri_tokens, swap_credentialed_uris
        safe_starter_code, single_uri_tokens = swap_credentialed_uris(problem.starter_code or "")
        safe_problem = problem.model_copy(update={"starter_code": safe_starter_code}) if single_uri_tokens else problem
        system_prompt, user_prompt = cls._build_generate_prompts(safe_problem)
        is_free = bool(getattr(getattr(request, "state", None), "ai_is_free_tier", False))
        if request is not None and not is_free and is_tough_problem(problem, action="generate"):
            request.state.ai_heavy_tier = True

        solution = await AIGateway.execute_structured(
            prompt=user_prompt,
            response_schema=SolutionResponse,
            system_prompt=system_prompt,
            primary_provider=provider,
            is_free_tier=is_free,
            user_id=user_id,
            request=request,
            response=response,
            db=db,
            feature_name="generate",
            event_name="code_generated",
        )
        if single_uri_tokens:
            solution.code = restore_uri_tokens(solution.code, single_uri_tokens)
        finalized = cls._finalize_solution(solution, problem)
        return await cls._verify_and_repair_solution(
            finalized,
            problem,
            started_at=started_at,
            provider=provider,
            request=request,
            response=response,
            db=db,
            user_id=user_id,
        )

    @classmethod
    async def stream_solution(
        cls,
        problem: ProblemRequest,
        provider: Optional[AIProvider] = None,
        request: Optional[Request] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> AsyncIterator[Tuple[str, Dict[str, Any]]]:
        """Streams generation stage updates, raw tokens, and a finalized SolutionResponse payload."""
        if provider is None:
            provider = ProviderManager.get_provider()

        yield ("stage", {"stage": "synthesizing"})
        system_prompt, user_prompt = cls._build_generate_prompts(problem)
        schema_prompt = (
            f"{system_prompt}\n\nYou MUST respond ONLY with a valid JSON object matching this schema:\n"
            f"{SolutionResponse.model_json_schema()}"
        )
        is_free = bool(getattr(getattr(request, "state", None), "ai_is_free_tier", False))
        if request is not None and not is_free and is_tough_problem(problem, action="generate"):
            request.state.ai_heavy_tier = True

        buffer: list[str] = []
        async for chunk in AIGateway.stream_text(
            prompt=user_prompt,
            system_prompt=schema_prompt,
            primary_provider=provider,
            is_free_tier=is_free,
            user_id=user_id,
            request=request,
            db=db,
            feature_name="generate",
            event_name="code_generated",
        ):
            buffer.append(chunk)
            yield ("token", {"token": chunk})

        full_text = "".join(buffer).strip()
        try:
            parsed = parse_structured_response(full_text, SolutionResponse)
            finalized = cls._finalize_solution(parsed, problem)
            yield ("complete", finalized.model_dump())
        except Exception:
            extracted = cls._extract_code(full_text) or full_text
            fallback = SolutionResponse(
                code=extracted,
                language=problem.selected_language,
                explanation="Streamed solution completed.",
                complexity=ComplexityAnalysis(
                    time=ComplexityItem(big_o="O(N)", rationale="Synthesized solution"),
                    space=ComplexityItem(big_o="O(1)", rationale="Auxiliary space"),
                ),
                key_insights=[],
                edge_cases=[],
            )
            finalized = cls._finalize_solution(fallback, problem)
            yield ("complete", finalized.model_dump())

    @classmethod
    def _extract_code(cls, text: str) -> str:
        """Extracts clean source code from markdown code fences or plain text."""
        return extract_code_block(text)

    @classmethod
    async def generate_multifile_solution(
        cls,
        problem: ProblemRequest,
        provider: AIProvider,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> SolutionResponse:
        """
        Universal Sequential Multi-File Completion Pipeline:
        Applies to React, Spring Boot, FastAPI, Node.js, C++, and multi-file projects.
        Processes files in architectural dependency order (Types -> Utils -> Services -> Components -> Apps)
        with shared memory to prevent token truncation, eliminate cross-contamination, and ensure clean builds.
        """
        raw_files = dict(problem.workspace_files or {})
        completed_files: dict[str, str] = {}

        # 1. Detect Primary Language & Framework Conventions
        primary_lang, framework, build_tool = LanguageDetector.detect_project_framework_and_build_tool(list(raw_files.keys()))
        if problem.selected_language and problem.selected_language.lower() not in ("text", "generic"):
            primary_lang = problem.selected_language.lower()

        # 2. Universal Topological Sequence Order with Dependency Analysis
        # Models/Types -> Repositories/Utils -> Services -> Controllers/Components -> Entrypoints/Apps
        from app.services.multifile_resolver import (
            build_shared_project_memory_context,
            classify_workspace_files,
            detect_same_scope_duplicate_types,
            extract_file_scope,
            is_meaningful_context_file,
            sanitize_workspace_filename,
            sort_workspace_files_topologically,
        )
        from app.services.db_uri_policy import (
            classify_db_uri_context,
            extract_stack_facts,
            fix_reversed_mongo_fallback,
            restore_uri_tokens,
            swap_credentialed_uris,
        )
        from app.services.project_indexer.secret_scanner import SecretScanner

        uri_tokens: dict[str, str] = {}
        redacted_raw: dict[str, str] = {}
        for rk, rv in raw_files.items():
            swapped, uri_tokens = swap_credentialed_uris(rv or "", uri_tokens)
            red_v, _ = SecretScanner.scan_and_redact(swapped)
            redacted_raw[rk] = red_v
        stack_facts = extract_stack_facts(raw_files)
        stack_block = (
            "DETECTED STACK & BUILD FACTS:\n" + "\n".join(f"- {f}" for f in stack_facts) + "\n\n"
            if stack_facts
            else ""
        )
        mf_db_ctx = classify_db_uri_context(
            files=redacted_raw,
            statement=problem.problem_statement or "",
            test_cases_context=getattr(problem, "test_cases_context", "") or "",
        )
        db_block = (
            "DATABASE & URI RULES:\n" + "\n".join(f"- {d}" for d in mf_db_ctx["directives"]) + "\n\n"
            if mf_db_ctx["directives"]
            else ""
        )

        sorted_files = sort_workspace_files_topologically(redacted_raw)
        compact_stmt_mf = ConstraintAnalyzer.compact_problem_statement(problem.problem_statement, max_chars=24000)
        mf_tests_ctx = sanitize_untrusted_text(getattr(problem, "test_cases_context", "") or "", max_chars=8000)
        mf_contract = ConstraintAnalyzer.extract_requirement_contract(
            title=problem.title,
            statement=compact_stmt_mf,
            constraints=problem.constraints or "",
            input_format=problem.input_format or "",
            output_format=problem.output_format or "",
            examples=problem.examples,
            test_cases_context=mf_tests_ctx,
            archetype="BACKEND_OOP" if primary_lang not in ConstraintAnalyzer.SQL_LANGUAGES else "SQL",
            language=primary_lang,
        )
        prompt_nonce = secrets.token_hex(4)
        wrapped_statement = wrap_untrusted_prompt_data(
            "PROBLEM STATEMENT", compact_stmt_mf, max_chars=24000, nonce=prompt_nonce
        )
        safe_title = sanitize_untrusted_text(problem.title, max_chars=200)
        course_context = (
            f"ACADEMIC LAB CONTEXT: University Course Module: {sanitize_untrusted_text(problem.course_id, max_chars=100)}\n\n"
            if problem.course_id
            else ""
        )

        # Preserve pre-implemented meaningful read-only sibling files in context from step 0
        # while allowing newly completed files to override starter versions as steps finish.
        context_pool: dict[str, str] = {
            k: v for k, v in redacted_raw.items() if is_meaningful_context_file(v, k)
        }

        classification = classify_workspace_files(
            files=redacted_raw,
            problem_statement=compact_stmt_mf,
            framework=framework,
            ordered_files=sorted_files,
        )
        actionable_filenames = {s["filename"] for s in classification if s["action"] == "MODIFY"}
        framework_desc = f"{framework} ({primary_lang})" if framework != "generic" else primary_lang

        # 4. Process only actionable files sequentially (skip CONFIG / READ_ONLY_PROTECT siblings)
        for fname in sorted_files:
            if fname not in actionable_filenames:
                continue
            if fname in completed_files:
                continue

            orig_code = redacted_raw[fname]
            clean_fname = sanitize_workspace_filename(fname)
            file_lang = LanguageDetector.detect_language(clean_fname)
            if file_lang == "text":
                file_lang = primary_lang

            context_pool.update(completed_files)
            memory_context = build_shared_project_memory_context(
                target_filename=fname,
                completed_files_context=context_pool,
                starter_code=orig_code,
                file_lang=file_lang,
                max_chars=40000,
                compact_threshold=6,
            )

            base_fname = os.path.basename(clean_fname)
            target_class = os.path.splitext(base_fname)[0]

            is_test_file = LanguageDetector.is_test_file(clean_fname)

            fidelity_directives = StarterFidelityEngine.build_fidelity_prompt_directives(
                orig_code,
                language=file_lang,
                filename=fname,
                language_dialect=problem.language_dialect,
                has_sample_cases=bool(problem.examples),
                problem_text=problem.problem_statement or "",
            )

            if is_test_file:
                test_class_match = re.search(r"\b(?:public\s+)?class\s+([A-Za-z0-9_]*Test[A-Za-z0-9_]*)\b", orig_code)
                effective_test_class = test_class_match.group(1) if test_class_match else target_class
                class_rule = f"2. TEST SUITE PRESERVATION: Retain existing test class/suite structure ('{effective_test_class}')."
                role_rule = "3. TEST SUITE IMPLEMENTATION: Complete all test cases, fixtures, and assertions faithfully."
                compile_rule = "4. TEST FRAMEWORK INTEGRITY: Preserve all existing test annotations, imports, and harnesses."
            elif file_lang == "java":
                class_rule = f"2. CLASS NAME INTEGRITY: The class inside '{base_fname}' MUST be named `{target_class}` (JLS §7.6). Never declare another public class."
                role_rule = (
                    f"3. STRICT ROLE & INJECTION FIDELITY: If '{base_fname}' is a Service or Component, declare appropriate framework annotations (@Service, @Component). "
                    f"Always give absolute priority to instructions in the problem statement. "
                    f"If field-level injection is specified (e.g. '@Autowired'), annotate the field directly and do NOT write a constructor manually. "
                    f"If constructor injection is specified, implement constructor injection. Never mix both for the same dependency. "
                    f"NEVER put @RestController or HTTP endpoints in a Service."
                )
                compile_rule = f"4. CRITICAL COMPILE SAFETY: This file compiles in main source (src/main/). NEVER include test framework imports or annotations (@SpringBootTest, MockMvc, @Test, org.junit.*) inside this file."
            elif file_lang in ("csharp", "cs"):
                class_rule = f"2. C# TYPE & NAMESPACE INTEGRITY: Match existing `namespace` conventions and declare public type `{target_class}` (or top-level ASP.NET Core builder setup if completing Program.cs)."
                role_rule = (
                    f"3. ASP.NET CORE DI & ATTRIBUTE FIDELITY: Use constructor injection for `I*Service` interfaces, keep `[ApiController]` / `[Route]` attributes on controllers, keep business logic in Services, and register any newly created services in Program.cs DI."
                )
                compile_rule = "4. CLEAN .NET 8 COMPILATION: Import required namespaces (`using`), match shared Models/DTO properties exactly, and omit placeholder comments."
            elif file_lang in ConstraintAnalyzer.SQL_LANGUAGES:
                class_rule = f"2. SQL SCRIPT CONTRACT: Return pure executable SQL statements for '{base_fname}' terminated with `;`."
                role_rule = "3. SCHEMA & QUERY CONSISTENCY: Match referenced tables, columns, and deterministic ORDER BY ordering from Expected Output."
                compile_rule = "4. CLEAN SQL OUTPUT: Do not emit prose or unrequested markdown outside SQL comments."
            elif file_lang in ("html", "css", "javascript", "typescript"):
                class_rule = f"2. MODULE & DOM CONTRACT: Preserve required HTML element IDs/classes, CSS selectors, or JS/TS exports in '{base_fname}' matching sibling files."
                role_rule = "3. FRONTEND / MODULE CONSISTENCY: Align DOM selectors, API routes, types, and event handlers with shared project files."
                compile_rule = "4. CLEAN RUNTIME EXECUTION: Ensure zero syntax errors, missing imports, or broken references."
            else:
                class_rule = f"2. MODULE CONTRACT: Implement the complete '{base_fname}' module cleanly preserving existing signatures and exports."
                role_rule = "3. ARCHITECTURAL CONSISTENCY: Match shared project symbol names, parameter types, and return shapes."
                compile_rule = "4. CLEAN PRODUCTION CODE: Omit leftover TODO placeholders or test-only code."

            wrapped_orig = wrap_untrusted_prompt_data("EXISTING_FILE", orig_code, max_chars=12000, nonce=prompt_nonce)
            file_prompt = (
                f"You are an expert {framework_desc} engineer.\n\n"
                f"TASK: Complete ONLY the single project file '{sanitize_untrusted_text(fname, max_chars=200)}'.\n\n"
                f"{course_context}"
                f"{stack_block}"
                f"{db_block}"
                f"{mf_contract['prompt_block']}\n\n"
                f"PROBLEM / FEATURE REQUIREMENTS:\n{safe_title}\n{wrapped_statement}\n\n"
                f"SHARED PROJECT CONTEXT (ALREADY RESOLVED FILES):\n{memory_context or 'None'}\n\n"
                f"EXISTING FILE CONTENT FOR '{sanitize_untrusted_text(fname, max_chars=200)}':\n"
                f"```{file_lang}\n{wrapped_orig}\n```\n\n"
                f"STRICT ENGINEERING INSTRUCTIONS:\n"
                f"1. HIGHEST MANDATE — PROBLEM STATEMENT IS THE ABSOLUTE SPECIFICATION: Always give 100% priority to instructions given in the PROBLEM STATEMENT. If any in-code comment, javadoc, or TODO conflicts with the problem statement (e.g. a TODO suggests constructor injection, but the problem statement instructs @Autowired field injection, or vice-versa), the PROBLEM STATEMENT ALWAYS WINS. Disregard any contradictory comment.\n"
                f"2. Fulfill all requirements, missing methods, and valid TODO items in '{fname}' strictly adhering to problem instructions.\n"
                f"3. SYMBOL & NAMESPACE INTEGRITY (NO DUPLICATE DECLARATIONS): NEVER redeclare or copy any class, interface, record, enum, struct, or DTO already listed under GLOBAL PROJECT SYMBOL & NAMESPACE INDEX in SHARED PROJECT CONTEXT — import/reference existing symbols directly.\n"
                f"{class_rule}\n"
                f"{role_rule}\n"
                f"{compile_rule}\n"
                f"{fidelity_directives}\n"
                f"5. Return ONLY the complete, ready-to-run source code for '{fname}'. Do NOT output conversational filler, just the code inside ```{file_lang} ```."
            )

            system_prompt = with_prompt_security_boundary(
                f"You are an expert {framework_desc} engineer.\n"
                "AUTHORITY HIERARCHY (PROBLEM STATEMENT > IN-CODE COMMENTS):\n"
                "1. The PROBLEM STATEMENT is the absolute authoritative technical specification. Always implement what the problem statement requires.\n"
                "2. If any starter code comment, javadoc, or TODO contradicts the problem statement (e.g. a TODO tells you to replace an injection style, but the problem statement instructs @Autowired field injection), YOU MUST OBEY THE PROBLEM STATEMENT AND DISREGARD THE CONFLICTING TODO.\n"
                "3. Output pure, production-grade, compilable source code."
            )

            def _normalize_generated(raw_text: str) -> str:
                c = raw_text.strip()
                if file_lang == "java":
                    if not is_test_file:
                        c = re.sub(r"import\s+org\.junit[^\n]+;\n?", "", c)
                        c = re.sub(r"import\s+org\.springframework\.boot\.test[^\n]+;\n?", "", c)
                        c = StarterFidelityEngine.strip_test_methods(c)
                        c = re.sub(r"@(?:SpringBootTest|WebMvcTest|AutoConfigureMockMvc)\b[^\n]*\n?", "", c)
                    c = re.sub(
                        r"(@Autowired\s*\n?\s*private)\s+final\s+([A-Za-z0-9_<>]+)\s+([A-Za-z0-9_]+);",
                        r"\1 \2 \3;",
                        c,
                    )
                return StarterFidelityEngine.enforce_harness_fidelity(
                    c,
                    orig_code,
                    language=file_lang,
                    target_filename=fname if not is_test_file else None,
                )

            try:
                res = await AIGateway.execute_text(
                    prompt=file_prompt,
                    system_prompt=system_prompt,
                    primary_provider=provider,
                    is_free_tier=bool(getattr(getattr(request, "state", None), "ai_is_free_tier", False)),
                    user_id=user_id,
                    request=request,
                    response=response,
                    db=db,
                    feature_name="autopilot",
                    event_name="code_generated",
                )
                extracted_code = cls._extract_code(res)
                if extracted_code and len(extracted_code.strip()) > 20:
                    code = _normalize_generated(extracted_code)
                    scope_str = extract_file_scope(code, file_lang) or extract_file_scope(orig_code, file_lang)
                    ast_issues = VerificationHarness.verify_ast_syntax(code, file_lang, filename=base_fname, starter_code=orig_code)
                    ast_issues.extend(
                        VerificationHarness.verify_explicit_http_contracts(
                            code,
                            filename=base_fname,
                            language=file_lang,
                            problem_text=compact_stmt_mf,
                            test_cases_context=mf_tests_ctx,
                        )
                    )
                    collisions = detect_same_scope_duplicate_types(code, fname, scope_str, file_lang, context_pool)
                    if (ast_issues or collisions) and getattr(provider, "provider_name", "") != "mock":
                        issues_desc = "\n".join(ast_issues[:3]) + (
                            "\nDuplicate types already owned by sibling files (remove duplicate declarations): "
                            + ", ".join(f"{s} (in {o})" for s, o in collisions[:6])
                            if collisions
                            else ""
                        )
                        try:
                            rep_raw = await AIGateway.execute_text(
                                prompt=(
                                    f"Repair ONLY the syntax/duplicate-symbol issues in '{fname}' ({file_lang}):\n{issues_desc}\n\n"
                                    f"SHARED PROJECT CONTEXT:\n{memory_context[:16000] or 'None'}\n\n"
                                    f"CURRENT CODE:\n```{file_lang}\n{code[:20000]}\n```\nReturn ONLY the complete repaired file inside ```{file_lang} ```."
                                ),
                                system_prompt=with_prompt_security_boundary("You are a compiler repair engineer. Output pure fixed code."),
                                primary_provider=provider,
                                is_free_tier=bool(getattr(getattr(request, "state", None), "ai_is_free_tier", False)),
                                user_id=user_id,
                                request=request,
                                response=response,
                                db=db,
                                feature_name="autopilot",
                                event_name="code_repaired",
                            )
                            rep_ext = cls._extract_code(rep_raw)
                            if rep_ext and len(rep_ext.strip()) > 20:
                                rep_cand = _normalize_generated(rep_ext)
                                if (
                                    len(VerificationHarness.verify_ast_syntax(rep_cand, file_lang, filename=base_fname, starter_code=orig_code))
                                    + len(detect_same_scope_duplicate_types(rep_cand, fname, scope_str, file_lang, context_pool))
                                    < len(ast_issues) + len(collisions)
                                ):
                                    code = rep_cand
                        except Exception:
                            pass
                    completed_files[fname] = code
                else:
                    completed_files[fname] = orig_code
            except Exception as err:
                logger.warning(f"Error completing file '{fname}': {err}. Keeping original code.")
                completed_files[fname] = orig_code

        for fname, fcode in list(completed_files.items()):
            completed_files[fname] = restore_uri_tokens(fix_reversed_mongo_fallback(fcode), uri_tokens)

        # Primary completed file selection
        primary_code = next(
            (
                fcode
                for pref in ("Service", "App", "Component", "Controller", "main", "index")
                for fname, fcode in completed_files.items()
                if pref.lower() in fname.lower()
            ),
            list(completed_files.values())[0] if completed_files else "",
        )

        ws_list = [WorkspaceFile(filename=k, code=v) for k, v in completed_files.items()]
        mf_warnings = list(mf_db_ctx["warnings"])

        return SolutionResponse(
            success=True,
            problem_summary=f"{framework.capitalize() if framework else 'Project'}: {safe_title}",
            algorithm=f"{framework.capitalize()} Layered Architecture & Component Composition",
            data_structures=["Modular Components", "Service Layer", "DTO / Model State"],
            code=primary_code,
            workspace_files=ws_list,
            language=primary_lang,
            complexity=ComplexityAnalysis(
                time=ComplexityItem(notation="O(1)", explanation="Component lifecycle and state operations run in standard time"),
                space=ComplexityItem(notation="O(N)", explanation="Application state and data structures scale linearly with entities")
            ),
            warnings=mf_warnings,
            explanation=f"Completed multi-file {framework_desc} project sequentially with shared context, fulfilling all requirements.",
        )

    @classmethod
    async def optimize_solution(
        cls,
        request: OptimizationRequest,
        provider: Optional[AIProvider] = None,
        http_request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> OptimizationResponse:
        if provider is None:
            provider = ProviderManager.get_provider()

        problem = request.problem
        safe_title = sanitize_untrusted_text(problem.title, max_chars=200)
        safe_statement = sanitize_untrusted_text(problem.problem_statement, max_chars=20000)
        safe_constraints = sanitize_untrusted_text(problem.constraints or "Standard bounds", max_chars=5000)
        safe_code = sanitize_untrusted_text(request.existing_code, max_chars=30000)

        prompt_nonce = secrets.token_hex(4)
        wrapped_statement = wrap_untrusted_prompt_data(
            "PROBLEM STATEMENT", problem.problem_statement, max_chars=20000, nonce=prompt_nonce
        )
        wrapped_code = wrap_untrusted_prompt_data(
            "EXISTING_CODE", request.existing_code, max_chars=30000, nonce=prompt_nonce
        )

        system_prompt = with_prompt_security_boundary(
            load_prompt_template(
                "optimize.txt",
                fallback="You are a systems optimization expert. Refactor and optimize this code, returning pure JSON.",
            )
        )

        preservation_rules = cls._build_harness_preservation_rules(
            request.existing_code,
            request.current_language,
            target_filename=problem.target_filename,
            language_dialect=problem.language_dialect,
        )

        user_prompt = (
            f"Optimize and refactor this solution code for maximum performance:\n\n"
            f"PROBLEM: {safe_title}\n"
            f"LANGUAGE: {request.current_language}\n"
            f"CONSTRAINTS: {safe_constraints}\n\n"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"EXISTING STUDENT CODE:\n```{request.current_language}\n{wrapped_code}\n```\n\n"
            f"Analyze bottlenecks (e.g. slow I/O, quadratic loops, unnecessary dynamic allocations). "
            f"{preservation_rules}\n"
            f"Provide improved source code in {request.current_language} and pure JSON matching OptimizationResponse."
        )

        is_free = bool(getattr(getattr(http_request, "state", None), "ai_is_free_tier", False))
        if http_request is not None and not is_free and is_tough_problem(problem, action="optimize"):
            http_request.state.ai_heavy_tier = True

        optimization: OptimizationResponse = await AIGateway.execute_structured(
            prompt=user_prompt,
            response_schema=OptimizationResponse,
            system_prompt=system_prompt,
            primary_provider=provider,
            is_free_tier=is_free,
            user_id=user_id,
            request=http_request,
            response=response,
            db=db,
            feature_name="optimize",
            event_name="code_optimized",
        )

        optimization.improved_code = strip_wrapped_code_fence(optimization.improved_code)
        optimization.improved_code = StarterFidelityEngine.enforce_harness_fidelity(
            optimization.improved_code,
            request.existing_code,
            language=request.current_language,
            target_filename=problem.target_filename,
        )

        # Standardize complexities
        optimization.original_complexity = ComplexityAnalyzer.validate_complexity(optimization.original_complexity)
        optimization.optimized_complexity = ComplexityAnalyzer.validate_complexity(optimization.optimized_complexity)

        return optimization

    @classmethod
    async def diagnose_and_fix_solution(
        cls,
        request: SolutionFixRequest,
        provider: Optional[AIProvider] = None,
        http_request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> SolutionFixResponse:
        """
        Diagnoses compilation errors, runtime exceptions, or wrong answer bugs
        and returns a structured minimal patch and explanation.
        """
        if provider is None:
            provider = ProviderManager.get_provider()

        problem = request.problem
        compact_fix_stmt = ConstraintAnalyzer.compact_problem_statement(problem.problem_statement, max_chars=24000)
        safe_title = sanitize_untrusted_text(problem.title, max_chars=200)
        safe_statement = sanitize_untrusted_text(compact_fix_stmt, max_chars=24000)
        safe_constraints = sanitize_untrusted_text(problem.constraints or "Standard bounds", max_chars=5000)
        safe_tests_ctx = sanitize_untrusted_text(getattr(problem, "test_cases_context", "") or "", max_chars=6000)
        safe_code = sanitize_untrusted_text(request.current_code, max_chars=30000)
        safe_error = sanitize_untrusted_text(request.error_message, max_chars=10000)
        safe_test = sanitize_untrusted_text(request.test_case or "N/A", max_chars=5000)
        safe_expected = sanitize_untrusted_text(request.expected_output or "N/A", max_chars=5000)
        safe_actual = sanitize_untrusted_text(request.actual_output or "N/A", max_chars=5000)

        prompt_nonce = secrets.token_hex(4)
        wrapped_statement = wrap_untrusted_prompt_data(
            "PROBLEM STATEMENT", compact_fix_stmt, max_chars=24000, nonce=prompt_nonce
        )
        wrapped_code = wrap_untrusted_prompt_data(
            "CURRENT_CODE", request.current_code, max_chars=30000, nonce=prompt_nonce
        )
        wrapped_error = wrap_untrusted_prompt_data(
            "ERROR_REPORT", request.error_message, max_chars=10000, nonce=prompt_nonce
        )

        system_prompt = with_prompt_security_boundary(
            load_prompt_template(
                "fix.txt",
                fallback=(
                    "You are an expert competitive programming tutor and software debugger. "
                    "Analyze the student's code error or failure, diagnose the precise root cause, "
                    "and propose a minimally invasive, correct patch preserving the student's code structure. "
                    "Output strictly valid JSON conforming to the SolutionFixResponse schema."
                ),
            )
        )

        fix_preservation_rules = cls._build_harness_preservation_rules(
            request.current_code,
            request.selected_language,
            target_filename=problem.target_filename,
            language_dialect=problem.language_dialect,
        )

        user_prompt = (
            f"Diagnose and fix the following programming error:\n\n"
            f"PROBLEM: {safe_title}\n"
            f"LANGUAGE: {request.selected_language}\n"
            f"CONSTRAINTS: {safe_constraints}\n"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"STUDENT'S CURRENT CODE:\n```{request.selected_language}\n{wrapped_code}\n```\n\n"
            f"ERROR / FAILURE REPORT:\n{wrapped_error}\n\n"
            f"TEST CASE INPUT: {safe_test}\n"
            f"EXPECTED OUTPUT: {safe_expected}\n"
            f"ACTUAL OUTPUT: {safe_actual}\n"
            + (f"VISIBLE TEST ASSERTIONS:\n{safe_tests_ctx}\n" if safe_tests_ctx else "")
            + f"\nDEBUGGING DIRECTIVES:\n"
            f"1. Categorize the error (e.g. COMPILATION_ERROR, LOGICAL_ERROR, INDEX_OUT_OF_BOUNDS, INTEGER_OVERFLOW, TIME_LIMIT_EXCEEDED, HTTP_CONTRACT_MISMATCH).\n"
            f"2. Provide a concise, clear explanation of the bug.\n"
            f"3. Produce the corrected source code in {request.selected_language} obeying ALL problem requirements, constraints, HTTP status codes (e.g. 200 vs 204, 401 vs 403), and test expectations.\n"
            f"4. Preserve the student's existing comments verbatim, original variable names, algorithmic structure, and class/function skeletons (never add `main()` or uncomment commented structs on partial templates).\n"
            f"5. List the discrete changes made and any potential side effects.{fix_preservation_rules}\n"
            f"Return pure JSON adhering to the SolutionFixResponse schema."
        )

        is_free = bool(getattr(getattr(http_request, "state", None), "ai_is_free_tier", False))
        if http_request is not None and not is_free and is_tough_problem(problem, action="fix", error_context=request.error_message):
            http_request.state.ai_heavy_tier = True

        fix_response: SolutionFixResponse = await AIGateway.execute_structured(
            prompt=user_prompt,
            response_schema=SolutionFixResponse,
            system_prompt=system_prompt,
            primary_provider=provider,
            is_free_tier=is_free,
            user_id=user_id,
            request=http_request,
            response=response,
            db=db,
            feature_name="fix",
            event_name="code_debugged",
        )

        fix_response.fixed_code = strip_wrapped_code_fence(fix_response.fixed_code)
        fix_response.fixed_code = StarterFidelityEngine.enforce_harness_fidelity(
            fix_response.fixed_code,
            request.current_code,
            language=request.selected_language,
            target_filename=problem.target_filename,
        )

        return fix_response

