"""Testnet withdrawal（FR9；計畫書 3.8 託管提領）.

Two modes, chosen by settings.withdraw_live:
  • simulate (default — no PLATFORM_WIF): nothing is signed or broadcast; fake txid; confirmations tick every
    SIM_CONFIRM_INTERVAL_S. Responses carry simulated=true so the UI labels them.
  • live (PLATFORM_WIF set): build a P2WPKH transaction from the platform wallet's UTXOs, sign it with embit,
    broadcast via mempool.space, then track confirmations.

Ledger rule: sats are debited when the broadcast succeeds (same DB transaction as the withdrawal row);
a transaction that disappears from the network for 24 h is marked failed and refunded with a reversing entry.
"""
import json
import math
import secrets
from datetime import timedelta

from sqlalchemy.orm import Session

from ..config import settings
from ..models import SatsLedger, Withdrawal
from ..util import ApiError, clock, fmt_int, iso, new_id, parse_iso
from . import external
from .address import validate
from .ledger import balance, withdrawal_view

DUST_LIMIT = 546


# ---------------- fee estimate ----------------
def fee_estimate() -> dict:
    try:
        f = external.mempool_fees()
        rate = max(1, math.ceil(float(f["halfHourFee"])))  # sat/vB is a network unit, not money
        source = "mempool.space"
    except (external.UpstreamError, KeyError, TypeError, ValueError):
        rate, source = settings.FALLBACK_FEE_RATE, "fallback"
    rate = min(rate, settings.MAX_FEE_RATE)
    return {"fee_rate": rate, "tx_vbytes": settings.WITHDRAW_TX_VBYTES, "fee_sats": rate * settings.WITHDRAW_TX_VBYTES,
            "source": source, "target": "halfHourFee", "min_withdraw_sats": settings.WITHDRAW_MIN_SATS,
            "mode": "live" if settings.withdraw_live else "simulate", "network": settings.NETWORK}


# ---------------- platform wallet (live mode only) ----------------
def _wallet():
    from embit import ec
    from embit.networks import NETWORKS
    from embit.script import p2wpkh

    pk = ec.PrivateKey.from_wif(settings.PLATFORM_WIF)
    spk = p2wpkh(pk.get_public_key())
    return pk, spk, spk.address(NETWORKS["test"])


def platform_info() -> dict:
    info = {"mode": "live" if settings.withdraw_live else "simulate", "network": settings.NETWORK, "address": None,
            "balance_sats": None}
    if settings.withdraw_live:
        try:
            _, _, addr = _wallet()
            info["address"] = addr
            utxos = external.mempool_utxos(addr)
            info["balance_sats"] = sum(u["value"] for u in utxos)
            info["confirmed_sats"] = sum(u["value"] for u in utxos if u.get("status", {}).get("confirmed"))
        except Exception as e:  # noqa: BLE001 — never leak key details
            info["error"] = type(e).__name__
    return info


def _vbytes(n_in: int, n_out: int) -> int:
    return math.ceil(10.5 + 68 * n_in + 31 * n_out)  # P2WPKH in/out


def build_and_broadcast(to_address: str, sats: int, fee_rate: int) -> dict:
    """Sign with the platform key and broadcast. Returns txid, vbytes, fee_sats, amount_received."""
    from embit.script import Witness, address_to_scriptpubkey, p2pkh_from_p2wpkh
    from embit.transaction import SIGHASH, Transaction, TransactionInput, TransactionOutput

    pk, spk, my_addr = _wallet()
    if to_address == my_addr:
        raise ApiError(422, "INVALID_ADDRESS", "Cannot withdraw to the platform wallet itself", "不能提領到平台錢包本身")
    try:
        utxos = sorted(external.mempool_utxos(my_addr), key=lambda u: (not u.get("status", {}).get("confirmed"), -u["value"]))
    except external.UpstreamError as e:
        raise ApiError(503, "UPSTREAM_ERROR", "Cannot read platform wallet UTXOs", "無法讀取平台錢包 UTXO", reason=e.code) from e
    chosen, total = [], 0
    for u in utxos:
        chosen.append(u)
        total += u["value"]
        if total >= sats:
            break
    if total < sats:
        raise ApiError(503, "PLATFORM_FUNDS_LOW", "Platform test wallet does not have enough testnet coins",
                       "平台測試錢包的測試幣不足，請先從 faucet 補充", platform_sats=total)
    change = total - sats
    n_out = 2 if change >= DUST_LIMIT else 1
    vbytes = _vbytes(len(chosen), n_out)
    fee = fee_rate * vbytes
    received = sats - fee
    if received < DUST_LIMIT:
        raise ApiError(422, "BELOW_DUST", "Amount after network fee would be below the dust limit", "扣除網路費後低於粉塵門檻")
    to_spk = address_to_scriptpubkey(to_address)
    vout = [TransactionOutput(received, to_spk)] + ([TransactionOutput(change, spk)] if n_out == 2 else [])
    vin = [TransactionInput(bytes.fromhex(u["txid"]), u["vout"], sequence=0xFFFFFFFD) for u in chosen]  # RBF on
    tx = Transaction(version=2, vin=vin, vout=vout, locktime=0)
    script_code = p2pkh_from_p2wpkh(spk)
    for i, u in enumerate(chosen):
        h = tx.sighash_segwit(i, script_code, u["value"], SIGHASH.ALL)
        sig = pk.sign(h)
        tx.vin[i].witness = Witness([sig.serialize() + bytes([SIGHASH.ALL]), pk.get_public_key().sec()])
    expected = tx.txid().hex()
    try:
        txid = external.mempool_broadcast(tx.serialize().hex())
    except external.UpstreamError as e:
        raise ApiError(502, "BROADCAST_FAILED", "The network rejected the transaction", "交易廣播失敗", reason=str(e)[:160]) from e
    if txid != expected:
        txid = expected
    return {"txid": txid, "vbytes": vbytes, "fee_sats": fee, "amount_received": received}


# ---------------- create ----------------
def create(s: Session, address, sats, idempotency_key) -> tuple[dict, int]:
    """Caller holds db.write_lock; runs inside ONE DB transaction."""
    if not isinstance(idempotency_key, str) or not 8 <= len(idempotency_key) <= 80:
        raise ApiError(422, "MISSING_IDEMPOTENCY_KEY", "idempotency_key is required", "缺少冪等鍵 idempotency_key")
    prev = s.query(Withdrawal).filter_by(idempotency_key=idempotency_key).one_or_none()
    if prev:
        return {"withdrawal": withdrawal_view(prev), "balance_sats": balance(s), "replayed": True}, 200
    av = validate(address if isinstance(address, str) else "")
    if not av["valid"]:
        msgs = {"mainnet": ("This is a mainnet address — use a testnet4 address (tb1…)", "這是主網地址，請改用 testnet4 地址（tb1 開頭）"),
                "checksum": ("Address checksum is invalid", "地址校驗碼錯誤")}
        en, zh = msgs.get(av["reason"], ("Not a valid testnet address (tb1…)", "非有效的 testnet 地址（須為 tb1 開頭）"))
        raise ApiError(422, "INVALID_ADDRESS", en, zh, reason=av["reason"])
    if not isinstance(sats, int) or isinstance(sats, bool) or sats <= 0:
        raise ApiError(422, "INVALID_AMOUNT", "Amount must be a whole number of sats", "提領數量須為整數 sats")
    if sats < settings.WITHDRAW_MIN_SATS:
        raise ApiError(422, "BELOW_MIN_WITHDRAW", f"Minimum withdrawal is {fmt_int(settings.WITHDRAW_MIN_SATS)} sats",
                       f"低於最低提領 {fmt_int(settings.WITHDRAW_MIN_SATS)} sats")
    bal = balance(s)
    if sats > bal:
        raise ApiError(422, "INSUFFICIENT_SATS", f"Not enough sats (balance {fmt_int(bal)})", f"sats 餘額不足（目前 {fmt_int(bal)}）")
    live = settings.withdraw_live
    if live:
        since = iso(clock.now() - timedelta(hours=1))
        recent = s.query(Withdrawal).filter(Withdrawal.simulated.is_(False), Withdrawal.created_at >= since).count()
        if recent >= settings.WITHDRAW_MAX_PER_HOUR:
            raise ApiError(429, "RATE_LIMITED", "Too many withdrawals this hour — try later", "本小時提領次數已達上限，請稍後再試")
    fee = fee_estimate()
    if sats - fee["fee_sats"] < DUST_LIMIT:
        raise ApiError(422, "BELOW_DUST", "Amount after network fee would be below the dust limit", "扣除網路費後低於粉塵門檻")
    created = iso()
    if live:
        r = build_and_broadcast(av["address"], sats, fee["fee_rate"])
        txid, vbytes, fee_sats, received = r["txid"], r["vbytes"], r["fee_sats"], r["amount_received"]
    else:
        txid, vbytes, fee_sats = secrets.token_hex(32), fee["tx_vbytes"], fee["fee_sats"]
        received = sats - fee_sats
    now = iso()
    w = Withdrawal(id=new_id("w"), address=av["address"], address_type=av["type"], sats=sats, fee_rate=fee["fee_rate"],
                   tx_vbytes=vbytes, fee_sats=fee_sats, amount_received=received, fee_source=fee["source"], txid=txid,
                   status="broadcast", confirmations=0, confirmation_times="[]", created_at=created, broadcast_at=now,
                   idempotency_key=idempotency_key, simulated=not live, network=settings.NETWORK)
    s.add(w)
    # 廣播成功即扣除 sats（只新增帳本紀錄）
    s.add(SatsLedger(id=new_id("l"), delta_sats=-sats, ref_type="withdrawal", ref_id=w.id, created_at=now))
    s.flush()
    return {"withdrawal": withdrawal_view(w), "balance_sats": balance(s), "replayed": False}, 201


# ---------------- status tracking ----------------
def _refund(s: Session, w: Withdrawal, reason: str):
    w.status, w.failure_reason = "failed", reason
    s.add(SatsLedger(id=new_id("l"), delta_sats=w.sats, ref_type="withdrawal_refund", ref_id=w.id, created_at=iso()))


def _set_confirmations(w: Withdrawal, conf: int, times: list[str] | None = None):
    conf = max(0, min(conf, settings.REQUIRED_CONFIRMATIONS))
    if conf == w.confirmations:
        return
    ts = json.loads(w.confirmation_times or "[]")
    while len(ts) < conf:
        ts.append(times[len(ts)] if times and len(times) > len(ts) else iso())
    w.confirmation_times = json.dumps(ts)
    w.confirmations = conf
    if conf >= settings.REQUIRED_CONFIRMATIONS:
        w.status, w.confirmed_at = "confirmed", iso()


def advance(s: Session, w: Withdrawal):
    if w.status in ("confirmed", "failed"):
        return
    now = clock.now()
    age = (now - parse_iso(w.broadcast_at or w.created_at)).total_seconds()
    if w.simulated:
        n = int(age // settings.SIM_CONFIRM_INTERVAL_S)
        base = parse_iso(w.broadcast_at)
        times = [iso(base + timedelta(seconds=(i + 1) * settings.SIM_CONFIRM_INTERVAL_S)) for i in range(min(n, 3))]
        _set_confirmations(w, n, times)
        return
    if w.last_checked_at and (now - parse_iso(w.last_checked_at)).total_seconds() < settings.STATUS_POLL_S:
        return
    w.last_checked_at = iso(now)
    try:
        st = external.mempool_tx_status(w.txid)
        if st.get("confirmed"):
            w.block_height = st.get("block_height")
            tip = external.mempool_tip_height()
            _set_confirmations(w, tip - int(w.block_height) + 1)
    except external.UpstreamError as e:
        # 交易從網路上消失且超過 24 小時 → 失敗並退回帳本
        if e.code == "NOT_FOUND" and age > 24 * 3600:
            _refund(s, w, "DROPPED_24H")


def get(s: Session, wid: str) -> dict:
    w = s.get(Withdrawal, wid)
    if w is None:
        raise ApiError(404, "NOT_FOUND", "Withdrawal not found", "找不到此提領")
    advance(s, w)
    s.flush()
    return {"withdrawal": withdrawal_view(w)}


def list_all(s: Session) -> dict:
    ws = s.query(Withdrawal).order_by(Withdrawal.created_at.desc()).all()
    for w in ws:
        advance(s, w)
    s.flush()
    return {"withdrawals": [withdrawal_view(w) for w in ws], "balance_sats": balance(s)}
