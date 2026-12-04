# Satoshi Rewards — 前端網頁

金融回饋點數轉換比特幣平台（比特幣經濟學期末專題）。依《Satoshi Rewards 實作計畫書 v1.0》與介面設計稿 v2 實作，五個畫面全部可操作。

> ⚠️ 模擬環境：點數、費率為模擬資料；BTC 報價來自 CoinGecko 公開 API，失敗時使用固定展示報價 NT$2,980,000。

## 執行方式

不需要安裝任何套件、不需要建置。

**方法 A（建議）：本機靜態伺服器**

```bash
cd web
python3 -m http.server 8765
```

開啟 <http://localhost:8765>。

**方法 B：** 直接雙擊 `index.html`（離線也能跑，適合 Demo 備援）。

**部署：** 整個 `web/` 資料夾可直接放到 Vercel / Netlify / GitHub Pages（純靜態）。

## 畫面

| 頁面 | 網址 | 對應需求 |
|---|---|---|
| Home 總覽 | `#/home` | US1、FR1（匯入點數）、FR2 |
| Redeem 兌換 | `#/redeem?src=pay&pts=1200` | US2、US3、FR3–FR5 |
| Wallet 錢包 | `#/wallet` | US3、FR6 |
| Backtest 回測 | `#/backtest` | US4、FR7、FR8 |
| Withdraw 提領 | `#/withdraw` | US6、FR9（Phase 2） |
| 測試報告 | `tests.html` | 6.1 T1–T11、6.2 驗證指標 |

右上角：點報價可切換「固定展示報價 / CoinGecko 即時」、立即更新、**重置示範資料**；`EN／中` 切換語言。手機版為浮動底部導覽。

## Demo 腳本對照（計畫書 7.2）

1. 先點右上角報價 →「Reset demo data 重置示範資料」，報價模式維持「固定展示報價」。
2. Home：85,140 sats、支付點 1,200 點即將到期、銀行紅利還差 1,800 點。
3. 點「Redeem 1,200 points」→ 收據：NT$1,200 − 18 − 2 = NT$1,180 → **39,597 sats**、捨去 0.32 sat、總成本 1.67%、60 秒鎖價倒數。
4. Confirm → Wallet：**124,737 sats**、累計 NT$3,750、費用 NT$62.25（1.66%）。
5. Backtest：A NT$11,979（+NT$161 vs 一次兌換）、B NT$11,818、C NT$10,800；切換 ±30%、切換下跌期間做對照。
6. Withdraw：按「Use example address」→ 送出 50,000 sats → 費率來自 mempool.space testnet4、確認方塊逐一填滿。

## 架構

```
web/
├── index.html
├── tests.html            自動化測試與驗證指標頁
├── css/styles.css        設計 token（霧灰 #E9ECF2、深藍墨 #1B1F3B、比特幣橘 #F7931A）
├── js/
│   ├── config.js         ★ API_BASE、CoinGecko 金鑰、固定報價等設定
│   ├── money.js          BigInt 十進位運算（不使用浮點數）
│   ├── engine.js         換算規則 + bech32 地址驗證
│   ├── external.js       CoinGecko / mempool.space 呼叫
│   ├── mock-server.js    瀏覽器內模擬後端（實作 docs/API.md 全部端點）
│   ├── api.js            前端唯一的 API 入口
│   ├── i18n.js           EN／中 文案與格式化
│   ├── charts.js         SVG 圖表（無外部套件）
│   ├── app.js            路由、頂部導覽、報價常駐
│   └── views/            home / redeem / wallet / backtest / withdraw
├── data/seed_points.json 示範點數（也可在 Home →「Import points」貼上）
└── docs/API.md           外部 API 與內部 API 完整規格
```

### 接上真正的 FastAPI 後端

1. 後端依 `docs/API.md` 實作 `/api/*`，並開 CORS。
2. 修改 `js/config.js`：`API_BASE: 'http://localhost:8000'`。
3. 前端不需要改其他程式。提領會改為真實廣播（`simulated: false`），「View on mempool.space」按鈕自動啟用。

### 目前純前端模式的限制

- 資料存在瀏覽器 `localStorage`（單一示範帳號 demo01）。
- **提領是模擬廣播**：簽署需要平台私鑰，私鑰只能放後端 `.env`，所以純前端版不會產生真實交易，畫面有清楚標示。費率則是真的從 mempool.space testnet4 取得。Withdraw 頁下方「Track a real testnet4 transaction」可貼上真實 txid，直接查 mempool.space 的確認狀態（Demo 備援用）。
- 字體：若電腦有安裝 TeX Gyre Adventor 會優先使用，否則用 Google Fonts 的 Urbanist；離線時退回系統字體。
