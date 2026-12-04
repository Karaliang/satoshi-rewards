"""Redeem preview / confirm（FR4、FR5；計畫書 3.4 兌換流程第 9、10 步）."""
from datetime import date, timedelta

from sqlalchemy.orm import Session

from ..config import settings
from ..models import PointBalance, PointSource, Quote, Redemption, SatsLedger
from ..util import ApiError, clock, fmt_int, iso, new_id, parse_iso
from .convert import convert
from .ledger import balance, redemption_view
from .points import _today
from .quote import current_quote


def _validate(s: Session, source_code, points) -> tuple[PointSource, PointBalance]:
    src = s.get(PointSource, source_code) if isinstance(source_code, str) else None
    if src is None:
        raise ApiError(404, "SOURCE_NOT_FOUND", "Unknown point source", "找不到此點數來源")
    if not isinstance(points, int) or isinstance(points, bool) or points <= 0:
        raise ApiError(422, "INVALID_AMOUNT", "Points must be a whole number greater than 0", "兌換點數須為大於 0 的整數")
    bal = s.get(PointBalance, source_code)
    if points < src.min_redeem:
        raise ApiError(422, "BELOW_MINIMUM", f"Below the minimum of {fmt_int(src.min_redeem)} points",
                       f"未達最低兌換門檻 {fmt_int(src.min_redeem)} 點", min_redeem=src.min_redeem)
    have = bal.balance if bal else 0
    if bal is None or points > bal.balance:
        raise ApiError(422, "INSUFFICIENT_POINTS", f"Not enough points (balance {fmt_int(have)})", f"點數餘額不足（目前 {fmt_int(have)} 點）")
    if bal.expires_at and date.fromisoformat(bal.expires_at) < _today():
        raise ApiError(422, "POINTS_EXPIRED", "These points have expired", "此點數已過期")
    return src, bal


def preview(s: Session, source_code, points) -> dict:
    src, _ = _validate(s, source_code, points)
    q = current_quote(s)
    cv = convert(points, src.value_per_point, src.fee_rate, src.fixed_fee, q["price_twd"])
    if cv.sats <= 0:
        raise ApiError(422, "ZERO_SATS", "Amount is too small: result would be 0 sats", "兌換金額過小：結果為 0 sats")
    now = clock.now()
    exp = iso(now + timedelta(seconds=settings.QUOTE_LOCK_S))
    quote = Quote(id=new_id("q"), price_twd=q["price_twd"], source=q["source"], fetched_at=q["fetched_at"], expires_at=exp,
                  source_code=source_code, points=points, used=False, fallback_reason=q.get("fallback_reason"))
    s.add(quote)
    price = int(cv.price_twd) if "." not in cv.price_twd else cv.price_twd  # number as in 計畫書 3.6; never float
    return {
        "quote_id": quote.id, "price_twd": price, "quote_source": q["source"], "quote_fetched_at": q["fetched_at"],
        "fallback_reason": q.get("fallback_reason"), "source_code": source_code, "points": points,
        "value_per_point": src.value_per_point, "fee_rate": src.fee_rate,
        "gross": cv.gross, "fee": cv.fee, "fixed_fee": cv.fixed_fee, "net": cv.net,
        "sats": cv.sats, "dust_sats": cv.dust_sats, "cost_ratio": cv.cost_ratio,
        "expires_in": settings.QUOTE_LOCK_S, "expires_at": exp,
    }


def confirm(s: Session, quote_id, idempotency_key) -> tuple[dict, int]:
    """Caller holds db.write_lock and runs this inside ONE transaction."""
    if not isinstance(idempotency_key, str) or len(idempotency_key) < 8 or len(idempotency_key) > 80:
        raise ApiError(422, "MISSING_IDEMPOTENCY_KEY", "idempotency_key is required (8–80 chars)", "缺少冪等鍵 idempotency_key")
    # T7：同一冪等鍵只處理一次，第二次回傳第一筆結果
    prev = s.query(Redemption).filter_by(idempotency_key=idempotency_key).one_or_none()
    if prev:
        return {"redemption": redemption_view(s, prev), "balance_sats": balance(s), "replayed": True}, 200
    q = s.get(Quote, quote_id) if isinstance(quote_id, str) else None
    if q is None or q.source_code is None:
        raise ApiError(404, "QUOTE_NOT_FOUND", "Quote not found — please refresh", "找不到報價，請重新報價")
    if q.used:
        raise ApiError(409, "DUPLICATE_SUBMISSION", "This quote was already used (duplicate submission)", "此報價已成交（重複送出）")
    if clock.now() > parse_iso(q.expires_at):
        raise ApiError(409, "QUOTE_EXPIRED", "Quote expired after 60 seconds — please refresh", "報價已逾 60 秒，請重新報價")
    src, bal = _validate(s, q.source_code, q.points)  # 確認前重新檢查餘額與門檻
    cv = convert(q.points, src.value_per_point, src.fee_rate, src.fixed_fee, q.price_twd)
    now = iso()
    red = Redemption(id=new_id("r"), source_code=q.source_code, points=q.points, gross=cv.gross, fee=cv.fee, fixed_fee=cv.fixed_fee,
                     net=cv.net, quote_id=q.id, price_twd=q.price_twd, quote_source=q.source, sats=cv.sats, dust_sats=cv.dust_sats,
                     cost_ratio=cv.cost_ratio, idempotency_key=idempotency_key, status="completed", created_at=now)
    # —— 同一筆資料庫交易：扣點 + 兌換紀錄 + sats 帳本 + 標記報價已使用 ——
    bal.balance -= q.points
    s.add(red)
    s.add(SatsLedger(id=new_id("l"), delta_sats=cv.sats, ref_type="redemption", ref_id=red.id, created_at=now))
    q.used = True
    s.flush()
    return {"redemption": redemption_view(s, red), "balance_sats": balance(s), "replayed": False}, 201
