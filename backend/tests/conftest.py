"""Test fixtures: fresh SQLite DB per test, external APIs stubbed (no network), controllable clock."""
import os
from datetime import timedelta

import pytest

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")
os.environ["PLATFORM_WIF"] = ""  # tests never touch the real chain
os.environ["DEMO_PIN"] = ""

from fastapi.testclient import TestClient  # noqa: E402

from app import db  # noqa: E402
from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services import external, quote, seed  # noqa: E402
from app.util import clock  # noqa: E402


class Stubs:
    coingecko_fail = False
    spot = "3100000"


@pytest.fixture()
def stubs(monkeypatch, tmp_path):
    db.configure(f"sqlite:///{tmp_path / 'test.db'}")
    seed.create_all()
    with db.session_scope() as s:
        seed.reset(s, keep_settings=False)
    quote.clear_cache()
    st = Stubs()

    def spot():
        if st.coingecko_fail:
            raise external.UpstreamError("UPSTREAM_TIMEOUT")
        return st.spot

    def history(days=365):
        raise external.UpstreamError("UPSTREAM_ERROR", "offline in tests")

    monkeypatch.setattr(external, "coingecko_spot_twd", spot)
    monkeypatch.setattr(external, "coingecko_daily_closes", history)
    monkeypatch.setattr(external, "mempool_fees", lambda: {"halfHourFee": 2})
    monkeypatch.setattr(settings, "PLATFORM_WIF", "")
    monkeypatch.setattr(settings, "DEMO_PIN", "")
    clock.offset = timedelta(0)
    yield st
    clock.offset = timedelta(0)


@pytest.fixture()
def client(stubs):
    with TestClient(app) as c:
        yield c


def advance_clock(seconds: float):
    clock.offset += timedelta(seconds=seconds)
