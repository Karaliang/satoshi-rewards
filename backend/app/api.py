"""/api/* routes（計畫書 3.6 + docs/API.md）. Swagger UI: /docs"""
import secrets
from typing import Any, Literal

from fastapi import APIRouter, Body, Header, Query
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .config import settings
from .db import session_scope, write_lock
from .services import backtest, ledger, points, quote, redeem, seed, withdraw
from .util import ApiError

router = APIRouter(prefix="/api")


def require_pin(pin: str | None):
    """Demo protection: if DEMO_PIN is set, money-moving admin actions need header X-Demo-Pin."""
    if not settings.DEMO_PIN:
        return
    if not pin:
        raise ApiError(401, "PIN_REQUIRED", "Demo PIN required for this action", "此操作需要輸入 Demo 密碼")
    if not secrets.compare_digest(pin, settings.DEMO_PIN):
        raise ApiError(401, "INVALID_PIN", "Wrong demo PIN", "Demo 密碼錯誤")


# ---------- request models (for validation + Swagger docs) ----------
class PreviewIn(BaseModel):
    source_code: str = Field(examples=["pay"])
    points: int = Field(examples=[1200])


class ConfirmIn(BaseModel):
    quote_id: str = Field(examples=["q_7f3c1a2b"])
    idempotency_key: str = Field(examples=["5b0c1c1e-3f5c-4a7b-9d55-2f2f0a6c9e10"])


class BacktestIn(BaseModel):
    source_code: str = "pay"
    points_per_month: int = 1000
    period: Literal["illustrative_up", "illustrative_down", "coingecko_12m"] = "illustrative_up"
    expiry_rate: str = "0.10"
    scenario: str = "0"


class WithdrawIn(BaseModel):
    address: str = Field(examples=["tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"])
    sats: int = Field(examples=[50000])
    idempotency_key: str


class QuoteModeIn(BaseModel):
    mode: Literal["fixed", "live"]


# ---------- health ----------
@router.get("/health", tags=["admin"])
def health():
    with session_scope() as s:
        return {"status": "ok", "quote_mode": quote.get_mode(s),
                "withdraw_mode": "live" if settings.withdraw_live else "simulate", "network": settings.NETWORK,
                "pin_required": bool(settings.DEMO_PIN)}


# ---------- points ----------
@router.get("/points", tags=["points"], summary="點數來源、餘額與狀態（FR1、FR2）")
def get_points():
    with session_scope() as s:
        return points.list_points(s)


@router.post("/points/import", tags=["points"], summary="匯入模擬點數 JSON（FR1）")
def import_points(body: Any = Body(..., examples=[{"mode": "merge", "sources": [{"code": "pay", "balance": 1200, "expires_at": "2026-12-31"}]}])):
    with write_lock, session_scope() as s:
        return points.import_points(s, body)


# ---------- quote ----------
@router.get("/quote", tags=["quote"], summary="目前報價（含來源、時間）（FR3）")
def get_quote(refresh: int = Query(0)):
    with session_scope() as s:
        return quote.current_quote(s, force=bool(refresh))


# ---------- redeem ----------
@router.post("/redeem/preview", tags=["redeem"], summary="成本拆解並鎖價 60 秒（FR4）")
def redeem_preview(body: PreviewIn):
    with session_scope() as s:
        return redeem.preview(s, body.source_code, body.points)


@router.post("/redeem/confirm", tags=["redeem"], summary="以 quote_id 與冪等鍵成交（FR5）")
def redeem_confirm(body: ConfirmIn):
    with write_lock, session_scope() as s:
        data, status = redeem.confirm(s, body.quote_id, body.idempotency_key)
    return JSONResponse(data, status_code=status)


# ---------- ledger ----------
@router.get("/ledger", tags=["ledger"], summary="sats 餘額與交易紀錄（FR6）")
def get_ledger(type: Literal["all", "redeem", "withdraw"] = "all"):  # noqa: A002
    with session_scope() as s:
        return ledger.get_ledger(s, type)


# ---------- backtest ----------
@router.post("/backtest", tags=["backtest"], summary="三種策略回測與價格情境（FR7、FR8）")
def run_backtest(body: BacktestIn):
    with session_scope() as s:
        return backtest.run(s, body.model_dump())


# ---------- withdraw (Phase 2) ----------
@router.get("/withdraw/fee-estimate", tags=["withdraw"], summary="提領費用估算（halfHourFee × 141 vB）")
def withdraw_fee():
    return withdraw.fee_estimate()


@router.get("/withdraw/platform", tags=["withdraw"], summary="平台測試錢包狀態（模式、地址、餘額）")
def withdraw_platform():
    return withdraw.platform_info()


@router.get("/withdraw", tags=["withdraw"], summary="提領列表")
def withdraw_list():
    with write_lock, session_scope() as s:
        return withdraw.list_all(s)


@router.post("/withdraw", tags=["withdraw"], summary="建立並廣播提領（FR9）")
def withdraw_create(body: WithdrawIn, x_demo_pin: str | None = Header(None)):
    require_pin(x_demo_pin)
    with write_lock, session_scope() as s:
        data, status = withdraw.create(s, body.address, body.sats, body.idempotency_key)
    return JSONResponse(data, status_code=status)


@router.get("/withdraw/{withdraw_id}", tags=["withdraw"], summary="查詢提領狀態與確認數")
def withdraw_get(withdraw_id: str):
    with write_lock, session_scope() as s:
        return withdraw.get(s, withdraw_id)


# ---------- admin ----------
@router.post("/admin/reset", tags=["admin"], summary="重置示範資料（Demo 前使用）")
def admin_reset(x_demo_pin: str | None = Header(None)):
    require_pin(x_demo_pin)
    with write_lock, session_scope() as s:
        seed.reset(s)
    quote.clear_cache()
    return {"reset": True}


@router.post("/admin/quote-mode", tags=["admin"], summary="切換報價模式 fixed / live")
def admin_quote_mode(body: QuoteModeIn):
    with session_scope() as s:
        return quote.set_mode(s, body.mode)
