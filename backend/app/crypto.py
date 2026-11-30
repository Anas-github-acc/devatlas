"""Encryption at rest for integration API keys (plan §9).

Keys are encrypted with Fernet, keyed by a SHA-256 derivation of
SECRET_KEY with a DevAtlas domain separator — a database leak alone
does not hand over the keys. Only the last 4 characters are ever
stored in plaintext (key_last4) and shown in the UI; the full value
is never logged, never returned by the API, and never stored raw.
"""
import base64
import hashlib

from cryptography.fernet import Fernet, InvalidToken

from .config import SECRET_KEY


def _fernet(domain: str) -> Fernet:
    key = hashlib.sha256(
        f"devatlas-{domain}:".encode("utf-8") + SECRET_KEY.encode("utf-8")
    ).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt_value(domain: str, plaintext: str) -> str:
    return _fernet(domain).encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_value(domain: str, blob: str) -> str | None:
    try:
        return _fernet(domain).decrypt(blob.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError, Exception):
        return None


def last4(value: str) -> str:
    """Last 4 characters of a token, for display/storage. Empty when
    the value is too short to be meaningful."""
    value = (value or "").strip()
    return value[-4:] if len(value) >= 4 else ""


def mask_token(value: str) -> str:
    """UI display: bullet mask + last 4, e.g. '••••ab12'."""
    tail = last4(value)
    return f"••••{tail}" if tail else "••••"
