"""SQLAlchemy setup. SQLite locally, Postgres-compatible types only.

No Postgres-specific column types are used anywhere, so the same models
run on Neon Postgres. TLS to Postgres is enforced in code, so a
connection string without ?sslmode=require cannot silently downgrade.
"""
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from .config import DATABASE_URL

if DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    connect_args = {"sslmode": "require"}
# Recycle stale pooled connections instead of handing the request a
# dead one (Render/Neon idle timeouts).
engine = create_engine(DATABASE_URL, connect_args=connect_args,
                       pool_pre_ping=True)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
