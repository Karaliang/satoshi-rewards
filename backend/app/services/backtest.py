"""Strategy backtest（FR7、FR8；計畫書 3.7）. Deterministic for identical inputs (T9)."""
import csv
from decimal import Decimal, InvalidOperation

from sqlalchemy.orm import Session

from ..config import BASE_DIR
from ..models import PointSource, PriceHistory
from ..util import ApiError, clock
from . import external
from .convert import convert, money, sats_to_twd
from .seed import ILLUSTRATIVE, seed_sources

CSV_FILE = BASE_DIR / "data" / "price_history.csv"


def _monthly(rows: list[tuple[str, str]], months: int = 12) -> tuple[list[str], list[str]]:
    """Daily closes → last close of each month, last `months` months."""
    by_month: dict[str, str] = {}
    for d, close in sorted(rows):
        by_month[d[:7]] = close
    keys = sorted(by_month)[-months:]
    return keys, [by_month[k] for k in keys]


def _load_history(s: Session) -> tuple[list[tuple[str, str]], str]:
    """DB cache (refreshed once a day from CoinGecko) → bundled CSV → error."""
    today = clock.now().strftime("%Y-%m-%d")
    cached = s.query(PriceHistory).order_by(PriceHistory.date).all()
    if cached and cached[-1].date >= today:
        return [(r.date, r.close_twd) for r in cached], "coingecko"
    try:
        rows = external.coingecko_daily_closes(365)
        for d, c in rows:
            row = s.get(PriceHistory, d)
            if row:
                row.close_twd = c
            else:
                s.add(PriceHistory(date=d, close_twd=c))
        s.flush()
        return rows, "coingecko"
    except external.UpstreamError as e:
        if CSV_FILE.exists():
            with CSV_FILE.open(encoding="utf-8") as f:
                rows = [(r["date"], r["close_twd"]) for r in csv.DictReader(f)]
            if rows:
                return rows, "csv:" + e.code
        raise


def _series(s: Session, period: str) -> dict:
    if period in ILLUSTRATIVE:
        return {**ILLUSTRATIVE[period], "price_source": "illustrative", "fallback_reason": None}
    if period == "coingecko_12m":
        try:
            rows, src = _load_history(s)
            months, closes = _monthly(rows)
            if len(closes) < 12:
                raise external.UpstreamError("UPSTREAM_ERROR", "not enough history")
            return {"label": "CoinGecko · last 12 months", "label_zh": "CoinGecko · 最近 12 個月", "months": months, "closes": closes,
                    "price_source": "coingecko", "fallback_reason": src.split(":")[1] if ":" in src else None}
        except external.UpstreamError as e:
            return {**ILLUSTRATIVE["illustrative_up"], "price_source": "illustrative", "fallback_reason": e.code}
    raise ApiError(422, "INVALID_PARAM", "Unknown period", "未知的回測期間")


def run(s: Session, body: dict) -> dict:
    code = body.get("source_code") or "pay"
    src = s.get(PointSource, code)
    rule = ({"value_per_point": src.value_per_point, "fee_rate": src.fee_rate, "fixed_fee": src.fixed_fee} if src else
            next(({k: x[k] for k in ("value_per_point", "fee_rate", "fixed_fee")} for x in seed_sources() if x["code"] == code), None))
    if rule is None:
        raise ApiError(404, "SOURCE_NOT_FOUND", "Unknown point source", "找不到此點數來源")
    ppm = body.get("points_per_month", 1000)
    if not isinstance(ppm, int) or isinstance(ppm, bool) or not 0 < ppm <= 10_000_000:
        raise ApiError(422, "INVALID_AMOUNT", "Points per month must be a positive whole number", "每月點數須為正整數")
    try:
        expiry = Decimal(str(body.get("expiry_rate", "0.10")))
        scenario = Decimal(str(body.get("scenario", "0")))
    except InvalidOperation:
        raise ApiError(422, "INVALID_PARAM", "Invalid decimal parameter", "參數格式錯誤") from None
    if not 0 <= expiry <= 1:
        raise ApiError(422, "INVALID_PARAM", "expiry_rate must be between 0 and 1", "過期比例須介於 0–1")
    if not Decimal("-0.9") <= scenario <= 5:
        raise ApiError(422, "INVALID_PARAM", "scenario out of range", "價格情境超出範圍")
    period = body.get("period") or "illustrative_up"
    ser = _series(s, period)

    closes = ser["closes"]
    n = len(closes)
    v = Decimal(rule["value_per_point"])
    scen_price = Decimal(closes[-1]) * (1 + scenario)
    A, B, C = [], [], []
    sats_a, fees_a = 0, Decimal(0)
    sats_b, fees_b = 0, Decimal(0)
    for i, price in enumerate(closes):
        last = i == n - 1
        value_price = scen_price if last else Decimal(price)
        ca = convert(ppm, price_twd=price, **rule)                      # A：每月兌換
        sats_a += ca.sats
        fees_a += Decimal(ca.fee) + Decimal(ca.fixed_fee)
        A.append(money(sats_to_twd(sats_a, value_price)))
        held = ppm * (i + 1)
        if last:                                                        # B：最後一個月一次兌換
            cb = convert(held, price_twd=price, **rule)
            sats_b, fees_b = cb.sats, Decimal(cb.fee) + Decimal(cb.fixed_fee)
            B.append(money(sats_to_twd(sats_b, value_price)))
        else:
            B.append(money(Decimal(held) * v))
        C.append(money(Decimal(held) * v * (1 - expiry)))               # C：不兌換，套用過期比例
    a_val, b_val, c_val = Decimal(A[-1]), Decimal(B[-1]), Decimal(C[-1])
    best = max((("A", a_val), ("B", b_val), ("C", c_val)), key=lambda x: x[1])[0]
    total_pts = ppm * n
    left = int((Decimal(total_pts) * (1 - expiry)).to_integral_value(rounding="ROUND_FLOOR"))
    return {
        "params": {"source_code": code, "points_per_month": ppm, "period": period, "expiry_rate": str(expiry), "scenario": str(scenario)},
        "period_label": ser["label"], "period_label_zh": ser["label_zh"],
        "price_source": ser["price_source"], "fallback_reason": ser["fallback_reason"],
        "months": ser["months"], "prices": closes, "scenario_price": money(scen_price, 0),
        "series": {"A": A, "B": B, "C": C},
        "results": {
            "A": {"value_twd": A[-1], "sats": sats_a, "fees_twd": money(fees_a)},
            "B": {"value_twd": B[-1], "sats": sats_b, "fees_twd": money(fees_b), "redeemed": True},
            "C": {"value_twd": C[-1], "points_left": left, "expired_points": total_pts - left},
        },
        "diff_a_vs_b": money(a_val - b_val),
        "best": best,
        "note": "Past performance does not predict future results. 過去表現不代表未來。",
    }
