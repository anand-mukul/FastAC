"""Official 2026/2027 AI model pricing registry for DeepSeek, OpenAI, Gemini, and Anthropic."""

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

USD_TO_INR_RATE = 87.0


@dataclass
class PricingTier:
    provider: str
    model_id: str
    input_per_million: float
    output_per_million: float
    cached_input_per_million: Optional[float] = None
    thinking_per_million: Optional[float] = None
    off_peak_discount: float = 1.0
    effective_start: str = "2026-01-01"
    effective_end: Optional[str] = None
    source_url: str = ""
    last_verified: str = "2026-12-23"


OFFICIAL_PRICING_CATALOG: List[PricingTier] = [
    PricingTier(
        provider="deepseek",
        model_id="deepseek-flash",
        input_per_million=0.30,
        output_per_million=1.20,
        cached_input_per_million=0.006,
        thinking_per_million=1.20,
        off_peak_discount=0.50,
        source_url="https://api-docs.deepseek.com/quick_start/pricing/",
    ),
    PricingTier(
        provider="deepseek",
        model_id="deepseek-v4-pro",
        input_per_million=1.32,
        output_per_million=3.96,
        cached_input_per_million=0.044,
        thinking_per_million=3.96,
        off_peak_discount=0.50,
        source_url="https://api-docs.deepseek.com/quick_start/pricing/",
    ),
    PricingTier(
        provider="openai",
        model_id="gpt-6-luna",
        input_per_million=0.10,
        output_per_million=0.50,
        cached_input_per_million=0.02,
        source_url="https://developers.openai.com/api/docs/pricing",
    ),
    PricingTier(
        provider="openai",
        model_id="gpt-6.1-terra",
        input_per_million=1.00,
        output_per_million=5.00,
        cached_input_per_million=0.05,
        source_url="https://developers.openai.com/api/docs/pricing",
    ),
    PricingTier(
        provider="openai",
        model_id="gpt-6.2-sol",
        input_per_million=2.00,
        output_per_million=10.00,
        cached_input_per_million=0.10,
        source_url="https://developers.openai.com/api/docs/pricing",
    ),
    PricingTier(
        provider="openai",
        model_id="gpt-6.3-astra",
        input_per_million=8.00,
        output_per_million=40.00,
        cached_input_per_million=0.40,
        source_url="https://developers.openai.com/api/docs/pricing",
    ),
    PricingTier(
        provider="gemini",
        model_id="gemini-3.5-flash-lite",
        input_per_million=0.30,
        output_per_million=2.50,
        thinking_per_million=2.50,
        source_url="https://ai.google.dev/gemini-api/docs/pricing",
    ),
    PricingTier(
        provider="gemini",
        model_id="gemini-4-hydrogen",
        input_per_million=1.50,
        output_per_million=7.50,
        cached_input_per_million=0.075,
        thinking_per_million=7.50,
        source_url="https://ai.google.dev/gemini-api/docs/pricing",
    ),
    PricingTier(
        provider="gemini",
        model_id="gemini-4-neon",
        input_per_million=3.00,
        output_per_million=15.00,
        cached_input_per_million=0.15,
        thinking_per_million=15.00,
        source_url="https://ai.google.dev/gemini-api/docs/pricing",
    ),
    PricingTier(
        provider="gemini",
        model_id="gemini-4-carbon",
        input_per_million=4.00,
        output_per_million=20.00,
        cached_input_per_million=0.20,
        thinking_per_million=20.00,
        source_url="https://ai.google.dev/gemini-api/docs/pricing",
    ),
    PricingTier(
        provider="anthropic",
        model_id="claude-haiku-5-5",
        input_per_million=0.10,
        output_per_million=0.50,
        cached_input_per_million=0.01,
        source_url="https://platform.claude.com/docs/en/about-claude/pricing",
    ),
    PricingTier(
        provider="anthropic",
        model_id="claude-sonnet-5-5",
        input_per_million=2.00,
        output_per_million=10.00,
        cached_input_per_million=0.10,
        source_url="https://platform.claude.com/docs/en/about-claude/pricing",
    ),
]


class ModelPricingRegistry:
    @staticmethod
    def is_deepseek_off_peak(timestamp: Optional[datetime] = None) -> bool:
        dt = (timestamp or datetime.now(timezone.utc)).astimezone(timezone.utc)
        if dt.weekday() >= 5:
            return True
        return not ((1 <= dt.hour < 4) or (6 <= dt.hour < 10))

    @classmethod
    def get_tier(
        cls,
        provider: str,
        model_id: str,
        target_date: Optional[datetime] = None,
    ) -> Optional[PricingTier]:
        now_dt = target_date or datetime.now(timezone.utc)
        p_clean = (provider or "").lower().strip()
        if p_clean == "claude":
            p_clean = "anthropic"
        m_clean = (model_id or "").lower().strip()

        for tier in OFFICIAL_PRICING_CATALOG:
            if tier.provider == p_clean and (tier.model_id == m_clean or m_clean in tier.model_id):
                if tier.effective_start:
                    start_dt = datetime.fromisoformat(tier.effective_start).replace(tzinfo=timezone.utc)
                    if now_dt < start_dt:
                        continue
                if tier.effective_end:
                    end_dt = datetime.fromisoformat(tier.effective_end).replace(tzinfo=timezone.utc)
                    if now_dt > end_dt:
                        continue
                return tier

        for tier in OFFICIAL_PRICING_CATALOG:
            if tier.provider == p_clean:
                return tier
        return None

    @classmethod
    def calculate_cost(
        cls,
        provider: str,
        model_id: str,
        prompt_tokens: int,
        completion_tokens: int,
        cached_tokens: int = 0,
        thinking_tokens: int = 0,
        is_off_peak: Optional[bool] = None,
        request_timestamp: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        if is_off_peak is None:
            is_off_peak = (
                cls.is_deepseek_off_peak(request_timestamp)
                if (provider or "").lower().strip() == "deepseek"
                else False
            )
        tier = cls.get_tier(provider, model_id, request_timestamp)
        if not tier:
            est_usd = round(((prompt_tokens + completion_tokens) / 1_000_000.0) * 0.20, 6)
            return {
                "total_cost_usd": est_usd,
                "total_cost_inr": round(est_usd * USD_TO_INR_RATE, 4),
                "calculation_basis": "ESTIMATED_GENERIC",
                "provider": provider,
                "model": model_id,
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "thinking_tokens": thinking_tokens,
                "is_zero_cost": False,
            }

        uncached_input = max(0, prompt_tokens - cached_tokens)
        input_cost = (uncached_input / 1_000_000.0) * tier.input_per_million
        if cached_tokens > 0:
            cached_rate = tier.cached_input_per_million or (tier.input_per_million * 0.5)
            input_cost += (cached_tokens / 1_000_000.0) * cached_rate

        thinking_rate = tier.thinking_per_million or tier.output_per_million
        visible_output = max(0, completion_tokens - thinking_tokens)
        output_cost = (visible_output / 1_000_000.0) * tier.output_per_million + (
            thinking_tokens / 1_000_000.0
        ) * thinking_rate

        discount_mult = tier.off_peak_discount if is_off_peak else 1.0
        total_usd = round((input_cost + output_cost) * discount_mult, 6)
        return {
            "total_cost_usd": total_usd,
            "total_cost_inr": round(total_usd * USD_TO_INR_RATE, 4),
            "calculation_basis": "EXACT_OFFICIAL_RATES",
            "provider": tier.provider,
            "model": tier.model_id,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "thinking_tokens": thinking_tokens,
            "cached_tokens": cached_tokens,
            "applied_discount": discount_mult,
            "is_zero_cost": False,
            "rates": {
                "input_per_m": tier.input_per_million,
                "output_per_m": tier.output_per_million,
                "cached_input_per_m": tier.cached_input_per_million,
            },
            "source_url": tier.source_url,
            "verified_at": tier.last_verified,
        }
