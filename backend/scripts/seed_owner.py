r"""Creates the DevAtlas owner account (DEVATLAS_OWNER_EMAIL from .env) with a
strong random password. The password is stored ONLY in the laptop's
D:\Projects\mission-control\.env as DEVATLAS_OWNER_PASSWORD
(gitignored, never printed, never in chat). Khalid must change it
after first login (Settings -> change password).

Usage (from backend/, with the venv active):
    python scripts/seed_owner.py
"""
import os
import secrets
import string
import sys
from pathlib import Path

from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))
ENV_PATH = BACKEND_DIR.parent / ".env"
load_dotenv(ENV_PATH)

from app.auth import hash_password  # noqa: E402
from app.db import SessionLocal  # noqa: E402
from app.models import User  # noqa: E402

OWNER_EMAIL = os.environ.get("DEVATLAS_OWNER_EMAIL", "")


def main() -> int:
    if not OWNER_EMAIL:
        print("DEVATLAS_OWNER_EMAIL is not set in .env")
        return 1
    with SessionLocal() as db:
        existing = db.query(User).filter_by(email=OWNER_EMAIL).first()
        if existing is not None:
            print(f"owner already exists: {OWNER_EMAIL} (id={existing.id})")
            return 0
        alphabet = string.ascii_letters + string.digits + "!@#$%^&*"
        password = "".join(secrets.choice(alphabet) for _ in range(20))
        user = User(email=OWNER_EMAIL,
                    password_hash=hash_password(password),
                    email_verified=True)
        db.add(user)
        db.commit()
        print(f"owner created: {OWNER_EMAIL} (id={user.id})")
    text = ENV_PATH.read_text(encoding="utf-8") if ENV_PATH.exists() else ""
    lines = [ln for ln in text.splitlines()
             if not ln.startswith("DEVATLAS_OWNER_PASSWORD=")]
    lines.append(f"DEVATLAS_OWNER_PASSWORD={password}")
    ENV_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("password saved to .env as DEVATLAS_OWNER_PASSWORD "
          "(change it after first login)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
