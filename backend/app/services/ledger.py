"""sats ledger（FR6）. Append-only: balance = Σ delta_sats."""
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..models import PointSource, Redemption, SatsLedger, Withdrawal


def balance(s: Session) -> int:
    return int(s.query(func.coalesce(func.sum(SatsLedger.delta_sats), 0)).scalar())


def redemption_view(s: Session, r: Redemption) -> dict:
    src = s.get(PointSource, r.source_code)
    d = {c.name: getattr(r, c.name) for c in Redemption.__table__.columns}
    d.update(source_name=src.name if src else r.source_code, source_name_zh=src.name_zh if src else r.source_code,
             color=src.color if src else "bank")
    return d


def withdrawal_view(w: Withdrawal) -> dict:
    import json
    d = {c.name: getattr(w, c.name) for c in Withdrawal.__table__.columns}
    d["confirmation_times"] = json.loads(w.confirmation_times or "[]")
    return d


def get_ledger(s: Session, type_: str = "all") -> dict:
    entries = []
    for l in s.query(SatsLedger).order_by(SatsLedger.created_at.desc(), SatsLedger.id).all():
        if l.ref_type == "redemption":
            r = s.get(Redemption, l.ref_id)
            e = {"type": "redeem", "detail": redemption_view(s, r) if r else None}
        else:
            w = s.get(Withdrawal, l.ref_id)
            e = {"type": "refund" if l.ref_type == "withdrawal_refund" else "withdraw", "detail": withdrawal_view(w) if w else None}
        if type_ == "all" or (type_ == "redeem") == (e["type"] == "redeem"):
            entries.append({"id": l.id, "delta_sats": l.delta_sats, "ref_type": l.ref_type, "ref_id": l.ref_id,
                            "created_at": l.created_at, **e})
    reds = s.query(Redemption).filter_by(status="completed").all()
    gross = sum((Decimal(r.gross) for r in reds), Decimal(0))
    fees = sum((Decimal(r.fee) + Decimal(r.fixed_fee) for r in reds), Decimal(0))
    by_source: dict[str, int] = {}
    for r in reds:
        by_source[r.source_code] = by_source.get(r.source_code, 0) + r.sats
    withdrawn = sum(w.sats for w in s.query(Withdrawal).filter(Withdrawal.status != "failed").all())
    return {
        "balance_sats": balance(s),
        "points_value_redeemed": str(gross.quantize(Decimal("0.01"))),
        "fees_paid": str(fees.quantize(Decimal("0.01"))),
        "fee_ratio": str((fees / gross).quantize(Decimal("0.0001"), ROUND_HALF_UP)) if gross else "0.0000",
        "redemption_count": len(reds),
        "withdrawn_sats": withdrawn,
        "by_source": by_source,
        "sources": [{"code": x.code, "name": x.name, "name_zh": x.name_zh, "color": x.color} for x in s.query(PointSource).all()],
        "entries": entries,
    }
