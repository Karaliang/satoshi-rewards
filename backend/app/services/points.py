"""Points（FR1、FR2）."""
import re
from datetime import date
from decimal import Decimal, InvalidOperation

from sqlalchemy.orm import Session

from ..models import PointBalance, PointSource
from ..util import ApiError, clock, iso


def _today() -> date:
    # demo users are in Taiwan (UTC+8)
    from datetime import timedelta
    return (clock.now() + timedelta(hours=8)).date()


def source_view(s: Session, src: PointSource) -> dict:
    bal = s.get(PointBalance, src.code)
    balance = bal.balance if bal else 0
    expires_at = bal.expires_at if bal else None
    days_left = (date.fromisoformat(expires_at) - _today()).days if expires_at else None
    return {
        "code": src.code, "name": src.name, "name_zh": src.name_zh, "color": src.color,
        "value_per_point": src.value_per_point, "min_redeem": src.min_redeem, "fee_rate": src.fee_rate, "fixed_fee": src.fixed_fee,
        "balance": balance, "expires_at": expires_at,
        "value_twd": str((Decimal(balance) * Decimal(src.value_per_point)).quantize(Decimal("0.01"))),
        "days_left": days_left,
        "expiring_soon": days_left is not None and days_left <= 30,
        "meets_minimum": balance >= src.min_redeem,
        "shortfall": max(0, src.min_redeem - balance),
    }


def list_points(s: Session) -> dict:
    sources = [source_view(s, x) for x in s.query(PointSource).order_by(PointSource.code).all()]
    total = sum((Decimal(x["value_twd"]) for x in sources), Decimal(0))
    return {"sources": sources, "total_value_twd": str(total.quantize(Decimal("0.01"))), "as_of": iso()}


def _err(where: str, en: str, zh: str):
    return ApiError(422, "INVALID_IMPORT", f"{where}: {en}", f"{where}：{zh}")


def import_points(s: Session, body) -> dict:
    items = body if isinstance(body, list) else (body or {}).get("sources") or (body or {}).get("points")
    mode = (body or {}).get("mode", "merge") if isinstance(body, dict) else "merge"
    if not isinstance(items, list) or not items:
        raise ApiError(422, "INVALID_IMPORT", "Expected { sources: [...] }", "格式錯誤：需要 { sources: [...] }")
    if mode not in ("merge", "replace"):
        raise ApiError(422, "INVALID_IMPORT", "mode must be merge or replace", "mode 須為 merge 或 replace")
    if mode == "replace":
        s.query(PointBalance).delete()
    for i, it in enumerate(items, 1):
        where = f"#{i} ({it.get('code', '?') if isinstance(it, dict) else '?'})"
        if not isinstance(it, dict) or not re.fullmatch(r"[a-z0-9_]{2,20}", str(it.get("code", ""))):
            raise _err(where, "code must be a-z0-9_", "code 需為英數小寫")
        bal = it.get("balance")
        if not isinstance(bal, int) or isinstance(bal, bool) or bal < 0:
            raise _err(where, "balance must be a non-negative integer", "balance 須為非負整數")
        exp = it.get("expires_at")
        if exp:
            try:
                date.fromisoformat(exp)
            except (TypeError, ValueError):
                raise _err(where, "expires_at must be YYYY-MM-DD", "expires_at 格式須為 YYYY-MM-DD") from None
        src = s.get(PointSource, it["code"])
        if src is None:
            for f in ("name", "value_per_point", "min_redeem"):
                if it.get(f) in (None, ""):
                    raise _err(where, f"new source needs {f}", f"新的點數來源須提供 {f}")
            try:
                vals = [Decimal(str(it["value_per_point"])), Decimal(str(it.get("fee_rate", "0.015"))), Decimal(str(it.get("fixed_fee", "2.00")))]
            except InvalidOperation:
                raise _err(where, "invalid decimal", "數值格式錯誤") from None
            if vals[0] <= 0 or not (0 <= vals[1] < 1) or vals[2] < 0 or not isinstance(it["min_redeem"], int):
                raise _err(where, "invalid rule values", "兌換規則數值不合理")
            src = PointSource(code=it["code"], name=str(it["name"])[:60], name_zh=str(it.get("name_zh") or it["name"])[:60],
                              value_per_point=str(vals[0]), min_redeem=it["min_redeem"], fee_rate=str(vals[1]),
                              fixed_fee=str(vals[2]), color=it.get("color") if it.get("color") in ("pay", "mart", "bank") else "bank")
            s.add(src)
            s.flush()
        row = s.get(PointBalance, it["code"])
        if row:
            row.balance, row.expires_at = bal, exp or None
        else:
            s.add(PointBalance(source_code=it["code"], balance=bal, expires_at=exp or None))
    s.flush()
    # drop sources that no longer have a balance row (replace mode)
    for src in s.query(PointSource).all():
        if s.get(PointBalance, src.code) is None:
            s.delete(src)
    s.flush()
    return {"imported": len(items), **list_points(s)}
