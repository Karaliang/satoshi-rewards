"""Data model（計畫書 3.5）.

Money columns are stored as TEXT holding exact decimal strings ("1180.00"), never floats.
Timestamps are ISO-8601 UTC strings ("2026-12-03T06:32:05.000Z") so they sort lexically.
"""
from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


class PointSource(Base):
    __tablename__ = "point_sources"
    code: Mapped[str] = mapped_column(String(20), primary_key=True)
    name: Mapped[str] = mapped_column(String(60))
    name_zh: Mapped[str] = mapped_column(String(60))
    value_per_point: Mapped[str] = mapped_column(String(20))
    min_redeem: Mapped[int] = mapped_column(Integer)
    fee_rate: Mapped[str] = mapped_column(String(20))
    fixed_fee: Mapped[str] = mapped_column(String(20))
    color: Mapped[str] = mapped_column(String(20), default="bank")


class PointBalance(Base):
    __tablename__ = "point_balances"
    source_code: Mapped[str] = mapped_column(ForeignKey("point_sources.code", ondelete="CASCADE"), primary_key=True)
    balance: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[str | None] = mapped_column(String(10), nullable=True)


class Quote(Base):
    __tablename__ = "quotes"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    price_twd: Mapped[str] = mapped_column(String(30))
    source: Mapped[str] = mapped_column(String(20))  # coingecko | fixed
    fetched_at: Mapped[str] = mapped_column(String(30))
    expires_at: Mapped[str] = mapped_column(String(30))
    source_code: Mapped[str | None] = mapped_column(String(20), nullable=True)
    points: Mapped[int | None] = mapped_column(Integer, nullable=True)
    used: Mapped[bool] = mapped_column(Boolean, default=False)
    fallback_reason: Mapped[str | None] = mapped_column(String(40), nullable=True)


class Redemption(Base):
    __tablename__ = "redemptions"
    __table_args__ = (UniqueConstraint("idempotency_key"),)
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    source_code: Mapped[str] = mapped_column(String(20))
    points: Mapped[int] = mapped_column(Integer)
    gross: Mapped[str] = mapped_column(String(30))
    fee: Mapped[str] = mapped_column(String(30))
    fixed_fee: Mapped[str] = mapped_column(String(30))
    net: Mapped[str] = mapped_column(String(30))
    quote_id: Mapped[str] = mapped_column(String(20))
    price_twd: Mapped[str] = mapped_column(String(30))
    quote_source: Mapped[str] = mapped_column(String(20))
    sats: Mapped[int] = mapped_column(Integer)
    dust_sats: Mapped[str] = mapped_column(String(10))
    cost_ratio: Mapped[str] = mapped_column(String(10))
    idempotency_key: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(20), default="completed")
    created_at: Mapped[str] = mapped_column(String(30))


class SatsLedger(Base):
    """Append-only. balance = SUM(delta_sats). Corrections are new reversing rows."""
    __tablename__ = "sats_ledger"
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    delta_sats: Mapped[int] = mapped_column(Integer)
    ref_type: Mapped[str] = mapped_column(String(30))  # redemption | withdrawal | withdrawal_refund
    ref_id: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[str] = mapped_column(String(30))


class Withdrawal(Base):
    __tablename__ = "withdrawals"
    __table_args__ = (UniqueConstraint("idempotency_key"),)
    id: Mapped[str] = mapped_column(String(20), primary_key=True)
    address: Mapped[str] = mapped_column(String(100))
    address_type: Mapped[str] = mapped_column(String(20))
    sats: Mapped[int] = mapped_column(Integer)
    fee_rate: Mapped[int] = mapped_column(Integer)
    tx_vbytes: Mapped[int] = mapped_column(Integer)
    fee_sats: Mapped[int] = mapped_column(Integer)
    amount_received: Mapped[int] = mapped_column(Integer)
    fee_source: Mapped[str] = mapped_column(String(20))
    txid: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(20))  # pending | broadcast | confirmed | failed
    confirmations: Mapped[int] = mapped_column(Integer, default=0)
    confirmation_times: Mapped[str] = mapped_column(Text, default="[]")  # JSON list
    block_height: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_at: Mapped[str] = mapped_column(String(30))
    broadcast_at: Mapped[str | None] = mapped_column(String(30), nullable=True)
    confirmed_at: Mapped[str | None] = mapped_column(String(30), nullable=True)
    last_checked_at: Mapped[str | None] = mapped_column(String(30), nullable=True)
    failure_reason: Mapped[str | None] = mapped_column(String(60), nullable=True)
    idempotency_key: Mapped[str] = mapped_column(String(80))
    simulated: Mapped[bool] = mapped_column(Boolean, default=True)
    network: Mapped[str] = mapped_column(String(20))


class PriceHistory(Base):
    __tablename__ = "price_history"
    date: Mapped[str] = mapped_column(String(10), primary_key=True)  # YYYY-MM-DD
    close_twd: Mapped[str] = mapped_column(String(30))


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
