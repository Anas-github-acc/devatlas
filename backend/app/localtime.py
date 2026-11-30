"""Naive-UTC clock helper. All timestamps in the DB are naive UTC
(the same convention as Rung); display code converts to Asia/Dhaka."""
from datetime import datetime, timezone


def utcnow_naive() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)
