"""Small shared helpers: clock, ids, API errors."""
import secrets
from datetime import datetime, timedelta, timezone


# ---------- clock (tests can monkeypatch `clock.now`) ----------
class _Clock:
    offset = timedelta(0)

    def now(self) -> datetime:
        return datetime.now(timezone.utc) + self.offset


clock = _Clock()


def iso(dt: datetime | None = None) -> str:
    dt = dt or clock.now()
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def parse_iso(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def new_id(prefix: str, nbytes: int = 4) -> str:
    return f"{prefix}_{secrets.token_hex(nbytes)}"


# ---------- errors ----------
class ApiError(Exception):
    """Rendered as {"error": {"code", "message", "message_zh", ...extra}} (docs/API.md)."""

    def __init__(self, status: int, code: str, message: str, message_zh: str, **extra):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.message_zh = message_zh
        self.extra = extra

    def body(self) -> dict:
        return {"error": {"code": self.code, "message": self.message, "message_zh": self.message_zh, **self.extra}}


def fmt_int(n: int) -> str:
    return f"{n:,}"
