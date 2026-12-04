"""Testnet address validation — BIP-173 (bech32) / BIP-350 (bech32m). Only `tb1…` is accepted (T11)."""
CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
GEN = [0x3B6A57B2, 0x26508E6D, 0x1EA119FA, 0x3D4233DD, 0x2A1462B3]
BECH32M_CONST = 0x2BC830A3


def _polymod(values):
    chk = 1
    for v in values:
        b = chk >> 25
        chk = ((chk & 0x1FFFFFF) << 5) ^ v
        for i in range(5):
            if (b >> i) & 1:
                chk ^= GEN[i]
    return chk


def _hrp_expand(hrp):
    return [ord(x) >> 5 for x in hrp] + [0] + [ord(x) & 31 for x in hrp]


def _convertbits(data, frm, to):
    acc = bits = 0
    ret = []
    maxv = (1 << to) - 1
    for v in data:
        acc = (acc << frm) | v
        bits += frm
        while bits >= to:
            bits -= to
            ret.append((acc >> bits) & maxv)
    if bits >= frm or ((acc << (to - bits)) & maxv):
        return None
    return ret


def validate(addr: str) -> dict:
    a = (addr or "").strip()
    if not a:
        return {"valid": False, "reason": "empty"}
    if a != a.lower() and a != a.upper():
        return {"valid": False, "reason": "mixed_case"}
    s = a.lower()
    pos = s.rfind("1")
    if pos < 1 or pos + 7 > len(s) or len(s) > 90:
        return {"valid": False, "reason": "format"}
    hrp = s[:pos]
    if hrp == "bc":
        return {"valid": False, "reason": "mainnet"}
    if hrp != "tb":
        return {"valid": False, "reason": "not_testnet"}
    data = []
    for ch in s[pos + 1:]:
        d = CHARSET.find(ch)
        if d == -1:
            return {"valid": False, "reason": "charset"}
        data.append(d)
    pm = _polymod(_hrp_expand(hrp) + data)
    enc = "bech32" if pm == 1 else "bech32m" if pm == BECH32M_CONST else None
    if not enc:
        return {"valid": False, "reason": "checksum"}
    ver = data[0]
    prog = _convertbits(data[1:-6], 5, 8)
    if prog is None or not 2 <= len(prog) <= 40 or ver > 16:
        return {"valid": False, "reason": "program"}
    if (ver == 0) != (enc == "bech32"):
        return {"valid": False, "reason": "checksum"}
    if ver == 0 and len(prog) not in (20, 32):
        return {"valid": False, "reason": "program"}
    typ = ("P2WPKH" if len(prog) == 20 else "P2WSH") if ver == 0 else ("P2TR" if ver == 1 else f"witness_v{ver}")
    return {"valid": True, "type": typ, "address": s}
