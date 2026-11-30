"""Audit log: security-relevant events go to a structured logger so
login failures, lockouts, token reuse and rate limits are visible in
server logs instead of silent. No secrets are ever logged."""
import logging

logger = logging.getLogger("devatlas.audit")


def log(event: str, user_id: int | None = None, ip: str | None = None,
        email: str | None = None, detail: str | None = None) -> None:
    parts = [f"event={event}"]
    if user_id is not None:
        parts.append(f"user_id={user_id}")
    if ip is not None:
        parts.append(f"ip={ip}")
    if email is not None:
        parts.append(f"email={email}")
    if detail is not None:
        parts.append(f"detail={detail}")
    logger.info(" ".join(parts))
