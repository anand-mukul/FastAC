"""Transactional email via Resend HTTP API (preferred) or generic SMTP."""

import asyncio
from email.message import EmailMessage
import hashlib
from html import escape
import random
import smtplib
import ssl
from typing import Dict, List, Optional, Tuple
from urllib.parse import urlencode
import uuid

import httpx

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger("fastac.notifications")
_sent_notifications: List[Tuple[str, str, str]] = []

RESEND_EMAILS_URL = "https://api.resend.com/emails"
_MAX_ATTEMPTS = 3
_MAX_RETRY_DELAY = 5.0


class NotificationService:
    @classmethod
    def get_sent_notifications(cls) -> List[Tuple[str, str, str]]:
        return list(_sent_notifications)

    @classmethod
    def clear_sent_notifications(cls) -> None:
        _sent_notifications.clear()

    @staticmethod
    def _retry_delay(attempt: int, retry_after: Optional[str] = None) -> float:
        if retry_after:
            try:
                return min(_MAX_RETRY_DELAY, max(0.0, float(retry_after)))
            except ValueError:
                pass
        base = 0.5 * (2 ** (attempt - 1))
        return min(_MAX_RETRY_DELAY, base + random.uniform(0.0, 0.25))

    @classmethod
    async def _dispatch_resend(cls, payload: Dict[str, object], idempotency_key: str) -> bool:
        api_key = settings.effective_resend_api_key
        if not api_key or not payload.get("from"):
            logger.error("Resend credentials missing")
            return False

        headers = {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Idempotency-Key": idempotency_key[:256],
        }
        timeout = httpx.Timeout(10.0, connect=5.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            for attempt in range(1, _MAX_ATTEMPTS + 1):
                try:
                    resp = await client.post(RESEND_EMAILS_URL, json=payload, headers=headers)
                except httpx.TransportError as exc:
                    logger.warning("Resend network error on attempt %d (%s)", attempt, type(exc).__name__)
                    if attempt == _MAX_ATTEMPTS:
                        return False
                    await asyncio.sleep(cls._retry_delay(attempt))
                    continue

                if 200 <= resp.status_code < 300:
                    email_id = None
                    try:
                        email_id = resp.json().get("id")
                    except ValueError:
                        pass
                    logger.info("Email accepted by Resend (id=%s)", email_id or "unknown")
                    return True

                retryable = resp.status_code == 429 or resp.status_code >= 500
                if resp.status_code == 409:
                    try:
                        retryable = resp.json().get("name") == "concurrent_idempotent_requests"
                    except ValueError:
                        retryable = False

                if not retryable or attempt == _MAX_ATTEMPTS:
                    # Never log response body, recipient, or auth header.
                    logger.error("Resend delivery failed (status=%d)", resp.status_code)
                    return False

                logger.warning("Resend transient failure on attempt %d (status=%d)", attempt, resp.status_code)
                await asyncio.sleep(cls._retry_delay(attempt, resp.headers.get("retry-after")))
        return False

    @staticmethod
    def _dispatch_smtp_sync(message: EmailMessage) -> bool:
        host = settings.SMTP_HOST
        port = settings.SMTP_PORT or 465
        context = ssl.create_default_context()
        try:
            implicit_tls = port in (465, 2465)
            client = (smtplib.SMTP_SSL(host, port, timeout=15, context=context)
                      if implicit_tls else smtplib.SMTP(host, port, timeout=15))
            with client:
                if not implicit_tls:
                    client.starttls(context=context)
                client.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
                client.send_message(message)
        except (OSError, smtplib.SMTPException, ValueError) as exc:
            # SMTP errors can include recipients and message contents.
            logger.error("Email delivery failed (%s)", type(exc).__name__)
            return False
        logger.info("Email accepted by SMTP server")
        return True

    @classmethod
    async def send_email(
        cls,
        to_email: str,
        subject: str,
        body: str,
        html_body: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> bool:
        if settings.ENVIRONMENT == "test":
            _sent_notifications.append((to_email, subject, body))
            return True

        provider = settings.EMAIL_PROVIDER.strip().lower()
        sender = settings.effective_email_from
        if provider == "resend":
            payload: Dict[str, object] = {
                "from": sender,
                "to": [to_email],
                "subject": subject,
                "text": body,
            }
            if html_body:
                payload["html"] = html_body
            return await cls._dispatch_resend(payload, idempotency_key or str(uuid.uuid4()))

        if provider == "smtp" and all((settings.SMTP_HOST, settings.SMTP_USER, settings.SMTP_PASSWORD, sender)):
            message = EmailMessage()
            message["Subject"] = subject
            message["From"] = sender
            message["To"] = to_email
            message.set_content(body)
            if html_body:
                message.add_alternative(html_body, subtype="html")
            return await asyncio.to_thread(cls._dispatch_smtp_sync, message)

        logger.error("No email transport configured")
        return False

    @classmethod
    async def _send_action(cls, email: str, token: str, *, reset: bool) -> bool:
        path = "reset-password" if reset else "verify-email"
        link = f"{settings.FRONTEND_URL.rstrip('/')}/{path}#{urlencode({'token': token})}"
        title = "Reset your password" if reset else "Verify your email"
        instruction = ("Choose a new password for your FastAC account."
                       if reset else "Confirm your email address before signing in to FastAC.")
        hours = (settings.PASSWORD_RESET_TOKEN_EXPIRE_HOURS if reset
                 else settings.EMAIL_VERIFICATION_TOKEN_EXPIRE_HOURS)
        expiry = f"This link expires in {hours} hour{'s' if hours != 1 else ''}."
        label = "Reset Token" if reset else "Verification Token"
        caution = "If you did not request this, ignore this email. Never share this code."
        text = (f"{instruction}\n\n{title}: {link}\n{expiry}\n\n"
                f"Alternatively, paste this code into FastAC.\n{label}: {token}\n\n{caution}")
        html = f"""<!doctype html>
<html lang="en"><body style="margin:0;background:#f5f7f8;color:#172629;font:16px/1.55 Arial,sans-serif;padding:24px">
<main style="max-width:480px;background:#fff;border:1px solid #dbe2e4;border-radius:8px;margin:auto;padding:28px">
<strong style="font-size:19px">FastAC</strong>
<h1 style="font-size:24px;margin:26px 0 8px">{title}</h1>
<p>{instruction} {expiry}</p>
<p style="margin:24px 0"><a href="{escape(link)}" style="display:inline-block;color:#fff;background:#00675f;padding:12px 20px;border-radius:6px;text-decoration:none">{title}</a></p>
<p style="color:#506166">Or paste this code into FastAC</p>
<code style="display:block;word-break:break-all;background:#f5f7f8;padding:12px">{escape(token)}</code>
<p style="font-size:14px;color:#506166;margin:28px 0 0">{caution}</p>
</main></body></html>"""
        digest = hashlib.sha256(token.encode("utf-8")).hexdigest()[:32]
        return await cls.send_email(
            email,
            f"{title} for FastAC",
            text,
            html_body=html,
            idempotency_key=f"{path}/{digest}",
        )

    @classmethod
    async def send_verification_email(cls, to_email: str, token: str) -> bool:
        return await cls._send_action(to_email, token, reset=False)

    @classmethod
    async def send_password_reset_email(cls, to_email: str, token: str) -> bool:
        return await cls._send_action(to_email, token, reset=True)

    @classmethod
    async def send_security_alert(cls, to_email: str, event_type: str, details: str) -> bool:
        text = (f"Security activity on your FastAC account\n\n{event_type}\n{details}\n\n"
                "If you do not recognize this activity, sign in and revoke your sessions.")
        return await cls.send_email(to_email, "FastAC security alert", text)
