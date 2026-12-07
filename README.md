# PORTFOLIO.SYS

Personal net worth dashboard for Indonesian investors. Track crypto, gold, stocks (IDX and US), bonds, and savings with portfolio charts and Firebase sync.

[Live demo](https://portfolio-sys-five.vercel.app) · [Setup](#setup) · [Tests and development](#development)

Built by Kenneth Flynn Gunawan with AI coding assistance. My work includes multi-platform statement parsers, cost-basis reconciliation, and tax calculations. Prices and estimates depend on the available data and configuration.

## Features

- **Home** shows total portfolio value, recent activity, and the largest holdings.
- **Aset (Assets)** groups holdings by asset class and shows their cost basis and unrealized P&L. Use the add or edit controls to manage holdings directly.
- **Transaksi (Transactions)** provides a searchable ledger, quick-add for entries such as `beli 10 BBCA @ 9.425`, and options to import data or export holdings.
- **Analisis (Analysis)** shows the equity curve against a 6% annual benchmark, asset allocation, risk metrics, monthly returns, and rebalancing suggestions.
- The interface supports Bahasa Indonesia and English, with light and dark themes.

## Import and export

1. Open **Transaksi → Import**.
2. Choose or drop a CSV or PDF file, or paste statement text. Keep **Auto-detect** selected or choose the source manually.
3. Select **Pratinjau (Preview)**, compare the detected rows with the statement, and select the rows to import.

The parser recognizes the statement formats listed below. PDF import reads selectable text. Screenshots such as PNG files use Tesseract.js OCR, which can stall in this version. If that happens, use a text-based PDF or paste the statement text.

| Source | Format |
| --- | --- |
| Binance | Trade History CSV for USDT buys |
| Pluang | Transaction CSV or crypto purchase confirmation email PDF |
| Interactive Brokers (IBKR) | Activity Statement CSV |
| Tokocrypto, Floq, Indodax | Tax report PDFs |
| Krom | Deposit confirmation email PDF |
| Stockbit | Trade Confirmation PDF for buys, or pasted portfolio text |
| Pintu, Bibit | Pasted text |
| Savings and deposits | Savings CSV |

Open **Transaksi → Ekspor (Export)** to download a holdings spreadsheet (CSV) or a formatted portfolio report (PDF).

## Rebalancing

1. Open **Analisis → Saran rebalance → Edit target**.
2. Enter target percentages for stocks, crypto, gold, bonds, and savings. The total must equal 100%.
3. Select **Simpan (Save)**. The app saves the targets to your Firebase account and updates the suggestions based on the gap between your current allocation and targets.

## Setup

### Run locally

```bash
npm ci
npm run serve -- --listen tcp://127.0.0.1:3000
```

Open [localhost:3000](http://localhost:3000/). The static server serves the dashboard and import tools. The live price proxies under `/api/` run on Vercel.

### Configure Firebase for your own project

1. Create a project in the [Firebase console](https://console.firebase.google.com/).
2. Enable Google Sign-In and Firestore.
3. Add your local or deployed hostname to **Authentication → Settings → Authorized domains**.
4. Replace the web app configuration in [firebase/firebase-config.js](firebase/firebase-config.js).
5. Publish the repository's [Firestore rules](firestore.rules). The rules allow users to access their own portfolio and rebalancing documents and give the client read-only access to its subscription plan.

## Tech stack

| Area | Tools |
| --- | --- |
| Frontend | Vanilla JavaScript (ES modules), CSS, and SVG charts |
| Auth and data | Firebase Google Sign-In and Cloud Firestore |
| Import | PDF.js, Tesseract.js, and source-specific parsers |
| PDF export | html2canvas and jsPDF |
| Market data | CoinGecko, Yahoo Finance, Antam gold, and ExchangeRate-API |
| Build and checks | esbuild, ESLint, TypeScript, and Vitest |
| Caching | Service worker for the app shell and selected network requests |

## Development

Run the same checks as GitHub Actions.

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The Vitest suite covers portfolio totals, P&L, FX conversion, lot multipliers, fees, tax calculations, income estimates, and analytics. Use `npm run test:watch` during development. [Test suite](test/storage.test.js)

The production build minifies JavaScript and CSS into `dist/` and copies the static assets while preserving their paths. Vercel deploys `dist/` and runs the serverless price endpoints from `api/`. [Vercel configuration](vercel.json)

After changing cached app files, increment the app shell cache version. [Service worker](sw.js)
