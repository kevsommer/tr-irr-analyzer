import Papa from 'papaparse';
import { dayNumber, fromDayNumber } from './dates';
import type { PricePoint } from './benchmark';

/** Headers of the Trade Republic transaction export. */
export const TR_HEADERS = [
  'datetime', 'date', 'account_type', 'category', 'type', 'asset_class', 'name', 'symbol', 'shares', 'price', 'amount',
  'fee', 'tax', 'currency', 'original_amount', 'original_currency', 'fx_rate', 'description', 'transaction_id',
  'counterparty_name', 'counterparty_iban', 'payment_reference', 'mcc_code',
] as const;

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rnd: () => number) {
  const u = Math.max(rnd(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd());
}

function pricePath(seed: number, start: number, drift: number, vol: number, d0: number, d1: number): Map<number, number> {
  const rnd = mulberry32(seed);
  const m = new Map<number, number>();
  let p = start;
  for (let d = d0; d <= d1; d++) {
    m.set(d, p);
    p *= Math.exp((drift - vol * vol / 2) / 365 + (vol / Math.sqrt(365)) * gauss(rnd));
  }
  return m;
}

const START = '2020-01-01';
const END = '2026-11-28';

const ASSETS = {
  world: { isin: 'IE00B4L5Y983', name: 'iShares Core MSCI World UCITS ETF USD (Acc)', cls: 'FUND', path: pricePath(11, 58, 0.085, 0.16, dayNumber(START), dayNumber(END)) },
  allw: { isin: 'IE00BK5BQT80', name: 'Vanguard FTSE All-World UCITS ETF USD Acc', cls: 'FUND', path: pricePath(23, 86, 0.08, 0.15, dayNumber(START), dayNumber(END)) },
  apple: { isin: 'US0378331005', name: 'Apple Inc.', cls: 'STOCK', path: pricePath(37, 70, 0.18, 0.28, dayNumber(START), dayNumber(END)) },
  allianz: { isin: 'DE0008404005', name: 'Allianz SE', cls: 'STOCK', path: pricePath(41, 190, 0.07, 0.2, dayNumber(START), dayNumber(END)) },
};

type Row = Record<(typeof TR_HEADERS)[number], string>;

const fmt = (x: number, dp = 2) => (Math.round(x * 10 ** dp) / 10 ** dp).toFixed(dp);

export function demoCsv(): string {
  const rows: Row[] = [];
  let id = 1000;
  const rnd = mulberry32(99);
  const push = (date: string, time: string, p: Partial<Row>) => {
    const r = Object.fromEntries(TR_HEADERS.map((h) => [h, ''])) as Row;
    Object.assign(r, { datetime: `${date}T${time}Z`, date, currency: 'EUR', transaction_id: `demo-${(id++).toString(16)}-${date.replace(/-/g, '')}` }, p);
    rows.push(r);
  };
  const trade = (date: string, key: keyof typeof ASSETS, eur: number | null, shares: number | null, sell = false, type = sell ? 'SELL' : 'BUY', fee = 1) => {
    const a = ASSETS[key];
    const price = a.path.get(dayNumber(date))!;
    const sh = shares ?? eur! / price;
    const amt = sh * price;
    const gain = sell ? Math.max(0, amt * 0.25) : 0;
    push(date, '09:15:00.000', {
      account_type: 'DEFAULT', category: 'TRADING', type, asset_class: a.cls, name: a.name, symbol: a.isin,
      shares: fmt(sell ? -sh : sh, 6), price: fmt(price, 4), amount: fmt(sell ? amt : -amt), fee: fee ? fmt(-fee) : '',
      tax: gain ? fmt(-gain * 0.26375) : '', description: `${type === 'SAVINGS_PLAN' ? 'Savings plan execution' : sell ? 'Sell trade' : 'Buy trade'} ${a.name}`,
    });
    return sh;
  };

  let appleShares = 0;
  let allianzShares = 0;
  for (let y = 2020; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      const ym = `${y}-${String(m).padStart(2, '0')}`;
      if (`${ym}-01` > END) break;
      const dep = y >= 2023 ? 800 : 600;
      push(`${ym}-01`, '07:02:11.000', {
        account_type: 'DEFAULT', category: 'CASH', type: 'CUSTOMER_INBOUND', amount: fmt(dep), description: 'Incoming transfer',
        counterparty_name: 'Max Mustermann', counterparty_iban: 'DE00 0000 0000 0000 0000 00', payment_reference: 'Sparen',
      });
      trade(`${ym}-02`, 'world', y >= 2023 ? 500 : 400, null, false, 'SAVINGS_PLAN', 0);
      trade(`${ym}-02`, 'allw', y >= 2023 ? 150 : 100, null, false, 'SAVINGS_PLAN', 0);
      if (y >= 2023) {
        const interest = 5 + rnd() * 6;
        push(`${ym}-01`, '05:00:00.000', { account_type: 'DEFAULT', category: 'CASH', type: 'INTEREST_PAYMENT', amount: fmt(interest), tax: fmt(-interest * 0.26375 * (y >= 2024 ? 1 : 0)), description: 'Interest payment' });
      }
      if (y >= 2024) {
        for (let k = 0; k < 2; k++) {
          const spend = 15 + rnd() * 60;
          push(`${ym}-${String(8 + k * 10).padStart(2, '0')}`, '18:31:00.000', { account_type: 'DEFAULT', category: 'CARD', type: 'CARD_TRANSACTION', amount: fmt(-spend), description: k ? 'REWE Markt' : 'Deutsche Bahn', mcc_code: k ? '5411' : '4112', counterparty_name: k ? 'REWE' : 'DB' });
        }
        const a = ASSETS.world;
        const p = a.path.get(dayNumber(`${ym}-20`))!;
        push(`${ym}-20`, '10:00:00.000', { account_type: 'DEFAULT', category: 'TRADING', type: 'SAVEBACK', asset_class: 'FUND', name: a.name, symbol: a.isin, shares: fmt(1.2 / p, 6), price: fmt(p, 4), amount: fmt(-1.2), description: 'Saveback' });
      }
      // Apple quarterly dividends (USD, shown as EUR here for simplicity)
      if (appleShares > 0 && [2, 5, 8, 11].includes(m)) {
        const gross = appleShares * 0.22;
        push(`${ym}-15`, '08:00:00.000', { account_type: 'DEFAULT', category: 'CORPORATE_ACTION', type: 'DIVIDEND', asset_class: 'STOCK', name: ASSETS.apple.name, symbol: ASSETS.apple.isin, shares: fmt(appleShares, 6), amount: fmt(gross), tax: fmt(-gross * 0.26375), description: 'Dividend Apple Inc.' });
      }
      // Allianz annual dividend in May
      if (allianzShares > 0 && m === 5) {
        const gross = allianzShares * (y === 2024 ? 13.8 : 11.4);
        const tax = -gross * 0.26375;
        if (y === 2024) {
          // Booking, then a cancellation (Storno) and a corrected rebooking
          const wrong = allianzShares * 13.5;
          push(`${ym}-10`, '08:00:00.000', { account_type: 'DEFAULT', category: 'CORPORATE_ACTION', type: 'DIVIDEND', asset_class: 'STOCK', name: ASSETS.allianz.name, symbol: ASSETS.allianz.isin, shares: fmt(allianzShares, 6), amount: fmt(wrong), tax: fmt(-wrong * 0.26375), description: 'Dividend Allianz SE' });
          push(`${ym}-13`, '08:00:00.000', { account_type: 'DEFAULT', category: 'CORPORATE_ACTION', type: 'DIVIDEND', asset_class: 'STOCK', name: ASSETS.allianz.name, symbol: ASSETS.allianz.isin, shares: fmt(allianzShares, 6), amount: fmt(-wrong), tax: fmt(wrong * 0.26375), description: 'Storno Dividend Allianz SE' });
          push(`${ym}-13`, '08:05:00.000', { account_type: 'DEFAULT', category: 'CORPORATE_ACTION', type: 'DIVIDEND', asset_class: 'STOCK', name: ASSETS.allianz.name, symbol: ASSETS.allianz.isin, shares: fmt(allianzShares, 6), amount: fmt(gross), tax: fmt(tax), description: 'Dividend Allianz SE (corrected)' });
        } else {
          push(`${ym}-10`, '08:00:00.000', { account_type: 'DEFAULT', category: 'CORPORATE_ACTION', type: 'DIVIDEND', asset_class: 'STOCK', name: ASSETS.allianz.name, symbol: ASSETS.allianz.isin, shares: fmt(allianzShares, 6), amount: fmt(gross), tax: fmt(tax), description: 'Dividend Allianz SE' });
        }
      }
      if (ym === '2021-03') appleShares += trade('2021-03-15', 'apple', null, 12);
      if (ym === '2022-05') allianzShares += trade('2022-05-04', 'allianz', null, 8);
      if (ym === '2023-06') appleShares -= trade('2023-06-20', 'apple', null, 5, true);
      if (ym === '2025-08')
        push('2025-08-05', '12:00:00.000', { account_type: 'DEFAULT', category: 'CASH', type: 'CUSTOMER_OUTBOUND_REQUEST', amount: fmt(-2500), description: 'Outgoing transfer', counterparty_name: 'Max Mustermann' });
    }
  }
  rows.sort((a, b) => (a.datetime < b.datetime ? -1 : 1));
  // Simulate an overlapping second export: the last 8 rows appear twice.
  const all = [...rows, ...rows.slice(-8)];
  return Papa.unparse({ fields: [...TR_HEADERS], data: all.map((r) => TR_HEADERS.map((h) => r[h])) });
}

/** Current demo prices per ISIN (last day of the synthetic paths). */
export function demoCurrentPrices(): Record<string, number> {
  const d = dayNumber(END);
  return Object.fromEntries(Object.values(ASSETS).map((a) => [a.isin, Math.round(a.path.get(d)! * 100) / 100]));
}

export const DEMO_END = END;

/** Synthetic benchmark index series (weekdays only), for trying the benchmark comparison. */
export function demoBenchmark(): PricePoint[] {
  const path = pricePath(77, 100, 0.095, 0.17, dayNumber(START) - 10, dayNumber(END));
  const pts: PricePoint[] = [];
  for (const [day, close] of path) {
    const wd = new Date(day * 86_400_000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    pts.push({ day, date: fromDayNumber(day), close: Math.round(close * 100) / 100 });
  }
  return pts;
}
