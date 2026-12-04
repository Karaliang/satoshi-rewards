"""計畫書 6.1 單元測試 T1–T11 + 帳本一致性 + 回測可重現性（API 層級）。"""
import random
import uuid

from app.config import settings
from tests.conftest import advance_clock

GOOD_ADDR = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"  # BIP-173 test vector (testnet P2WPKH)


def code(r):
    return r.json()["error"]["code"]


def preview(c, src, pts):
    return c.post("/api/redeem/preview", json={"source_code": src, "points": pts})


def test_t1_pay_1200(client):
    r = preview(client, "pay", 1200).json()
    assert r["sats"] == 39597 and r["dust_sats"] == "0.32" and r["cost_ratio"] == "0.0167" and r["price_twd"] == 2980000


def test_t2_zero_points(client):
    r = preview(client, "pay", 0)
    assert r.status_code == 422 and code(r) == "INVALID_AMOUNT"


def test_t3_below_minimum(client):
    assert code(preview(client, "bank", 3200)) == "BELOW_MINIMUM"


def test_t4_insufficient_points(client):
    assert code(preview(client, "pay", 1201)) == "INSUFFICIENT_POINTS"


def test_t5_zero_sats(client):
    client.post("/api/points/import", json={"sources": [
        {"code": "tiny", "name": "Tiny", "value_per_point": "0.02", "min_redeem": 1, "fixed_fee": "2.00", "balance": 101}]})
    assert code(preview(client, "tiny", 101)) == "ZERO_SATS"


def test_t6_quote_expired(client):
    q = preview(client, "pay", 1200).json()
    advance_clock(61)
    r = client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": str(uuid.uuid4())})
    assert r.status_code == 409 and code(r) == "QUOTE_EXPIRED"


def test_t7_idempotent_confirm(client):
    q = preview(client, "pay", 1200).json()
    key = str(uuid.uuid4())
    a = client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": key})
    b = client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": key})
    assert a.status_code == 201 and b.status_code == 200 and b.json()["replayed"] is True
    assert a.json()["redemption"]["id"] == b.json()["redemption"]["id"]
    led = client.get("/api/ledger").json()
    assert led["redemption_count"] == 3 and led["balance_sats"] == 124737
    assert (led["points_value_redeemed"], led["fees_paid"], led["fee_ratio"]) == ("3750.00", "62.25", "0.0166")


def test_t7b_same_quote_other_key_is_duplicate(client):
    q = preview(client, "pay", 1200).json()
    client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": str(uuid.uuid4())})
    r = client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": str(uuid.uuid4())})
    assert code(r) == "DUPLICATE_SUBMISSION"


def test_t8_coingecko_failure_falls_back(client, stubs):
    client.post("/api/admin/quote-mode", json={"mode": "live"})
    assert client.get("/api/quote?refresh=1").json()["source"] == "coingecko"
    stubs.coingecko_fail = True
    q = client.get("/api/quote?refresh=1").json()
    assert q["source"] == "fixed" and q["price_twd"] == "2980000" and q["fallback_reason"] == "UPSTREAM_TIMEOUT"


def test_t9_backtest_reproducible_and_matches_design(client):
    p = {"points_per_month": 1000, "period": "illustrative_up", "expiry_rate": "0.10", "scenario": "0"}
    a, b = client.post("/api/backtest", json=p).json(), client.post("/api/backtest", json=p).json()
    assert a == b
    assert a["results"]["A"]["sats"] == 401975 and a["results"]["B"]["sats"] == 396577
    assert a["results"]["C"]["value_twd"] == "10800.00" and a["diff_a_vs_b"] == "160.87" and a["best"] == "A"


def test_backtest_independent_recalculation(client):
    """回測可重現性：以獨立計算重算三種策略，誤差 < NT$1。"""
    from app.services.seed import ILLUSTRATIVE
    from tests.test_convert import oracle
    r = client.post("/api/backtest", json={"period": "illustrative_up"}).json()
    closes = [int(x) for x in ILLUSTRATIVE["illustrative_up"]["closes"]]
    sats_a = sum(oracle(1000, 100, p)[0] for p in closes)
    sats_b = oracle(12000, 100, closes[-1])[0]
    assert abs(sats_a * closes[-1] / 1e8 - float(r["results"]["A"]["value_twd"])) < 1
    assert abs(sats_b * closes[-1] / 1e8 - float(r["results"]["B"]["value_twd"])) < 1


def test_backtest_coingecko_offline_falls_back(client):
    r = client.post("/api/backtest", json={"period": "coingecko_12m"}).json()
    # stub is offline → bundled CSV (if present) or illustrative data, never an error
    assert r["price_source"] in ("coingecko", "illustrative") and len(r["months"]) == 12


def test_t10_below_min_withdraw(client):
    r = client.post("/api/withdraw", json={"address": GOOD_ADDR, "sats": 999, "idempotency_key": "w-t10-0001"})
    assert code(r) == "BELOW_MIN_WITHDRAW"


def test_t11_invalid_addresses(client):
    for addr in ["bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4", "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsy",
                 "1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2", ""]:
        r = client.post("/api/withdraw", json={"address": addr, "sats": 5000, "idempotency_key": "w-t11-" + uuid.uuid4().hex[:8]})
        assert code(r) == "INVALID_ADDRESS", addr


def test_withdraw_simulated_flow(client):
    r = client.post("/api/withdraw", json={"address": GOOD_ADDR, "sats": 50000, "idempotency_key": "w-sim-0001"})
    w = r.json()["withdrawal"]
    assert r.status_code == 201 and w["simulated"] is True and w["fee_sats"] == 282 and w["amount_received"] == 49718
    assert r.json()["balance_sats"] == 85140 - 50000
    advance_clock(settings.SIM_CONFIRM_INTERVAL_S * 3 + 1)
    w2 = client.get(f"/api/withdraw/{w['id']}").json()["withdrawal"]
    assert w2["status"] == "confirmed" and w2["confirmations"] == 3
    again = client.post("/api/withdraw", json={"address": GOOD_ADDR, "sats": 50000, "idempotency_key": "w-sim-0001"})
    assert again.json()["replayed"] is True and client.get("/api/ledger").json()["balance_sats"] == 35140


def test_withdraw_insufficient_sats(client):
    r = client.post("/api/withdraw", json={"address": GOOD_ADDR, "sats": 999_999, "idempotency_key": "w-big-0001"})
    assert code(r) == "INSUFFICIENT_SATS"


def test_demo_pin(client, monkeypatch):
    monkeypatch.setattr(settings, "DEMO_PIN", "2222")
    body = {"address": GOOD_ADDR, "sats": 5000, "idempotency_key": "w-pin-0001"}
    assert code(client.post("/api/withdraw", json=body)) == "PIN_REQUIRED"
    assert code(client.post("/api/withdraw", json=body, headers={"X-Demo-Pin": "0000"})) == "INVALID_PIN"
    assert client.post("/api/withdraw", json=body, headers={"X-Demo-Pin": "2222"}).status_code == 201
    assert code(client.post("/api/admin/reset")) == "PIN_REQUIRED"


def test_ledger_consistency_100_random(client):
    """帳本一致性：100 次隨機兌換（含重送），帳本加總與點數扣減交叉核對，0 筆差異。"""
    init = {"pay": 2_000_000, "mart": 4_000_000, "bank": 20_000_000}
    client.post("/api/points/import", json={"sources": [{"code": k, "balance": v, "expires_at": "2027-12-31"} for k, v in init.items()]})
    start = client.get("/api/ledger").json()["balance_sats"]
    rnd = random.Random(42)
    mins = {"pay": 100, "mart": 3500, "bank": 5000}
    used, got, done = dict.fromkeys(init, 0), 0, 0
    for i in range(100):
        src = rnd.choice(list(init))
        pts = mins[src] + rnd.randrange(15000)
        q = preview(client, src, pts).json()
        key = f"ledger-{i:06d}"
        r = client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": key})
        if rnd.random() < 0.2:
            client.post("/api/redeem/confirm", json={"quote_id": q["quote_id"], "idempotency_key": key})
        assert r.status_code == 201
        done += 1
        used[src] += pts
        got += r.json()["redemption"]["sats"]
    led = client.get("/api/ledger").json()
    pts_now = {x["code"]: x["balance"] for x in client.get("/api/points").json()["sources"]}
    assert done == 100 and led["balance_sats"] == start + got
    assert all(pts_now[k] == init[k] - used[k] for k in init)


def test_import_validation(client):
    r = client.post("/api/points/import", json={"sources": [{"code": "new", "balance": 10}]})
    assert code(r) == "INVALID_IMPORT"
