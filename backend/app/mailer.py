"""Mailer: Resend when RESEND_API_KEY is set, else a dev outbox log.

In local dev (no key) every mail is appended to backend/dev_outbox.log
with its full body — the verification code is readable there for
testing and for the owner seed. In production the key comes from the
environment only; a failed send returns False and the caller decides
what to tell the user (never leaking whether the account exists).
"""
import httpx

from .config import MAIL_DEV_OUTBOX, MAIL_FROM, RESEND_API_KEY
from .localtime import utcnow_naive

RESEND_URL = "https://api.resend.com/emails"


def _send_via_resend(to: str, subject: str, text: str) -> bool:
    try:
        resp = httpx.post(
            RESEND_URL,
            headers={"Authorization": f"Bearer {RESEND_API_KEY}",
                     "Content-Type": "application/json"},
            json={"from": MAIL_FROM, "to": [to], "subject": subject,
                  "text": text},
            timeout=15,
        )
        return resp.status_code in (200, 201, 202)
    except Exception:
        return False


def _send_via_outbox(to: str, subject: str, text: str) -> bool:
    try:
        with open(MAIL_DEV_OUTBOX, "a", encoding="utf-8") as f:
            f.write(f"{utcnow_naive().isoformat()} | to={to} | "
                    f"subject={subject} | {text}\n")
        return True
    except Exception:
        return False


def _send(to: str, subject: str, text: str) -> bool:
    if RESEND_API_KEY:
        return _send_via_resend(to, subject, text)
    return _send_via_outbox(to, subject, text)


def send_verification_code(email: str, code: str) -> bool:
    return _send(
        email,
        "DevAtlas — your verification code",
        f"Your DevAtlas verification code is: {code}\n"
        f"It expires in 15 minutes. If you did not request this, ignore it.",
    )


def send_password_reset(email: str, reset_url: str) -> bool:
    return _send(
        email,
        "DevAtlas — reset your password",
        f"Reset your DevAtlas password with this link (30 minutes, "
        f"single use):\n{reset_url}\nIf you did not request this, ignore it.",
    )


def send_set_password(email: str, reset_url: str) -> bool:
    return _send(
        email,
        "DevAtlas — set your password",
        f"Set a password for your DevAtlas account with this link "
        f"(30 minutes, single use):\n{reset_url}\n"
        f"If you did not request this, ignore it.",
    )
