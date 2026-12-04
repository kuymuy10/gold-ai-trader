# Gold AI Trader

**GOLD AI TRADER** is a full-stack TypeScript algorithmic XAUUSD (Gold) trading workspace combining multi-timeframe **EMA STOCHASTIC PRO** analysis (`H1 / M15 / M5 / M1`), **Smart Money Concepts (SMC)** structure detection, **Single-Price TickerAPI Execution** (with 3x automatic retry), **Gemini AI Trade Approval**, **Telegram User API Signal Listening**, and **Multi-Broker MT5** execution support (**XM**, **Exness**, **Weltrade Cent**, and other MT5 brokers across Demo and Live accounts).

## Key Features

- **EMA STOCHASTIC PRO Strategy Engine**
  - Multi-timeframe trend and entry confirmation across **H1** (EMA 50/200), **M15** (EMA 9/21 + market structure), and **M5** (EMA 9/21 pullback, Stochastic `14,3,3` crossover, ATR 14, and confirmation candles).
  - Four independent setups: Bullish/Bearish Trend Continuation and Bullish/Bearish Reversal (liquidity sweep + confirmed CHoCH + OB/FVG retracement).
- **Single-Price Execution & Feed Resilience**
  - Uses a single unified Gold price (`last` / candle close) for entries and exits — no spread checks or Bid/Ask splits blocking setups.
  - Automatically retries failed TickerAPI price fetches 3 times and sends `"Price feed retrying, next candle"` to Telegram if retries exhaust.
- **Multi-Broker MT5 & Live/Demo Support**
  - Supports **Standard (USD, 100 oz/lot)**, **Cent USD (1 oz/lot)**, **Cent USC (100 cent-oz/lot, e.g., Weltrade/Exness Cent)**, and **ECN / Raw / Zero / Pro (USD)** MT5 accounts.
  - Supports **Demo** simulation and **Live** account execution via each trader's verified `Broker Bridge Webhook URL` with idempotent order tracking (`FILLED`, `DEMO_SIMULATED`, `EXECUTION_UNAVAILABLE`).
- **Independent Gemini AI Trade Approver**
  - Evaluates technical trend, EMA alignment, Stochastic momentum, SMC setups, volatility, USD news, timeframe, and account-risk criteria before execution while honoring hard risk safeguards.
- **Telegram User API Signal Listener**
  - Connects via your personal Telegram User API (MTProto user session via `telegram`, not a Bot) so it can read live messages from any joined signal channel even if you do not own it.
  - Parses `Pair`, `Direction (BUY/SELL)`, `Entry`, `SL`, `TP1`, `TP2`, and `TP3`, ignores normal chat/recap messages, and routes valid signals to the Auto-Trading module.

## Project Structure

```text
.
├── server.ts                  # Express + Vite/static production server listening on process.env.PORT
├── server/                    # TickerAll execution adapter, Telegram MTProto listener, Gemini approver, store & auth
├── src/
│   ├── App.tsx                # Main React workspace & Firebase cloud backup sync
│   ├── components/            # Dashboard, Telegram Signals, Strategy Settings, Broker Connection, Execution Gate, Admin UI
│   ├── lib/                   # Firebase client & Firestore synchronization helpers
│   ├── types/                 # Shared TypeScript interfaces
│   └── utils/                 # EMA Stochastic Pro, Single-Price Pricing, Telegram parser, and risk-sizing engines
├── tests/                     # Automated strategy, single-price, Telegram parser, multi-broker, and execution unit tests
├── Procfile                   # Railway start process definition (web: bun run start)
├── railway.json               # Railway Railpack build & /api/health deployment config
├── index.html                 # Vite entry HTML
├── package.json               # Dependencies and build/start scripts
├── .env.example               # Environment variable template (no real secrets)
├── firestore.rules            # Hardened Firestore security rules
└── firebase-blueprint.json    # Firestore data model blueprint
```

## Deploying to Railway via GitHub

1. Push the repository to GitHub (`git init`, `git add .`, `git commit -m "Deploy Gold AI Trader"`, `git remote add origin ...`, `git push -u origin main`). Never commit `.env`.
2. In **Railway**, click **New Project -> Deploy from GitHub repo** and select your repository.
3. Railway reads `railway.json` and `Procfile` automatically (Railpack installs dependencies from `bun.lock`, runs `bun run build`, then `bun run start`, with healthcheck at `/api/health` returning `{ "status": "ok" }`).
4. Open **Variables** in Railway and set:
   - `GEMINI_API_KEY` — Google Gemini API key
   - `TELEGRAM_API_ID` — Numeric API ID from `my.telegram.org`
   - `TELEGRAM_API_HASH` — API Hash from `my.telegram.org`
   - `TELEGRAM_PHONE` (or `TELEGRAM_PHONE_NUMBER`) — Phone number with country code (`+...`)
   - `TELEGRAM_CHANNEL` — Target channel `@username`, link, or `-100...` ID
   - `TELEGRAM_SESSION_STRING` — Optional saved MTProto session string for auto-reconnect
   - `KEY_ENCRYPTION_SECRET` — 32+ char random encryption secret
   - `ADMIN_PASSWORD` — Admin PIN/password for `/admin`
   - `TICKERALL_BASE_URL` / `TICKERALL_API_KEY` — TickerAPI/TickerAll credentials (no `SPREAD` variable needed)
   - `APP_URL` — Public Railway domain (`https://<service>.up.railway.app`)

## Running Locally

```bash
cp .env.example .env
bun install
bun run dev
```

Production build & start:

```bash
bun run build
bun run start
```

Run tests and checks:

```bash
npm run lint
npx tsx tests/emaStochasticPro.test.ts
npx tsx tests/telegramSignalParser.test.ts
npx tsx firestore.rules.test.ts
```

