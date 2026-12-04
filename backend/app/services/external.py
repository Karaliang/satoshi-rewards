"""Clients for the two public APIs (docs/API.md §一). Tests replace these functions."""
from collections import OrderedDict
from datetime import datetime, timezone
from decimal import ROUND_HALF_UP, Decimal

import httpx

from ..config import settings


class UpstreamError(Exception):
    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code} {detail}".strip())
        self.code = code


def _get(url: str, params: dict | None = None, timeout: float | None = None):
    try:
        r = httpx.get(url, params=params, timeout=timeout or settings.HTTP_TIMEOUT_S)
    except httpx.TimeoutException as e:
        raise UpstreamError("UPSTREAM_TIMEOUT") from e
    except httpx.HTTPError as e:
        raise UpstreamError("NETWORK_ERROR", str(e)) from e
    if r.status_code == 429:
        raise UpstreamError("RATE_LIMITED")
    if r.status_code == 404:
        raise UpstreamError("NOT_FOUND")
    if r.status_code >= 400:
        raise UpstreamError("UPSTREAM_ERROR", f"HTTP {r.status_code}")
    return r


# ---------------- CoinGecko ----------------
def _cg_params(extra: dict) -> dict:
    p = dict(extra)
    if settings.COINGECKO_API_KEY:
        p["x_cg_demo_api_key"] = settings.COINGECKO_API_KEY
    return p


def coingecko_spot_twd() -> str:
    """GET /simple/price?ids=bitcoin&vs_currencies=twd → price as decimal string."""
    r = _get(f"{settings.COINGECKO_BASE}/simple/price", _cg_params({"ids": "bitcoin", "vs_currencies": "twd"}))
    try:
        # parse_float=str keeps the exact digits (no float rounding)
        price = r.json(parse_float=str, parse_int=str)["bitcoin"]["twd"]
    except Exception as e:  # noqa: BLE001
        raise UpstreamError("UPSTREAM_ERROR", "bad payload") from e
    return str(price)


def coingecko_daily_closes(days: int = 365) -> list[tuple[str, str]]:
    """GET /coins/bitcoin/market_chart → [(YYYY-MM-DD, close_twd)] one per day (last value of the day)."""
    r = _get(f"{settings.COINGECKO_BASE}/coins/bitcoin/market_chart",
             _cg_params({"vs_currency": "twd", "days": str(days), "interval": "daily"}), timeout=15)
    out: OrderedDict[str, str] = OrderedDict()
    for ts, price in r.json(parse_float=str).get("prices", []):
        d = datetime.fromtimestamp(int(ts) / 1000, tz=timezone.utc).strftime("%Y-%m-%d")
        out[d] = str(Decimal(str(price)).quantize(Decimal(1), ROUND_HALF_UP))  # whole NT$
    if not out:
        raise UpstreamError("UPSTREAM_ERROR", "empty history")
    return list(out.items())


# ---------------- mempool.space ----------------
def mempool_fees() -> dict:
    return _get(f"{settings.MEMPOOL_BASE}/v1/fees/recommended").json()


def mempool_utxos(address: str) -> list[dict]:
    return _get(f"{settings.MEMPOOL_BASE}/address/{address}/utxo").json()


def mempool_broadcast(raw_hex: str) -> str:
    try:
        r = httpx.post(f"{settings.MEMPOOL_BASE}/tx", content=raw_hex, headers={"Content-Type": "text/plain"},
                       timeout=15)
    except httpx.HTTPError as e:
        raise UpstreamError("BROADCAST_FAILED", str(e)) from e
    if r.status_code >= 400:
        raise UpstreamError("BROADCAST_FAILED", r.text[:200])
    return r.text.strip()


def mempool_tx_status(txid: str) -> dict:
    return _get(f"{settings.MEMPOOL_BASE}/tx/{txid}/status").json()


def mempool_tip_height() -> int:
    return int(_get(f"{settings.MEMPOOL_BASE}/blocks/tip/height").text)
