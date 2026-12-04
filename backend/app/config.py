"""Settings, read from environment variables (.env in development, Render dashboard in production).

Secrets (PLATFORM_WIF, DEMO_PIN) only live here — never in Git, never sent to the frontend.
Without PLATFORM_WIF the backend never touches the blockchain: withdrawals are simulated.
"""
import os
from decimal import Decimal
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def _list(name: str, default: str) -> list[str]:
    return [x.strip() for x in os.getenv(name, default).split(",") if x.strip()]


class Settings:
    # ---- database ----
    DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / '.data' / 'satoshi.db'}")

    # ---- CORS: GitHub Pages + local dev ----
    CORS_ORIGINS = _list(
        "CORS_ORIGINS",
        "https://karaliang.github.io,http://localhost:8765,http://127.0.0.1:8765,null",
    )

    # ---- quote (FR3) ----
    COINGECKO_BASE = os.getenv("COINGECKO_BASE", "https://api.coingecko.com/api/v3")
    COINGECKO_API_KEY = os.getenv("COINGECKO_API_KEY", "")
    FIXED_QUOTE_TWD = Decimal(os.getenv("FIXED_QUOTE_TWD", "2980000"))
    DEFAULT_QUOTE_MODE = os.getenv("DEFAULT_QUOTE_MODE", "fixed")  # fixed | live
    QUOTE_CACHE_S = int(os.getenv("QUOTE_CACHE_S", "60"))
    QUOTE_LOCK_S = int(os.getenv("QUOTE_LOCK_S", "60"))
    HTTP_TIMEOUT_S = float(os.getenv("HTTP_TIMEOUT_S", "5"))

    # ---- Phase 2 withdraw (FR9) ----
    NETWORK = os.getenv("NETWORK", "testnet4")  # testnet4 | signet
    MEMPOOL_BASE = os.getenv("MEMPOOL_BASE", "https://mempool.space/testnet4/api")
    PLATFORM_WIF = os.getenv("PLATFORM_WIF", "")  # testnet private key (WIF). Empty → simulate.
    WITHDRAW_MODE = os.getenv("WITHDRAW_MODE", "auto")  # auto | simulate  (auto = live only if PLATFORM_WIF set)
    WITHDRAW_MIN_SATS = int(os.getenv("WITHDRAW_MIN_SATS", "1000"))
    WITHDRAW_TX_VBYTES = int(os.getenv("WITHDRAW_TX_VBYTES", "141"))
    FALLBACK_FEE_RATE = int(os.getenv("FALLBACK_FEE_RATE", "2"))
    MAX_FEE_RATE = int(os.getenv("MAX_FEE_RATE", "50"))  # safety cap, sat/vB
    REQUIRED_CONFIRMATIONS = int(os.getenv("REQUIRED_CONFIRMATIONS", "3"))
    STATUS_POLL_S = int(os.getenv("STATUS_POLL_S", "30"))
    SIM_CONFIRM_INTERVAL_S = int(os.getenv("SIM_CONFIRM_INTERVAL_S", "15"))
    WITHDRAW_MAX_PER_HOUR = int(os.getenv("WITHDRAW_MAX_PER_HOUR", "10"))

    # ---- demo protection: if set, withdraw + reset need header X-Demo-Pin ----
    DEMO_PIN = os.getenv("DEMO_PIN", "")

    @property
    def withdraw_live(self) -> bool:
        return self.WITHDRAW_MODE != "simulate" and bool(self.PLATFORM_WIF)


settings = Settings()
