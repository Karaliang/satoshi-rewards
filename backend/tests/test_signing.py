"""Live-mode signing path, fully offline: throwaway random key, fake UTXOs, broadcast stubbed.
Nothing here touches the network or any real wallet."""
import io
import secrets

from embit import ec
from embit.networks import NETWORKS
from embit.script import address_to_scriptpubkey, p2pkh_from_p2wpkh, p2wpkh
from embit.transaction import SIGHASH, Transaction

from app.config import settings
from app.services import external, withdraw

TO = "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"


def test_build_sign_offline(stubs, monkeypatch):
    key = ec.PrivateKey(secrets.token_bytes(32))
    monkeypatch.setattr(settings, "PLATFORM_WIF", key.wif(NETWORKS["test"]))
    spk = p2wpkh(key.get_public_key())
    my_addr = spk.address(NETWORKS["test"])
    utxos = [{"txid": secrets.token_hex(32), "vout": 1, "value": 30_000, "status": {"confirmed": True}},
             {"txid": secrets.token_hex(32), "vout": 0, "value": 80_000, "status": {"confirmed": True}}]
    sent = {}
    monkeypatch.setattr(external, "mempool_utxos", lambda a: utxos if a == my_addr else [])

    def fake_broadcast(raw):
        sent["raw"] = raw
        return Transaction.read_from(io.BytesIO(bytes.fromhex(raw))).txid().hex()

    monkeypatch.setattr(external, "mempool_broadcast", fake_broadcast)

    r = withdraw.build_and_broadcast(TO, 50_000, 2)
    tx = Transaction.read_from(io.BytesIO(bytes.fromhex(sent["raw"])))
    assert r["txid"] == tx.txid().hex()
    # largest confirmed UTXO alone covers it → 1 input, 2 outputs, 141 vB (matches 計畫書 3.8)
    assert len(tx.vin) == 1 and len(tx.vout) == 2 and r["vbytes"] == 141 and r["fee_sats"] == 282
    assert tx.vout[0].value == 49_718 and tx.vout[0].script_pubkey.data == address_to_scriptpubkey(TO).data
    assert tx.vout[1].value == 80_000 - 50_000 and tx.vout[1].script_pubkey.data == spk.data  # change back to platform
    # signature verifies against the BIP-143 sighash
    sig_der, pub_sec = tx.vin[0].witness.items
    assert sig_der[-1] == SIGHASH.ALL and pub_sec == key.get_public_key().sec()
    h = tx.sighash_segwit(0, p2pkh_from_p2wpkh(spk), 80_000)
    assert key.get_public_key().verify(ec.Signature.parse(sig_der[:-1]), h)


def test_platform_funds_low(stubs, monkeypatch):
    key = ec.PrivateKey(secrets.token_bytes(32))
    monkeypatch.setattr(settings, "PLATFORM_WIF", key.wif(NETWORKS["test"]))
    monkeypatch.setattr(external, "mempool_utxos", lambda a: [{"txid": "00" * 32, "vout": 0, "value": 1000, "status": {}}])
    try:
        withdraw.build_and_broadcast(TO, 50_000, 2)
        raise AssertionError("should fail")
    except Exception as e:  # noqa: BLE001
        assert getattr(e, "code", "") == "PLATFORM_FUNDS_LOW"
