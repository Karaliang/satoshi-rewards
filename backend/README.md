# Satoshi Rewards — 後端（FastAPI）

實作 `docs/API.md` 的所有端點。前端預設用瀏覽器內的模擬後端，接上這個後端後資料改存在伺服器的 SQLite。

**預設為模擬模式，不會上鏈。** 只有在 `.env`（或 Render 環境變數）設定了 `PLATFORM_WIF` 之後，提領才會真的簽署並廣播到 Bitcoin testnet4。

## 本機執行

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/uvicorn app.main:app --port 8000
```

- API 文件（可直接試打）：http://localhost:8000/docs
- 健康檢查：http://localhost:8000/api/health

前端接上本機後端：另開終端機在 `web/` 執行 `python3 -m http.server 8765`，瀏覽器打開
`http://localhost:8765/?api=http://localhost:8000`（會記住設定）。改回瀏覽器內模擬：`?api=mock`。

## 測試

```bash
.venv/bin/python -m pytest -q
```

涵蓋計畫書 6.1 的 T1–T11、帳本一致性（100 次隨機兌換）、回測可重現性、模擬提領流程、Demo 密碼，以及離線的交易簽署驗證（不連網、不用真錢包）。

## 部署到 Render（免費）

1. 把整個 `web/` 推上 GitHub（`.gitignore` 已排除 `.venv`、`.env`、`.data`）。
2. Render → **New → Blueprint** → 選 `satoshi-rewards` repo，會讀取根目錄的 `render.yaml`。
3. 在 Render 的 Environment 填 `DEMO_PIN`（建議設定，避免陌生人亂按提領）。`PLATFORM_WIF` 先留空 = 模擬模式。
4. 部署完成後得到 `https://xxx.onrender.com`，前端網址加上 `?api=https://xxx.onrender.com` 即可切換。
   想讓所有人預設就用後端：把 `js/config.js` 的 `API_BASE` 改成這個網址。

注意：免費方案閒置 15 分鐘會休眠，下一次請求要等 30–60 秒（前端會顯示「後端伺服器喚醒中」）；
重啟後 SQLite 會被清空並重新寫入示範資料，Demo 足夠使用。

## 開啟真實 testnet4 提領（選用）

1. 產生平台錢包（私鑰只寫入 `.env`，畫面只顯示地址）：
   ```bash
   .venv/bin/python scripts/new_wallet.py
   ```
2. 拿印出的 `tb1...` 地址到 testnet4 faucet 領測試幣（需自己通過驗證碼）。
3. 重新啟動後端，`/api/health` 的 `withdraw_mode` 會顯示 `live`；`/api/withdraw/platform` 可看平台餘額。
4. 部署到 Render 時，自己打開 `.env` 複製 `PLATFORM_WIF` 貼到 Render 的 Environment。

安全守則：私鑰只限測試網、不要上傳 Git、不要貼給任何人或 AI。想暫時關掉上鏈：設定 `WITHDRAW_MODE=simulate`。

## 環境變數

見 `.env.example`。全部都有預設值，不設定也能跑。

| 變數 | 預設 | 說明 |
|---|---|---|
| `DEFAULT_QUOTE_MODE` | `fixed` | `fixed` 固定報價 2,980,000（Demo 可重現）；`live` 用 CoinGecko |
| `CORS_ORIGINS` | GitHub Pages + localhost:8765 | 允許的前端網址 |
| `PLATFORM_WIF` | 空 | 平台測試網私鑰；空 = 模擬提領 |
| `WITHDRAW_MODE` | `auto` | `simulate` 強制模擬 |
| `DEMO_PIN` | 空 | 設定後提領與重置需輸入密碼 |
| `WITHDRAW_MAX_PER_HOUR` | `10` | 真實提領每小時上限 |

## 結構

```
app/
  main.py        FastAPI 入口、CORS、錯誤格式
  api.py         所有 /api 路由
  config.py      環境變數
  db.py models.py SQLAlchemy（SQLite），金額一律以字串存 Decimal
  services/
    convert.py   換算（計畫書 3.3），無 float
    redeem.py    預覽鎖價、成交（冪等、單一交易）
    ledger.py    sats 帳本
    backtest.py  三策略回測
    withdraw.py  提領：地址驗證、費率、embit 簽署、廣播、確認追蹤
    external.py  CoinGecko、mempool.space
data/            示範點數、12 個月歷史價格（CoinGecko 失敗時備援）
scripts/new_wallet.py  產生平台測試網錢包
tests/           pytest
```
