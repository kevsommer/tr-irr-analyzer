# Trade Republic Portfolio IRR

**Find out what your Trade Republic portfolio has really earned per year, and whether an MSCI World or S&P 500 ETF would have done better with exactly the same money.**

You load your Trade Republic transaction export. The app reconstructs your holdings and calculates your **annualized internal rate of return (IRR / XIRR, *interner Zinsfuß*)**. It then replays every euro you paid in or took out, on the same dates, into an MSCI World ETF, an S&P 500 ETF and a savings account, so you can compare like with like.

> 🔒 **Your data stays on your computer.** The CSV is parsed and analysed entirely in your browser. Nothing is uploaded, and there is no backend, account or tracking. [Details below](#privacy).

---

## Why IRR?

The percentage in the Trade Republic app compares your current value with what you put in. It ignores *when* you invested. €10,000 that has grown 20 % over five years and €10,000 that grew 20 % in one year look the same there, but they are very different results.

The **IRR** is the constant yearly interest rate that turns your actual deposits and withdrawals, on their actual dates, into today's portfolio value. Because it accounts for timing, it's the fair number for portfolios built through savings plans and irregular deposits. It's also the right number to compare with a savings-account rate or an index.

---

## Quick start

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
git clone https://github.com/kevsommer/tr-irr-analyzer.git
cd tr-irr-analyzer
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. To look around before using your own data, click **Load demo data**. It loads about seven years of made-up savings plans, dividends and card payments.

> On the first `npm run dev`, the app downloads the MSCI World and S&P 500 index histories once (see [Benchmarks](#5-compare-against-benchmarks)). If that fails, for example when you're offline, everything else still works.

---

## Analysing your portfolio, step by step

### 1. Export your transactions from Trade Republic

In the Trade Republic app or web app (app.traderepublic.com), open your **profile** and request the **transaction export** (*Transaktionsexport*) as **CSV**. Choose the **full time range**, starting from when you opened the account. The exact menu location changes between app versions.

The file should start with a header line like this:

```
datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,...
```

Older and German exports (`Datum;Typ;Wert;ISIN;Anzahl;…` with `1.234,56` number formatting) work too.

### 2. Load it

Drag the CSV onto the page, or click to choose it. You can load **several exports at once**, for example one per year, even if their date ranges overlap. Duplicate transactions are detected by their transaction ID and counted only once.

### 3. Check that everything was understood

Open **Column & type mapping**:

- **Columns:** each field (date, type, amount, …) should point to the right CSV column. They're detected automatically.
- **Transaction types:** every `category / type` from your file is listed with how it's treated: *Buy*, *Dividend*, *Deposit*, *Card payment*, *Other income* and so on. Anything shown as **Unknown — review** (highlighted) is ignored until you choose a type in its dropdown. Get these right, because a deposit the app doesn't recognise will distort your IRR.

**Sanity check:** in the *Valuation* section, the *reconstructed cash* should match the cash balance shown in your Trade Republic app. If it does, the export was read correctly.

### 4. Set today's value

The IRR needs to know what your portfolio is worth today. The export has no market prices, so there are two ways to supply them:

- **Easiest and exact:** type the total value shown in your Trade Republic app (portfolio + cash) into **Current total portfolio valuation (€)**.
- **Per holding:** in the **Holdings** table, click **Fetch current prices** (see [privacy](#privacy)), or type each price yourself. The total then updates automatically.

Until a holding has a current price, it's valued at the price you last traded it at. It shows **needs price** instead of a gain or loss, and a warning appears at the top.

Also choose the **portfolio scope**:

| Scope | Use it when | Money in / out | Final value |
|---|---|---|---|
| **Whole account** (default) | You want the return on everything you sent to Trade Republic, including cash earning interest | Deposits, withdrawals, transfers, card payments | Securities + cash |
| **Securities only** | You use the TR cash account as a current account (salary, card) and only care about your investments | Buys (in), sells and dividends (out) | Securities |

### 5. Compare against benchmarks

The **Cash-flow-matched benchmarks** panel answers *"what if I had put exactly the same money in, on exactly the same days, into …?"*

- **MSCI World**: the official MSCI World Net Total Return index in EUR, minus an editable TER (default 0.20 %, as for iShares IWDA/EUNL).
- **S&P 500**: the S&P 500 Total Return index converted to EUR, minus TER (default 0.07 %). The index includes dividends before withholding tax; add about 0.2 % to the TER to approximate a real UCITS ETF.
- **Fixed annual yield**: a slider from 0–10 % p.a., for comparing with an overnight savings account (*Tagesgeld*) or TR's own interest rate.
- **Your own series** (optional): upload daily prices of any ETF or index as a CSV or JSON file, e.g. *Historical data* downloaded from Yahoo Finance or Investing.com.

The table shows each scenario's ending value, profit and IRR. The **Your IRR vs. this** column shows the difference in percentage points: **+1.5 pp** means you beat that alternative by 1.5 % a year, **−2.0 pp** means simply holding that index would have earned 2 % a year more.

### 6. Explore the details

- **KPI cards:** net invested capital, current value, total profit/loss, **annualized IRR**, net dividends (plus interest, bonuses and realized gains), and fees and taxes paid.
- **Value over time:** your net invested capital, your portfolio, and every benchmark over time. Click *Show as table* to see the numbers.
- **Holdings:** shares, average buy-in, cost basis, value, allocation, unrealized and realized gains, dividends and fees per security. Click a column header to sort.
- **Transaction ledger:** every transaction, filterable by type, text and date. Reversals and corrections are marked.

Tick **Remember in this browser** to keep your data between visits. It's stored only in your browser's local storage. **Clear data** deletes it.

---

## FAQ

**Why is my IRR different from the percentage in the Trade Republic app?**
Trade Republic shows a simple return (profit ÷ invested) that ignores timing. The IRR is a yearly rate that accounts for *when* each euro went in. Recent large deposits push the simple return down, but they barely affect the IRR.

**Is my IRR good?**
Compare it with the MSCI World and S&P 500 rows for *your own* period and cash flows, rather than with a rule of thumb. Market returns vary a lot depending on the years you were invested.

**Card payments count as withdrawals?**
In *Whole account* scope, yes. Money you spend leaves the portfolio. If you use TR as your current account, switch to *Securities only*.

**What about Saveback, round-ups, referral bonuses and interest?**
Saveback shares are added to your holdings without any cash leaving your account. Round-ups are buys. Referral bonuses and interest count as income earned inside the account, not as deposits, so they raise your IRR.

**A dividend was cancelled and rebooked. Is it counted twice?**
No. A dividend, its cancellation (*Storno*) and the corrected rebooking net to the corrected amount.

**I found a transaction type the app doesn't know.**
Map it in *Column & type mapping*. Please also [open an issue](https://github.com/kevsommer/tr-irr-analyzer/issues) with the type name, but never your file.

---

## Privacy

- All parsing and calculations run in your browser. The CSV is never sent anywhere.
- A Content-Security-Policy blocks the page from contacting any server other than the local app.
- Only two features go online, and both only after you click:
  - **Fetch current prices** asks for confirmation first, listing exactly which ISINs will be looked up. Only ISINs are sent, never share counts, amounts or transactions. They go to Yahoo Finance, and only ISINs Yahoo can't resolve go to [OpenFIGI](https://www.openfigi.com/api). The request runs through the local dev server on your own computer, because browsers can't call Yahoo directly.
  - **Fetch benchmark** (optional, off by default) sends a public ticker such as `EUNL.DE` and a date range.
- The index data download (`npm run update-benchmarks`) is a build step on your computer and contains nothing about you.

---

## How the numbers are calculated

| Topic | Details |
|---|---|
| IRR | Solves Σ CFᵢ · (1 + r)^−(dᵢ − d₀)/365.25 = 0 on exact calendar days, using Newton–Raphson with a Brent's-method fallback. Switch the day count to 365 to match Excel's `XIRR` exactly. Unit tests check it against Excel's documented example. |
| Cash flows | From the investor's point of view: money paid in is negative, money taken out is positive, and today's value is a final positive flow. Internal activity (buys, sells and dividends inside the account) is not counted again in *Whole account* scope. |
| Signs and corrections | In exports with signed amounts the sign is used as-is. In unsigned exports it comes from the type, and rows mentioning *Storno / Korrektur / correction / reversal / cancel* are reversed. |
| Holdings | Average-cost method. Buy fees are included in the cost basis. Realized gains are after fees and before tax. |
| Benchmarks | Every external cash flow buys (or sells) fractional benchmark units at that day's close, or the previous trading day's. TER is deducted continuously: index × (1 − TER)^years. |
| Index data | MSCI World Net TR (EUR, daily since 2000, from MSCI) and S&P 500 TR (`^SP500TR` ÷ `EURUSD=X`, daily since 2003, from Yahoo Finance). This data is licensed by MSCI and S&P DJI, so it is **not** in this repository. It's downloaded locally into the git-ignored `src/data/benchmarks.json`. |
| Current prices | Prefers a Xetra/Frankfurt EUR listing. Foreign listings are converted to EUR at the live exchange rate, so prices can differ by a few cents from Lang & Schwarz in the TR app. This works with `npm run dev` and `npm run preview`, not with `dist/` served as static files. |

### Known limitations

- The export has no historical prices, so the *Your portfolio* line in the chart values each position at its most recent trade price. Only the final point is exact. The benchmark lines are exact throughout.
- Stock splits, spin-offs and securities transfers between brokers (*Depotübertrag*) aren't modelled. They show up as unknown types or as warnings.
- Amounts in foreign currencies are used as they are, without conversion.
- This is a personal analysis tool, not tax or investment advice.

---

## Development

```bash
npm run dev                 # dev server (downloads index data on first run)
npm test                    # Vitest unit tests
npm run build               # type-check + production build into dist/
npm run preview             # serve the build (with the local price endpoint)
npm run update-benchmarks   # refresh MSCI World / S&P 500 index data
```

```
src/lib/xirr.ts          XIRR / XNPV — Newton-Raphson + Brent
src/lib/mapping.ts       header detection, German/English type classification
src/lib/normalize.ts     CSV rows → signed transactions, dedupe, corrections
src/lib/portfolio.ts     holdings, cash, external flows, timeline
src/lib/benchmark.ts     price-file parsing, cash-flow-matched simulations, TER
src/lib/quotes.ts        ISIN validation, client for the local price endpoint
src/lib/demo.ts          synthetic demo export
server/quoteProxy.ts     opt-in ISIN → price lookup (Vite middleware)
scripts/update-benchmarks.mjs   downloads the index histories
src/components/*         React UI (Recharts chart, tables, panels)
```

Stack: React, TypeScript, Vite, PapaParse, Recharts, Vitest.

## License

[MIT](LICENSE). Not affiliated with Trade Republic, MSCI or S&P Dow Jones Indices.
