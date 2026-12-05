# Trade Republic Portfolio IRR

A local-first web app that reads a Trade Republic transaction export (CSV), reconstructs your holdings and calculates the annualized **internal rate of return (XIRR / interner Zinsfuß)**. It then compares that result with counterfactual investments that use exactly the same cash flows.

**Privacy:** all parsing, calculations and storage run in your browser tab. The CSV is never uploaded anywhere. A Content-Security-Policy in `index.html` blocks network requests to anything except the app itself. Two features talk to Yahoo Finance, and both only after you click: the optional benchmark fetch (a public ticker and a date range) and **Fetch current prices** (only the ISINs of your open positions, after a confirmation that lists them; ISINs Yahoo can't resolve go to OpenFIGI).

## Quick start

```bash
npm install && npm run dev      # → http://127.0.0.1:5173
npm test                         # Vitest unit tests
npm run build                    # type-check + production build into dist/
npm run update-benchmarks        # refresh the local MSCI World / S&P 500 data
```

Click **Load demo data** to try it without a real export.

## Getting your export

Trade Republic app/web → Profile → Account → *Transaction export* (CSV). The current format has these columns:

```
datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,
original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,
payment_reference,mcc_code
```

Older or German exports (`Datum;Typ;Wert;ISIN;Anzahl;Gebühren;Steuern;Notiz`, with `1.234,56` decimals) also work. You can drop several overlapping exports at once; duplicates are removed by `transaction_id`.

## How it works

| Step | Details |
|---|---|
| Column mapping | Detects English and German headers automatically. You can override any column under **Column & type mapping**. |
| Type mapping | Each distinct `category / type` value is classified (`Kauf/Buy`, `Verkauf/Sell`, `Sparplan/Savings plan`, `Dividende/Dividend`, `Zinsen/Interest`, `Einzahlung/Deposit` / `CUSTOMER_INBOUND`, `Auszahlung/Withdrawal` / `CUSTOMER_OUTBOUND…`, card payments, Saveback, fees, taxes). Unknown types are flagged and you can map them by hand. |
| Signs | In *signed* files (negative amounts present) the amount's sign is used as-is. In *unsigned* files the sign comes from the type, and rows mentioning *Storno / Korrektur / correction / reversal / cancel* are reversed. A dividend, its cancellation and the corrected rebooking therefore net to the corrected amount. |
| Scope | **Whole account** (default): external flows are deposits, withdrawals, transfers and card payments; final value = securities + reconstructed cash. **Securities only**: buys count as money in, sells and dividends as money out; final value = securities. |
| Valuation | Type the current total, or enter today's price per holding. Holdings without a price are valued at their last trade price and show *needs price* instead of an unrealized gain. |
| Current prices (opt-in) | **Fetch current prices** in the holdings table first asks for confirmation, then sends only the ISINs of your open positions to Yahoo Finance. Share counts and amounts are never sent. The request goes through a small handler in the local Vite server (`server/quoteProxy.ts`), because browsers can't call Yahoo directly (CORS). The handler accepts nothing but valid ISINs. If Yahoo's search can't resolve an ISIN (e.g. Alphabet Class A, `US02079K3059`), that one ISIN is mapped to exchange tickers via [OpenFIGI](https://www.openfigi.com/api) and priced on Xetra/Frankfurt. It prefers a Xetra/Frankfurt listing; when it gets a foreign listing (e.g. `IWDA.L` in USD), it converts the price to EUR at the live exchange rate, so the result can differ slightly from the Lang & Schwarz price you see in the TR app. This works with `npm run dev` and `npm run preview`, but not when `dist/` is served as plain static files. |
| XIRR | Solves Σ CFᵢ·(1+r)^−(dᵢ−d₀)/365.25 = 0 with Newton–Raphson, falling back to a grid scan plus Brent's method. You can switch the day count to 365 to match Excel. |
| Index benchmarks | Built in: **MSCI World Net Total Return (EUR)**, daily since 2000 (source: MSCI), and **S&P 500 Total Return in EUR**, daily since 2003 (`^SP500TR` ÷ `EURUSD=X`, source: Yahoo Finance). An ETF's ongoing cost (TER) is deducted continuously: level × (1 − TER)^years. Defaults are 0.20 % (MSCI World, e.g. IWDA/EUNL) and 0.07 % (S&P 500, e.g. SXR8/CSPX), and both can be edited. The S&P series uses gross dividends; add ~0.2 % to its TER to approximate the 15 % US withholding tax a UCITS ETF pays. Because the index data is licensed, it is **not** in this repository: `npm run dev` / `npm run build` download it once into `src/data/benchmarks.json` (git-ignored), and `npm run update-benchmarks` refreshes it. If the download fails, the app still works without the built-in indices. |
| Other benchmarks | The *fixed-yield* slider (0–10 % p.a.) compounds every flow. The *price series* option buys or sells fractional benchmark units at each flow date's close (or the previous trading day's). It accepts Yahoo Finance CSV (Adj Close), Investing.com CSV, German CSV, or JSON `[{date, close}]`. Use a EUR-listed ETF such as `EUNL.DE` to avoid FX effects. |

### Known limitations
- The export contains no daily quotes. The "Your portfolio" line in the chart marks each position at its most recent trade price, and only the end point is exact.
- Stock splits, spin-offs and securities transfers (Depotübertrag) are not modelled. They show up as unknown types or as oversold warnings.
- Amounts in foreign currencies are taken as they are, without FX conversion.
- Holdings use the average-cost method. Realized gains are before tax.
- **Remember in this browser** (off by default) stores the raw CSV and settings in `localStorage`. **Clear data** removes them.

## Project layout

```
src/lib/xirr.ts        XIRR / XNPV, Newton + Brent
src/lib/mapping.ts     header detection, DE/EN type classification
src/lib/normalize.ts   rows → signed transactions, dedupe, corrections
src/lib/portfolio.ts   holdings, cash, external flows, timeline
src/lib/quotes.ts      ISIN validation + client for the local quote endpoint
server/quoteProxy.ts   opt-in ISIN → current price lookup (Vite dev/preview middleware)
src/lib/benchmark.ts   price-file parsing, cash-flow-matched simulations, optional Yahoo fetch
src/lib/demo.ts        deterministic synthetic demo export
src/data/benchmarks.json   index histories, git-ignored (generated by scripts/update-benchmarks.mjs)
src/components/*       React UI (Recharts chart, tables, panels)
```
