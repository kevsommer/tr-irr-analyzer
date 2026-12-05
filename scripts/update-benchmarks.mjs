// Downloads public index histories and writes src/data/benchmarks.json.
// Run manually (`npm run update-benchmarks`); the app itself never fetches them,
// so no request leaves the browser at runtime. Only public index identifiers are sent.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const UA = { 'User-Agent': 'Mozilla/5.0 (benchmark-data-script)' };
const DAY = 86400;
const iso = (day) => new Date(day * DAY * 1000).toISOString().slice(0, 10);

async function getJson(url) {
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function msci(code, currency, variant) {
  const end = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const j = await getJson(
    `https://app2.msci.com/products/service/index/indexmaster/getLevelDataForGraph?currency_symbol=${currency}&index_variant=${variant}&start_date=19981231&end_date=${end}&data_frequency=DAILY&index_codes=${code}`,
  );
  return j.indexes.INDEX_LEVELS.map(({ calc_date, level_eod }) => {
    const s = String(calc_date);
    const day = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8)) / 1000 / DAY;
    return [day, level_eod];
  });
}

async function yahoo(symbol) {
  const p2 = Math.floor(Date.now() / 1000) + DAY;
  const j = await getJson(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=915148800&period2=${p2}&interval=1d`);
  const r = j.chart.result[0];
  const off = r.meta.gmtoffset ?? 0;
  const close = r.indicators.quote[0].close;
  const out = [];
  r.timestamp.forEach((t, i) => close[i] != null && out.push([Math.floor((t + off) / DAY), close[i]]));
  return out;
}

function toEur(usdSeries, eurusd) {
  const fx = new Map(eurusd);
  const days = eurusd.map(([d]) => d);
  let j = 0;
  const out = [];
  for (const [d, v] of usdSeries) {
    while (j + 1 < days.length && days[j + 1] <= d) j++;
    if (days[j] > d) continue; // before FX history
    out.push([d, v / fx.get(days[j])]);
  }
  return out;
}

function pack(series, meta) {
  const clean = [...new Map(series.filter(([, v]) => v > 0)).entries()].sort((a, b) => a[0] - b[0]);
  const start = clean[0][0];
  let prev = start;
  const d = [];
  const v = [];
  for (const [day, val] of clean) {
    d.push(day - prev);
    prev = day;
    v.push(Number(val.toPrecision(8)));
  }
  return { ...meta, start: iso(start), end: iso(clean.at(-1)[0]), d, v };
}

const file = join(dirname(fileURLToPath(import.meta.url)), '../src/data/benchmarks.json');
if (process.argv.includes('--if-missing') && existsSync(file)) process.exit(0);

let world, sptr, eurusd;
try {
  [world, sptr, eurusd] = await Promise.all([msci('990100', 'EUR', 'NETR'), yahoo('^SP500TR'), yahoo('EURUSD=X')]);
} catch (e) {
  // Never block dev/build: the app simply runs without the built-in index benchmarks.
  console.warn(`[benchmarks] download failed (${e.message}); built-in MSCI World / S&P 500 comparison unavailable. Retry with \`npm run update-benchmarks\`.`);
  process.exit(0);
}
const out = {
  generated: new Date().toISOString().slice(0, 10),
  series: [
    pack(world, {
      id: 'msci-world',
      name: 'MSCI World',
      description: 'MSCI World Net Total Return index in EUR (dividends reinvested after withholding tax). Source: MSCI.',
      defaultTer: 0.2,
    }),
    pack(toEur(sptr, eurusd), {
      id: 'sp500',
      name: 'S&P 500',
      description:
        'S&P 500 Total Return index (gross dividends) converted to EUR with daily EUR/USD. Source: Yahoo Finance (^SP500TR, EURUSD=X). A UCITS ETF also loses ~15 % withholding tax on dividends (≈0.2 % p.a.).',
      defaultTer: 0.07,
    }),
  ],
};
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, JSON.stringify(out));
for (const s of out.series) console.log(`${s.name}: ${s.v.length} points ${s.start} → ${s.end}`);
