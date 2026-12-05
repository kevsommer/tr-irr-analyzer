import Papa from 'papaparse';
import { dayNumber, detectSlashOrder, fromDayNumber, parseDate } from './dates';
import { normHeader } from './mapping';
import { detectDecimal, parseNumber } from './numbers';
import { xirr, type CashFlow, type XirrResult } from './xirr';

export interface PricePoint {
  date: string;
  day: number;
  close: number;
}

export interface PriceSeries {
  name: string;
  points: PricePoint[];
}

function finish(points: PricePoint[]): PricePoint[] {
  const byDay = new Map<number, PricePoint>();
  for (const p of points) if (p.close > 0 && Number.isFinite(p.close)) byDay.set(p.day, p);
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

/** Parse a daily price CSV (Yahoo Finance, Investing.com, or any date/close table). */
export function parsePriceCsv(text: string): { points: PricePoint[]; dateCol: string; priceCol: string } {
  const res = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), { header: true, skipEmptyLines: true });
  const headers = res.meta.fields ?? [];
  const n = headers.map((h) => ({ h, n: normHeader(h) }));
  const find = (cands: string[]) => {
    for (const c of cands) {
      const hit = n.find((x) => x.n === c);
      if (hit) return hit.h;
    }
    for (const c of cands) {
      const hit = n.find((x) => x.n.includes(c));
      if (hit) return hit.h;
    }
    return undefined;
  };
  const dateCol = find(['date', 'datum', 'time', 'zeit']);
  const priceCol = find(['adj close', 'adj close**', 'adjusted close', 'close', 'price', 'schlusskurs', 'schluss', 'zuletzt', 'kurs', 'value', 'nav']);
  if (!dateCol || !priceCol) throw new Error(`Could not find date and price columns in: ${headers.join(', ')}`);
  const rows = res.data;
  const slash = detectSlashOrder(rows.slice(0, 400).map((r) => r[dateCol]));
  const dec = detectDecimal(rows.slice(0, 400).map((r) => r[priceCol]));
  const points: PricePoint[] = [];
  for (const r of rows) {
    const date = parseDate(r[dateCol], slash);
    const close = parseNumber(r[priceCol], dec);
    if (date && close != null) points.push({ date, day: dayNumber(date), close });
  }
  if (!points.length) throw new Error('No valid price rows found.');
  return { points: finish(points), dateCol, priceCol };
}

/** Parse JSON: an array of {date, close|price|value} objects, or a Yahoo Finance chart response. */
export function parsePriceJson(text: string): PricePoint[] {
  const data = JSON.parse(text);
  const yahoo = data?.chart?.result?.[0];
  if (yahoo) return parseYahooChart(yahoo);
  const arr: unknown[] = Array.isArray(data) ? data : Array.isArray(data?.prices) ? data.prices : Array.isArray(data?.data) ? data.data : [];
  const points: PricePoint[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const rawDate = o.date ?? o.Date ?? o.time ?? o.timestamp;
    const rawClose = o.adjClose ?? o.adjclose ?? o.close ?? o.Close ?? o.price ?? o.value;
    let date: string | null = null;
    if (typeof rawDate === 'number') date = fromDayNumber(Math.floor((rawDate > 1e11 ? rawDate / 1000 : rawDate) / 86400));
    else if (typeof rawDate === 'string') date = parseDate(rawDate);
    const close = typeof rawClose === 'number' ? rawClose : parseNumber(String(rawClose ?? ''));
    if (date && close != null) points.push({ date, day: dayNumber(date), close });
  }
  if (!points.length) throw new Error('No price points found in JSON.');
  return finish(points);
}

interface YahooResult {
  timestamp?: number[];
  meta?: { gmtoffset?: number };
  indicators?: { adjclose?: { adjclose?: (number | null)[] }[]; quote?: { close?: (number | null)[] }[] };
}

export function parseYahooChart(r: YahooResult): PricePoint[] {
  const ts = r.timestamp ?? [];
  const closes = r.indicators?.adjclose?.[0]?.adjclose ?? r.indicators?.quote?.[0]?.close ?? [];
  const off = r.meta?.gmtoffset ?? 0;
  const points: PricePoint[] = [];
  ts.forEach((t, i) => {
    const c = closes[i];
    if (c == null) return;
    const day = Math.floor((t + off) / 86400);
    points.push({ date: fromDayNumber(day), day, close: c });
  });
  return finish(points);
}

/** Price on `day`: last close on or before it; if the series starts later, its first close. */
export function priceAt(points: PricePoint[], day: number): number | null {
  if (!points.length) return null;
  let lo = 0;
  let hi = points.length - 1;
  if (day < points[0].day) return points[0].close;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (points[mid].day <= day) lo = mid;
    else hi = mid - 1;
  }
  return points[lo].close;
}

export interface Simulation {
  finalValue: number;
  irr: XirrResult;
  valueAt: (day: number) => number;
}

/**
 * Cash-flow-matched benchmark: every external flow buys (or sells) fractional
 * benchmark units at that day's close. Same dates, same euro amounts.
 */
export function simulateBenchmark(flows: CashFlow[], points: PricePoint[], endDate: string, dayBase = 365.25): Simulation {
  const sorted = [...flows].sort((a, b) => (a.date < b.date ? -1 : 1));
  const cumDays: number[] = [];
  const cumUnits: number[] = [];
  let units = 0;
  for (const f of sorted) {
    const d = dayNumber(f.date);
    const p = priceAt(points, d);
    if (!p) continue;
    units += -f.amount / p;
    cumDays.push(d);
    cumUnits.push(units);
  }
  const unitsAt = (day: number) => {
    let u = 0;
    for (let i = 0; i < cumDays.length && cumDays[i] <= day; i++) u = cumUnits[i];
    return u;
  };
  const endDay = dayNumber(endDate);
  const finalValue = units * (priceAt(points, endDay) ?? 0);
  return {
    finalValue,
    irr: xirr([...sorted, { date: endDate, amount: finalValue }], { dayBase }),
    valueAt: (day) => unitsAt(day) * (priceAt(points, day) ?? 0),
  };
}

/** Counterfactual: every flow compounds at a fixed annual rate (e.g. Tagesgeld). */
export function simulateFixedYield(flows: CashFlow[], annualRate: number, endDate: string, dayBase = 365.25): Simulation {
  const sorted = [...flows].sort((a, b) => (a.date < b.date ? -1 : 1));
  const days = sorted.map((f) => dayNumber(f.date));
  const valueAt = (day: number) => {
    let v = 0;
    for (let i = 0; i < sorted.length && days[i] <= day; i++) v += -sorted[i].amount * Math.pow(1 + annualRate, (day - days[i]) / dayBase);
    return v;
  };
  const finalValue = valueAt(dayNumber(endDate));
  return { finalValue, irr: xirr([...sorted, { date: endDate, amount: finalValue }], { dayBase }), valueAt };
}

export async function fetchYahooPrices(ticker: string, fromDate: string, toDate: string): Promise<PricePoint[]> {
  const p1 = (dayNumber(fromDate) - 7) * 86400;
  const p2 = (dayNumber(toDate) + 1) * 86400;
  // Only the public ticker and date range are sent — never portfolio data.
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?period1=${p1}&period2=${p2}&interval=1d&includeAdjustedClose=true`;
  const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  const r = json?.chart?.result?.[0];
  if (!r) throw new Error(json?.chart?.error?.description ?? 'Unexpected response');
  const pts = parseYahooChart(r);
  if (!pts.length) throw new Error('No prices returned');
  return pts;
}

export interface PackedSeries {
  id: string;
  name: string;
  description: string;
  defaultTer: number;
  start: string;
  end: string;
  /** Day deltas (first is 0 relative to `start`). */
  d: number[];
  v: number[];
}

export interface BuiltinData {
  generated: string;
  series: PackedSeries[];
}

export function unpackSeries(s: PackedSeries): PricePoint[] {
  let day = dayNumber(s.start);
  return s.d.map((delta, i) => {
    day += delta;
    return { day, date: fromDayNumber(day), close: s.v[i] };
  });
}

/**
 * Deduct an ongoing annual cost (TER, in % p.a.) from an index series, the way an ETF
 * accrues it: the level is scaled by (1 − TER)^(years since the first point).
 */
export function applyTer(points: PricePoint[], terPct: number): PricePoint[] {
  if (!points.length || !terPct) return points;
  const k = Math.log(1 - terPct / 100) / 365.25;
  const d0 = points[0].day;
  return points.map((p) => ({ ...p, close: p.close * Math.exp(k * (p.day - d0)) }));
}
