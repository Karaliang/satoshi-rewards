"""換算正確性（計畫書 6.2）：引擎 vs. 獨立的純整數（分）計算，30 組案例。"""
import random
from decimal import Decimal

import pytest

from app.services.convert import convert

RULES = {"pay": ("1.00", 100), "mart": ("0.50", 3500), "bank": ("0.10", 5000)}


def oracle(points: int, v_cents: int, price: int):
    """Independent integer arithmetic in cents — no Decimal, no float."""
    gross = points * v_cents
    fee = (gross * 15 * 2 + 1000) // 2000          # round half up of gross × 0.015
    net = gross - fee - 200                        # − NT$2.00
    num, den = max(net, 0) * 100_000_000, price * 100
    sats = num // den
    dust100 = ((num % den) * 1000 // den + 5) // 10
    return sats, f"{dust100 // 100}.{dust100 % 100:02d}"


def test_t1_plan_example():
    c = convert(1200, "1.00", "0.015", "2.00", "2980000")
    assert (c.gross, c.fee, c.fixed_fee, c.net) == ("1200.00", "18.00", "2.00", "1180.00")
    assert c.sats == 39597 and c.dust_sats == "0.32" and c.cost_ratio == "0.0167"


def test_small_redemption_costs_more():
    assert convert(200, "1.00", "0.015", "2.00", "2980000").cost_ratio == "0.0250"


def _cases():
    rnd = random.Random(20261222)
    out = [("pay", 1200, 2980000)]
    while len(out) < 30:
        code = rnd.choice(list(RULES))
        out.append((code, RULES[code][1] + rnd.randrange(20000), 2_000_000 + rnd.randrange(2_000_000)))
    return out


@pytest.mark.parametrize("code,points,price", _cases())
def test_30_cases_match_independent_calculation(code, points, price):
    v = RULES[code][0]
    c = convert(points, v, "0.015", "2.00", str(price))
    assert (c.sats, c.dust_sats) == oracle(points, int(Decimal(v) * 100), price)


def test_float_is_rejected():
    with pytest.raises(TypeError):
        convert(100, 1.0, "0.015", "2.00", "2980000")
