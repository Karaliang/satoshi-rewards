"""Conversion engine（換算規則，計畫書 3.3）— Decimal only, never float.

    gross = P × v
    fee   = round_half_up(gross × f, 2)
    net   = gross − fee − c
    sats  = floor(net ÷ S × 10^8)
    dust  = (net ÷ S × 10^8) − sats      (shown with 2 dp, never credited)
"""
from dataclasses import asdict, dataclass
from decimal import ROUND_FLOOR, ROUND_HALF_UP, Decimal, getcontext

getcontext().prec = 50
SATS_PER_BTC = Decimal(100_000_000)
CENT = Decimal("0.01")


@dataclass(frozen=True)
class Conversion:
    gross: str
    fee: str
    fixed_fee: str
    net: str
    sats: int
    dust_sats: str
    cost_ratio: str
    price_twd: str

    def dict(self) -> dict:
        return asdict(self)


def D(x) -> Decimal:
    if isinstance(x, float):
        raise TypeError("float is not allowed for money")
    return x if isinstance(x, Decimal) else Decimal(str(x))


def convert(points: int, value_per_point, fee_rate, fixed_fee, price_twd) -> Conversion:
    v, f, c, S = D(value_per_point), D(fee_rate), D(fixed_fee), D(price_twd)
    if S <= 0:
        raise ValueError("price must be positive")
    gross = Decimal(points) * v
    fee = (gross * f).quantize(CENT, ROUND_HALF_UP)
    net = gross - fee - c
    exact = max(net, Decimal(0)) * SATS_PER_BTC / S
    sats = int(exact.to_integral_value(ROUND_FLOOR))
    dust = (exact - sats).quantize(CENT, ROUND_HALF_UP)
    ratio = ((fee + c) / gross).quantize(Decimal("0.0001"), ROUND_HALF_UP) if gross else Decimal("0.0000")
    return Conversion(
        gross=str(gross.quantize(CENT)), fee=str(fee), fixed_fee=str(c.quantize(CENT)), net=str(net.quantize(CENT)),
        sats=sats, dust_sats=str(dust), cost_ratio=str(ratio), price_twd=dec_str(S),
    )


def dec_str(x: Decimal) -> str:
    """Plain decimal string without exponent or trailing zeros: 2980000, 2980000.5"""
    return str(int(x)) if x == x.to_integral_value() else format(x.normalize(), "f")


def sats_to_twd(sats: int, price_twd) -> Decimal:
    return Decimal(sats) * D(price_twd) / SATS_PER_BTC


def money(x: Decimal, dp: int = 2) -> str:
    return str(x.quantize(Decimal(1).scaleb(-dp), ROUND_HALF_UP))
