"""Satoshi Rewards backend — FastAPI.

Run locally:  uvicorn app.main:app --reload --port 8000     → Swagger UI at http://localhost:8000/docs
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse

from .api import router
from .config import settings
from .db import session_scope
from .services import seed
from .util import ApiError

log = logging.getLogger("satoshi")

AMOUNT_FIELDS = {"points", "sats", "points_per_month"}


@asynccontextmanager
async def lifespan(_: FastAPI):
    seed.create_all()
    with session_scope() as s:
        seed.ensure_seeded(s)
    log.info("withdraw mode: %s", "LIVE (testnet)" if settings.withdraw_live else "simulate")
    yield


app = FastAPI(
    title="Satoshi Rewards API",
    description="金融回饋點數轉換比特幣平台 — 比特幣經濟學期末專題（模擬環境）。規格見 docs/API.md。",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Demo-Pin"],
)


@app.exception_handler(ApiError)
async def api_error_handler(_: Request, exc: ApiError):
    return JSONResponse(exc.body(), status_code=exc.status)


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errs = exc.errors()
    field = str(errs[0]["loc"][-1]) if errs and errs[0].get("loc") else ""
    if field in AMOUNT_FIELDS:
        body = ApiError(422, "INVALID_AMOUNT", f"{field} must be a whole number", f"{field} 須為整數", field=field).body()
    elif field == "idempotency_key":
        body = ApiError(422, "MISSING_IDEMPOTENCY_KEY", "idempotency_key is required", "缺少冪等鍵 idempotency_key").body()
    else:
        body = ApiError(422, "INVALID_PARAM", f"Invalid parameter: {field or 'body'}", f"參數錯誤：{field or 'body'}", field=field).body()
    return JSONResponse(body, status_code=422)


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("unhandled error")
    return JSONResponse(ApiError(500, "INTERNAL", "Internal server error", "系統錯誤").body(), status_code=500)


@app.get("/", include_in_schema=False)
def root():
    return RedirectResponse("/docs")


app.include_router(router)
