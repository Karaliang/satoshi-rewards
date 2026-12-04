"""Demo seed data — identical to the frontend mock (numbers match 計畫書 3.3 / 4.x / 7.2)."""
import json

from sqlalchemy import delete
from sqlalchemy.orm import Session

from ..config import BASE_DIR
from .. import db
from ..db import Base
from ..models import (PointBalance, PointSource, PriceHistory, Quote, Redemption, SatsLedger, Setting,
                      Withdrawal)
from ..util import iso, new_id, parse_iso
from .convert import convert

SEED_FILE = BASE_DIR / "data" / "seed_points.json"

# two past redemptions shown in the Wallet mockup → 85,140 sats
SEED_REDEMPTIONS = [
    {"source_code": "pay", "points": 800, "price_twd": "3050000", "quote_source": "coingecko", "at": "2026-11-05T20:41:00+08:00"},
    {"source_code": "mart", "points": 3500, "price_twd": "2900000", "quote_source": "coingecko", "at": "2026-11-28T10:05:00+08:00"},
]

# 回測示意價格（每月最後一日收盤 BTC/TWD）；illustrative_up 重現設計稿 A = 401,975 sats
ILLUSTRATIVE = {
    "illustrative_up": {
        "label": "Illustrative · rising", "label_zh": "示意 · 上漲期",
        "months": [f"2026-{m:02d}" for m in range(1, 13)],
        "closes": ["2820000", "2850000", "2890000", "2950000", "2981800", "2880000",
                   "2930000", "3020000", "3060000", "2950000", "2920000", "2980000"],
    },
    "illustrative_down": {
        "label": "Illustrative · falling", "label_zh": "示意 · 下跌期",
        "months": [f"2026-{m:02d}" for m in range(1, 13)],
        "closes": ["3400000", "3520000", "3300000", "3150000", "3220000", "2990000",
                   "2800000", "2850000", "2700000", "2620000", "2760000", "2980000"],
    },
}


def seed_sources() -> list[dict]:
    return json.loads(SEED_FILE.read_text(encoding="utf-8"))["sources"]


def create_all():
    Base.metadata.create_all(db.engine)


def reset(s: Session, keep_settings: bool = True):
    """Wipe demo data and re-seed. Price history cache and settings are kept."""
    for model in (SatsLedger, Redemption, Withdrawal, Quote, PointBalance, PointSource):
        s.execute(delete(model))
    if not keep_settings:
        s.execute(delete(Setting))
        s.execute(delete(PriceHistory))
    s.flush()
    for src in seed_sources():
        s.add(PointSource(code=src["code"], name=src["name"], name_zh=src["name_zh"], value_per_point=src["value_per_point"],
                          min_redeem=src["min_redeem"], fee_rate=src["fee_rate"], fixed_fee=src["fixed_fee"], color=src["color"]))
    s.flush()  # sources must exist before balances (FK)
    for src in seed_sources():
        s.add(PointBalance(source_code=src["code"], balance=src["balance"], expires_at=src["expires_at"]))
    s.flush()
    rules = {x["code"]: x for x in seed_sources()}
    for r in SEED_REDEMPTIONS:
        src = rules[r["source_code"]]
        at = iso(parse_iso(r["at"]))
        q = Quote(id=new_id("q"), price_twd=r["price_twd"], source=r["quote_source"], fetched_at=at, expires_at=at,
                  source_code=r["source_code"], points=r["points"], used=True)
        cv = convert(r["points"], src["value_per_point"], src["fee_rate"], src["fixed_fee"], r["price_twd"])
        red = Redemption(id=new_id("r"), source_code=r["source_code"], points=r["points"], gross=cv.gross, fee=cv.fee,
                         fixed_fee=cv.fixed_fee, net=cv.net, quote_id=q.id, price_twd=r["price_twd"], quote_source=r["quote_source"],
                         sats=cv.sats, dust_sats=cv.dust_sats, cost_ratio=cv.cost_ratio, idempotency_key="seed-" + new_id("k"),
                         status="completed", created_at=at)
        s.add_all([q, red, SatsLedger(id=new_id("l"), delta_sats=cv.sats, ref_type="redemption", ref_id=red.id, created_at=at)])


def ensure_seeded(s: Session):
    if s.get(PointSource, "pay") is None and s.query(PointSource).count() == 0:
        reset(s)
