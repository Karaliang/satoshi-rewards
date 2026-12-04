# Satoshi Rewards — API 規格（v1.0）

本文件分兩部分：

1. **外部 API**：專案需要串接的公開服務（CoinGecko、mempool.space）。
2. **內部 API**：後端（FastAPI）要實作的 `/api/*` 端點。前端已完全依此規格開發；目前由 `js/mock-server.js` 在瀏覽器內模擬，後端完成後只需在 `js/config.js` 設定 `API_BASE`。

---

## 一、外部 API（需要串接的服務）

全部是**免費、免金鑰、支援 CORS 的公開 GET 端點**，不需要另外申請。

### 1. CoinGecko（Phase 1：BTC/TWD 報價與歷史價格）

| 用途 | 端點 | 本專案使用的參數 |
|---|---|---|
| 即時報價（FR3） | `GET https://api.coingecko.com/api/v3/simple/price` | `ids=bitcoin&vs_currencies=twd&include_last_updated_at=true` |
| 回測歷史價格（FR7） | `GET https://api.coingecko.com/api/v3/coins/bitcoin/market_chart` | `vs_currency=twd&days=365&interval=daily` |

回應範例：

```json
// simple/price
{ "bitcoin": { "twd": 2980000, "last_updated_at": 1764743525 } }

// market_chart（prices 為 [毫秒時間戳, 價格]）
{ "prices": [[1733270400000, 3123456.78], ...], "market_caps": [...], "total_volumes": [...] }
```

規則與注意事項：

- **呼叫上限**：未帶金鑰的公開 API 約每分鐘 5–15 次（依流量浮動），超過會回 `429`。所以後端必須**快取 60 秒**（FR3）。
- **選用 Demo key**：到 CoinGecko 官網免費申請「Demo API key」可提高上限。用 query string `x_cg_demo_api_key=<key>` 傳送（前端在 `config.js` 的 `COINGECKO_API_KEY`），後端也可以改用 header `x-cg-demo-api-key`。
- **歷史資料**：公開 API 最多只能查過去 365 天，所以計畫書的「預先下載 CSV」（`backend/data/price_history.csv`）是必要的備援。取每月最後一日收盤價：同一個月份的多筆日資料取最後一筆。
- **失敗備援（US5 / T8）**：逾時（建議 5 秒）、`429`、`5xx` 或格式錯誤 → 改用固定展示報價 `NT$2,980,000`，`source = "fixed"`，並在回應附上 `fallback_reason`。

### 2. mempool.space testnet4（Phase 2：費率、廣播、確認追蹤）

Base URL：`https://mempool.space/testnet4/api`

| 用途 | 方法與路徑 | 回應 |
|---|---|---|
| 建議費率 | `GET /v1/fees/recommended` | `{ fastestFee, halfHourFee, hourFee, economyFee, minimumFee }`（sat/vB） |
| 廣播交易 | `POST /tx`（body 為原始交易 hex，`Content-Type: text/plain`） | 成功回傳 txid（純文字） |
| 交易狀態 | `GET /tx/{txid}/status` | `{ confirmed, block_height, block_hash, block_time }` |
| 最新區塊高度 | `GET /blocks/tip/height` | 數字（純文字） |
| 地址 UTXO（平台錢包選幣用） | `GET /address/{address}/utxo` | `[{ txid, vout, value, status }]` |
| 瀏覽器頁面 | `https://mempool.space/testnet4/tx/{txid}` | 給使用者點開查詢 |

規則：

- 費率採 `halfHourFee`（約 30 分鐘確認）；手續費 = 費率 × 141 vB（1 input / 2 outputs 的 P2WPKH）。
- 確認數 = `tip_height − block_height + 1`；每 30 秒查一次，**3 次確認**標示完成。
- 簽署（embit）與私鑰只在後端，私鑰放 `.env`，不得進 Git、不得傳到前端。
- 若 testnet4 測試幣取得困難，改用 signet：Base URL 換成 `https://mempool.space/signet/api`，地址前綴仍是 `tb1`。

---

## 二、內部 API（後端要實作）

### 共通規則

- 所有金額欄位以**字串**傳遞十進位數（例：`"1180.00"`），後端用 Python `Decimal`，**不得用 float**。`sats` 一律為整數、**無條件捨去**。
- 時間一律 ISO 8601（UTC），例：`"2026-12-03T06:32:05.000Z"`。
- 錯誤格式（前端也接受 FastAPI 的 `{"detail": {...}}`）：

```json
{ "error": { "code": "BELOW_MINIMUM", "message": "Below the minimum of 5,000 points", "message_zh": "未達最低兌換門檻 5,000 點" } }
```

| HTTP | code | 何時 |
|---|---|---|
| 404 | `SOURCE_NOT_FOUND` / `QUOTE_NOT_FOUND` / `NOT_FOUND` | 找不到資源 |
| 409 | `QUOTE_EXPIRED` | 確認時報價已超過 60 秒（T6） |
| 409 | `DUPLICATE_SUBMISSION` | 同一個 quote 已被另一個冪等鍵成交 |
| 422 | `INVALID_AMOUNT` | 點數 ≤ 0 或非整數（T2） |
| 422 | `BELOW_MINIMUM` | 未達最低兌換門檻（T3） |
| 422 | `INSUFFICIENT_POINTS` | 點數餘額不足（T4） |
| 422 | `ZERO_SATS` | 換算結果為 0 sats（T5） |
| 422 | `POINTS_EXPIRED` | 點數已過期 |
| 422 | `MISSING_IDEMPOTENCY_KEY` | 沒帶冪等鍵 |
| 422 | `INVALID_ADDRESS` | 非 testnet 地址（T11），`reason`: `mainnet` / `checksum` / `not_testnet` / `format` |
| 422 | `BELOW_MIN_WITHDRAW` | 提領低於 1,000 sats（T10） |
| 422 | `BELOW_DUST` | 扣掉網路費後低於 546 sats |
| 422 | `INSUFFICIENT_SATS` | sats 餘額不足 |
| 422 | `INVALID_IMPORT` / `INVALID_PARAM` | 匯入或參數格式錯 |
| 401 | `PIN_REQUIRED` / `INVALID_PIN` | 後端設定了 `DEMO_PIN`，提領與重置需帶 header `X-Demo-Pin` |
| 429 | `RATE_LIMITED` | 真實上鏈提領超過每小時上限（`WITHDRAW_MAX_PER_HOUR`） |
| 502 | `BROADCAST_FAILED` | mempool.space 拒絕廣播（sats 不扣） |
| 502 | `UPSTREAM_ERROR` / `UPSTREAM_TIMEOUT` | 外部 API 失敗（報價會自動退回固定報價，不會出現此錯誤） |
| 503 | `PLATFORM_FUNDS_LOW` | 平台測試網錢包餘額不足，請到 faucet 補幣 |
| 500 | `INTERNAL` | 未預期錯誤 |

### `GET /api/health` — 健康檢查

```json
{ "status": "ok", "quote_mode": "fixed", "withdraw_mode": "simulate", "network": "testnet4", "pin_required": false }
```

`withdraw_mode`：`simulate`（沒有 `PLATFORM_WIF`，不上鏈）或 `live`（真的簽署並廣播到 testnet4）。

### 換算規則（計畫書 3.3）

```
gross = P × v
fee   = round_half_up(gross × f, 2)        # f = 0.015
net   = gross − fee − c                     # c = 2.00
sats  = floor(net ÷ S × 10^8)              # S = BTC/TWD
dust  = (net ÷ S × 10^8) − sats            # 顯示到小數 2 位（四捨五入），不入帳
cost_ratio = (fee + c) ÷ gross              # 4 位小數
```

> 計畫書未規定手續費的進位方式，這裡採「四捨五入到分」，請組員確認。

---

### `GET /api/points` — 點數來源、餘額與狀態（FR1、FR2）

```json
{
  "sources": [
    {
      "code": "pay", "name": "Pay Points", "name_zh": "支付點", "color": "pay",
      "value_per_point": "1.00", "min_redeem": 100, "fee_rate": "0.015", "fixed_fee": "2.00",
      "balance": 1200, "expires_at": "2026-12-31",
      "value_twd": "1200.00", "days_left": 28, "expiring_soon": true,
      "meets_minimum": true, "shortfall": 0
    }
  ],
  "total_value_twd": "3270.00",
  "as_of": "2026-12-03T06:32:05.000Z"
}
```

`expiring_soon` = 30 天內到期；`shortfall` = 距最低門檻還差幾點。

### `POST /api/points/import` — 匯入模擬點數（FR1）

```json
{
  "mode": "merge",                       // merge：只更新列出的；replace：全部取代
  "sources": [
    { "code": "pay", "balance": 1200, "expires_at": "2026-12-31" },
    { "code": "air", "name": "Air Miles", "name_zh": "航空哩程", "value_per_point": "0.30",
      "min_redeem": 2000, "fee_rate": "0.015", "fixed_fee": "2.00", "balance": 5000, "expires_at": "2027-09-30" }
  ]
}
```

新的 `code` 必須提供 `name`、`value_per_point`、`min_redeem`。回應：`{ "imported": 2, "sources": [...] }`。

### `GET /api/quote` — 目前報價（FR3）

Query：`refresh=1` 可略過快取。

```json
{ "price_twd": "2980000", "source": "fixed", "fetched_at": "...", "mode": "fixed", "cache_age_s": 0, "fallback_reason": null }
```

`source`：`coingecko` 或 `fixed`；`mode`：目前設定（見 admin）。

### `POST /api/redeem/preview` — 成本拆解並鎖價（FR4）

Request：`{ "source_code": "pay", "points": 1200 }`

Response（與計畫書 3.6 範例相同，另加幾個前端需要的欄位）：

```json
{
  "quote_id": "q_7f3c", "price_twd": 2980000, "quote_source": "fixed", "quote_fetched_at": "...",
  "fallback_reason": null, "source_code": "pay", "points": 1200,
  "value_per_point": "1.00", "fee_rate": "0.015",
  "gross": "1200.00", "fee": "18.00", "fixed_fee": "2.00", "net": "1180.00",
  "sats": 39597, "dust_sats": "0.32", "cost_ratio": "0.0167",
  "expires_in": 60, "expires_at": "..."
}
```

後端要把 `quote_id ↔ (source_code, points, price_twd, expires_at)` 存進 `quotes` 表。

### `POST /api/redeem/confirm` — 成交（FR5）

Request：`{ "quote_id": "q_7f3c", "idempotency_key": "<uuid v4>" }`

處理順序（計畫書第 9、10 步）：

1. 若 `idempotency_key` 已存在 → 直接回傳那一筆，`replayed: true`（T7）。
2. 檢查 quote 存在、未使用、未過期（T6）。
3. **重新檢查**餘額與門檻。
4. **同一筆資料庫交易**：扣點 → 寫 `redemptions` → 寫 `sats_ledger(+sats)` → 標記 quote 已使用。

`redemptions.idempotency_key` 要加 **UNIQUE** 約束。回應（201，重送時 200）：

```json
{ "redemption": { "id": "r_...", "source_code": "pay", "points": 1200, "gross": "1200.00", "fee": "18.00",
  "fixed_fee": "2.00", "net": "1180.00", "quote_id": "q_7f3c", "price_twd": "2980000", "quote_source": "fixed",
  "sats": 39597, "dust_sats": "0.32", "cost_ratio": "0.0167", "idempotency_key": "...", "status": "completed",
  "created_at": "...", "source_name": "Pay Points", "source_name_zh": "支付點", "color": "pay" },
  "balance_sats": 124737, "replayed": false }
```

### `GET /api/ledger` — sats 餘額與交易紀錄（FR6）

Query：`type=redeem|withdraw`（省略為全部）。

```json
{
  "balance_sats": 124737,
  "points_value_redeemed": "3750.00", "fees_paid": "62.25", "fee_ratio": "0.0166",
  "redemption_count": 3, "withdrawn_sats": 0,
  "by_source": { "pay": 65367, "mart": 59370 },
  "sources": [{ "code": "pay", "name": "Pay Points", "name_zh": "支付點", "color": "pay" }],
  "entries": [
    { "id": "l_...", "delta_sats": 39597, "ref_type": "redemption", "ref_id": "r_...", "created_at": "...",
      "type": "redeem", "detail": { /* redemption 物件 */ } }
  ]
}
```

帳本只新增不修改；`balance_sats = Σ delta_sats`。`type`：`redeem` / `withdraw` / `refund`。

### `POST /api/backtest` — 三種策略回測（FR7、FR8）

Request：

```json
{ "source_code": "pay", "points_per_month": 1000, "period": "illustrative_up", "expiry_rate": "0.10", "scenario": "0" }
```

- `period`：`coingecko_12m`（真實資料，失敗則退回示意資料並附 `fallback_reason`）、`illustrative_up`、`illustrative_down`。
- `scenario`：`"-0.30"` / `"0"` / `"0.30"`，以「最後一個月價格 × (1 + scenario)」重新計價持有的 sats。

計算：A 每月兌換 `points_per_month`；B 持有點數、最後一個月一次兌換；C 不兌換，價值 = 累積點數 × v × (1 − expiry_rate)。

```json
{
  "params": { ... }, "price_source": "illustrative", "fallback_reason": null,
  "months": ["2026-01", "...", "2026-12"], "prices": ["2820000", "..."], "scenario_price": "2980000",
  "series": { "A": ["983.00", "..."], "B": ["1000.00", "..."], "C": ["900.00", "..."] },
  "results": {
    "A": { "value_twd": "11978.86", "sats": 401975, "fees_twd": "204.00" },
    "B": { "value_twd": "11817.99", "sats": 396577, "fees_twd": "182.00", "redeemed": true },
    "C": { "value_twd": "10800.00", "points_left": 10800, "expired_points": 1200 }
  },
  "diff_a_vs_b": "160.87", "best": "A", "note": "Past performance does not predict future results."
}
```

### `GET /api/withdraw/fee-estimate` — 提領費用估算（P2，規格補充）

```json
{ "fee_rate": 2, "tx_vbytes": 141, "fee_sats": 282, "source": "mempool.space", "target": "halfHourFee", "min_withdraw_sats": 1000,
  "mode": "simulate", "network": "testnet4" }
```

`source` 為 `fallback` 時表示 mempool.space 失敗，改用 2 sat/vB。

### `POST /api/withdraw` — 建立並廣播提領（FR9）

Request：`{ "address": "tb1q...", "sats": 50000, "idempotency_key": "<uuid>" }`

1. 地址驗證（bech32/bech32m、`tb` 前綴）→ 2. 最低 1,000 sats → 3. 查費率 → 4. 檢查餘額 → 5. 以 embit 簽署、POST 到 mempool.space `/tx` → 6. **廣播成功才**在同一筆交易內寫 `withdrawals` 與 `sats_ledger(−sats)`。

```json
{ "withdrawal": { "id": "w_...", "address": "tb1q...", "address_type": "P2WPKH", "sats": 50000, "fee_rate": 2,
  "tx_vbytes": 141, "fee_sats": 282, "amount_received": 49718, "txid": "7f3c9a...e21b04",
  "status": "broadcast", "confirmations": 0, "created_at": "...", "broadcast_at": "...", "confirmed_at": null,
  "simulated": false, "network": "testnet4" },
  "balance_sats": 74737, "replayed": false }
```

> 後端沒有設定 `PLATFORM_WIF`（模擬模式）時，或使用瀏覽器內的模擬後端時，會回傳 `simulated: true` 與隨機 txid（每 15 秒增加一次確認），畫面會清楚標示「模擬廣播」，不會當成真實交易。

### `GET /api/withdraw/platform` — 平台錢包資訊（規格補充）

`{ "mode": "live", "network": "testnet4", "address": "tb1q...", "balance_sats": 120000 }`；模擬模式下 `address`、`balance_sats` 為 `null`。不會回傳私鑰。

### `GET /api/withdraw/{id}` — 提領狀態與確認數

回傳 `{ "withdrawal": {...} }`。`status`：`pending` → `broadcast` → `confirmed`（≥ 3 確認）；失敗或 24 小時未確認 → `failed`，並寫一筆 `sats_ledger(+sats, ref_type="withdrawal_refund")` 退回。

### `GET /api/withdraw` — 提領列表（規格補充）

`{ "withdrawals": [...], "balance_sats": 74737 }`

### `POST /api/admin/reset` — 重置示範資料

回 `{ "reset": true }`。Demo 前使用。

### `POST /api/admin/quote-mode` — 切換報價模式（規格補充）

Request：`{ "mode": "fixed" | "live" }`。`fixed` 讓數字與 Demo 腳本一致；`live` 使用 CoinGecko（失敗自動退回固定報價）。

---

## 三、FastAPI 實作提示

```python
from decimal import Decimal, ROUND_FLOOR, ROUND_HALF_UP

def convert(points: int, v: Decimal, f: Decimal, c: Decimal, S: Decimal):
    gross = Decimal(points) * v
    fee = (gross * f).quantize(Decimal("0.01"), ROUND_HALF_UP)
    net = gross - fee - c
    exact = max(net, Decimal(0)) * Decimal(100_000_000) / S
    sats = int(exact.to_integral_value(ROUND_FLOOR))
    dust = (exact - sats).quantize(Decimal("0.01"), ROUND_HALF_UP)
    return gross, fee, net, sats, dust
```

- CORS：開發時允許 `http://localhost:8765`（或前端部署網址）。
- 冪等：`redemptions.idempotency_key UNIQUE`、`withdrawals.idempotency_key UNIQUE`。
- 交易：`with session.begin(): ...` 包住扣點與帳本寫入。
- 測試：`tests.html` 的 T1–T11 期望值可直接搬成 pytest。
