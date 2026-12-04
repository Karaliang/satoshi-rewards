"""BTC/TWD quote（FR3）: CoinGecko, cached 60 s, falls back to the fixed demo quote (US5 / T8)."""
import threading
import time

from sqlalchemy.orm import Session

from ..config import settings
from ..models import Setting
from ..util import ApiError, iso
from . import external

_cache: dict = {}
_lock = threading.Lock()


def get_mode(s: Session) -> str:
    row = s.get(Setting, "quote_mode")
    return row.value if row else settings.DEFAULT_QUOTE_MODE


def set_mode(s: Session, mode: str) -> dict:
    if mode not in ("fixed", "live"):
        raise ApiError(422, "INVALID_MODE", "mode must be fixed or live", "mode 須為 fixed 或 live")
    row = s.get(Setting, "quote_mode")
    if row:
        row.value = mode
    else:
        s.add(Setting(key="quote_mode", value=mode))
    clear_cache()
    return {"mode": mode}


def clear_cache():
    with _lock:
        _cache.clear()


def current_quote(s: Session, force: bool = False) -> dict:
    mode = get_mode(s)
    if mode == "fixed":
        return {"price_twd": str(settings.FIXED_QUOTE_TWD), "source": "fixed", "fetched_at": iso(), "mode": mode,
                "cache_age_s": 0, "fallback_reason": None}
    with _lock:
        c = _cache.get("q")
        if not force and c and time.monotonic() - c["_t"] < settings.QUOTE_CACHE_S:
            return {**{k: v for k, v in c.items() if k != "_t"}, "mode": mode, "cache_age_s": int(time.monotonic() - c["_t"])}
    try:
        q = {"price_twd": external.coingecko_spot_twd(), "source": "coingecko", "fetched_at": iso(), "fallback_reason": None}
    except external.UpstreamError as e:
        q = {"price_twd": str(settings.FIXED_QUOTE_TWD), "source": "fixed", "fetched_at": iso(), "fallback_reason": e.code}
    with _lock:
        _cache["q"] = {**q, "_t": time.monotonic()}
    return {**q, "mode": mode, "cache_age_s": 0}
