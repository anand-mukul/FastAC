"""
FastAC — Problem Analyzer Service
Orchestrates problem comprehension, constraint evaluation, and pedagogical explanations.
"""

import secrets
from pathlib import Path
from typing import Optional
from fastapi import Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from app.ai.provider import AIProvider
from app.ai.provider_manager import ProviderManager
from app.ai.router import is_tough_problem
from app.services.ai_gateway.gateway import AIGateway
from app.core.security import (
    sanitize_untrusted_text,
    with_prompt_security_boundary,
    wrap_untrusted_prompt_data,
)
from app.schemas.problem import ProblemRequest
from app.schemas.analysis import ProblemAnalysis, ProblemExplanation
from app.services.constraint_analyzer import ConstraintAnalyzer
from app.services.algorithm_planner import AlgorithmPlanner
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


class ProblemAnalyzerService:
    """
    Coordinates problem analysis and student-friendly explanation generation.
    """

    @classmethod
    async def analyze_problem(
        cls,
        problem: ProblemRequest,
        provider: Optional[AIProvider] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> ProblemAnalysis:
        if provider is None:
            provider = ProviderManager.get_provider()

        # Sanitize untrusted input fields to neutralize prompt injection
        safe_title = sanitize_untrusted_text(problem.title, max_chars=200)
        safe_statement = sanitize_untrusted_text(problem.problem_statement, max_chars=20000)
        safe_constraints = sanitize_untrusted_text(problem.constraints or "Not explicitly specified", max_chars=5000)
        safe_input_fmt = sanitize_untrusted_text(problem.input_format or "Not specified", max_chars=5000)
        safe_output_fmt = sanitize_untrusted_text(problem.output_format or "Not specified", max_chars=5000)
        course_context = (
            f"ACADEMIC LAB CONTEXT: University Course Module: {sanitize_untrusted_text(problem.course_id, max_chars=100)}\n"
            if problem.course_id
            else ""
        )

        # Pre-compute computational feasibility bounds
        budget = ConstraintAnalyzer.evaluate_constraints(safe_constraints)
        plan = AlgorithmPlanner.plan_algorithm(safe_statement, safe_constraints)

        prompt_nonce = secrets.token_hex(4)
        wrapped_statement = wrap_untrusted_prompt_data(
            "PROBLEM STATEMENT", problem.problem_statement, max_chars=20000, nonce=prompt_nonce
        )

        system_prompt = with_prompt_security_boundary(
            load_prompt_template(
                "analyze.txt",
                fallback="You are a competitive programming expert. Analyze the problem and return a structured JSON response.",
            )
        )

        user_prompt = (
            f"Analyze this competitive programming problem:\n\n"
            f"TITLE: {safe_title}\n"
            f"PLATFORM: {problem.platform or 'CodeChef'}\n"
            f"{course_context}"
            f"TARGET LANGUAGE: {problem.selected_language}\n\n"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"INPUT FORMAT:\n{safe_input_fmt}\n\n"
            f"OUTPUT FORMAT:\n{safe_output_fmt}\n\n"
            f"CONSTRAINTS:\n{safe_constraints}\n\n"
            f"PRECOMPUTED BUDGET GUIDELINES:\n"
            f"- Recommended Feasible Complexity: {budget['recommended_complexity']}\n"
            f"- Rationale: {budget['rationale']}\n"
            f"- Candidate Algorithm Families: {', '.join(plan['candidate_families'])}\n\n"
            f"Provide your complete analysis in pure JSON matching the ProblemAnalysis schema."
        )

        is_free = bool(getattr(getattr(request, "state", None), "ai_is_free_tier", False))
        if request is not None and not is_free and is_tough_problem(problem, action="analyze"):
            request.state.ai_heavy_tier = True

        return await AIGateway.execute_structured(
            prompt=user_prompt,
            response_schema=ProblemAnalysis,
            system_prompt=system_prompt,
            primary_provider=provider,
            is_free_tier=is_free,
            user_id=user_id,
            request=request,
            response=response,
            db=db,
            feature_name="analyze",
            event_name="code_analyzed",
        )

    @classmethod
    async def explain_problem(
        cls,
        problem: ProblemRequest,
        provider: Optional[AIProvider] = None,
        request: Optional[Request] = None,
        response: Optional[Response] = None,
        db: Optional[AsyncSession] = None,
        user_id: Optional[str] = None,
    ) -> ProblemExplanation:
        if provider is None:
            provider = ProviderManager.get_provider()

        safe_title = sanitize_untrusted_text(problem.title, max_chars=200)
        safe_statement = sanitize_untrusted_text(problem.problem_statement, max_chars=20000)
        course_context = (
            f"ACADEMIC LAB CONTEXT: University Course Module: {sanitize_untrusted_text(problem.course_id, max_chars=100)}\n\n"
            if problem.course_id
            else ""
        )
        examples_text = ""
        for i, eg in enumerate(problem.examples, 1):
            examples_text += f"Example {i}:\nInput: {eg.input}\nOutput: {eg.output}\n"

        prompt_nonce = secrets.token_hex(4)
        wrapped_statement = wrap_untrusted_prompt_data(
            "PROBLEM STATEMENT", problem.problem_statement, max_chars=20000, nonce=prompt_nonce
        )

        system_prompt = with_prompt_security_boundary(
            load_prompt_template(
                "explain.txt",
                fallback="You are a computer science educator. Explain the problem simply and output structured JSON.",
            )
        )

        user_prompt = (
            f"Explain this coding problem to a student in simple, clear terms:\n\n"
            f"PROBLEM TITLE: {safe_title}\n\n"
            f"{course_context}"
            f"PROBLEM STATEMENT:\n{wrapped_statement}\n\n"
            f"INPUT FORMAT: {problem.input_format or 'Standard input'}\n"
            f"OUTPUT FORMAT: {problem.output_format or 'Standard output'}\n\n"
            f"SAMPLE EXAMPLES:\n{examples_text or 'None supplied'}\n\n"
            f"Output pure JSON matching the ProblemExplanation schema."
        )

        is_free = bool(getattr(getattr(request, "state", None), "ai_is_free_tier", False))
        if request is not None and not is_free and is_tough_problem(problem, action="analyze"):
            request.state.ai_heavy_tier = True

        return await AIGateway.execute_structured(
            prompt=user_prompt,
            response_schema=ProblemExplanation,
            system_prompt=system_prompt,
            primary_provider=provider,
            is_free_tier=is_free,
            user_id=user_id,
            request=request,
            response=response,
            db=db,
            feature_name="explain",
            event_name="code_explained",
        )

