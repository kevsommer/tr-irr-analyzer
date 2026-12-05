import { dayNumber, fromDayNumber } from './dates';
import { EXTERNAL_KINDS } from './mapping';
import type { Transaction } from './normalize';
import type { CashFlow } from './xirr';

/**
 * - `account`: the whole Trade Republic account (cash + securities) is the portfolio.
 *   External flows are deposits, withdrawals, transfers and card payments; final value
 *   is securities + cash balance.
 * - `securities`: only the depot. Buys are money in, sells & dividends money out;
 *   final value is the market value of holdings.
 */
export type Scope = 'account' | 'securities';

export interface Holding {
  key: string;
  isin: string;
  name: string;
  shares: number;
  costBasis: number;
  avgCost: number;
  realized: number;
  dividends: number;
  fees: number;
  taxes: number;
  lastPrice: number | null;
  lastPriceDate: string | null;
  firstBuy: string | null;
  trades: number;
}

export interface Totals {
  dividends: number;
  interest: number;
  fees: number;
  taxes: number;
  bonus: number;
  otherIncome: number;
  realized: number;
  cashBalance: number;
}

export interface HoldingsResult {
  holdings: Holding[];
  totals: Totals;
  warnings: string[];
}

const EPS = 1e-8;

function emptyHolding(t: Transaction): Holding {
  return {
    key: t.key,
    isin: t.isin,
    name: t.name,
    shares: 0,
    costBasis: 0,
    avgCost: 0,
    realized: 0,
    dividends: 0,
    fees: 0,
    taxes: 0,
    lastPrice: null,
    lastPriceDate: null,
    firstBuy: null,
    trades: 0,
  };
}

/** Replay transactions to reconstruct positions, average cost basis and income per ISIN. */
export function buildHoldings(txs: Transaction[]): HoldingsResult {
  const map = new Map<string, Holding>();
  const totals: Totals = { dividends: 0, interest: 0, fees: 0, taxes: 0, bonus: 0, otherIncome: 0, realized: 0, cashBalance: 0 };
  const warnings: string[] = [];
  let oversold = 0;

  for (const t of txs) {
    if (t.kind === 'IGNORE') continue;
    totals.cashBalance += t.cash;
    const feeSign = t.reversed ? -1 : 1;
    totals.fees += feeSign * t.fee;
    totals.taxes += -t.tax;
    if (t.kind === 'FEE') totals.fees += -t.cash;
    if (t.kind === 'TAX') totals.taxes += -t.cash;
    if (t.kind === 'INTEREST') totals.interest += t.cash;
    if (t.kind === 'INCOME') totals.otherIncome += t.cash;

    const holdingKinds = t.kind === 'BUY' || t.kind === 'SELL' || t.kind === 'DIVIDEND' || t.kind === 'BONUS';
    if (!holdingKinds || !t.key) {
      if (t.kind === 'DIVIDEND') totals.dividends += t.cash;
      continue;
    }
    let h = map.get(t.key);
    if (!h) {
      h = emptyHolding(t);
      map.set(t.key, h);
    }
    if (t.name && (!h.name || h.name === h.isin)) h.name = t.name;
    h.fees += feeSign * t.fee;
    h.taxes += -t.tax;
    if (t.price && t.kind !== 'DIVIDEND') {
      h.lastPrice = t.price;
      h.lastPriceDate = t.date;
    }

    const absAmt = Math.abs(t.amount);
    switch (t.kind) {
      case 'BUY':
      case 'BONUS': {
        // Cost basis includes buy fees. Bonus shares (Saveback) enter at their booked value.
        const cost = t.kind === 'BUY' ? Math.abs(t.cash - t.tax) : absAmt;
        const dir = t.reversed ? -1 : 1;
        if (dir > 0) {
          h.shares += t.shares;
          h.costBasis += cost;
          h.firstBuy ??= t.date;
        } else {
          h.shares -= t.shares;
          h.costBasis -= cost;
        }
        if (t.kind === 'BONUS') totals.bonus += dir * absAmt;
        h.trades++;
        break;
      }
      case 'SELL': {
        const avg = h.shares > EPS ? h.costBasis / h.shares : 0;
        const proceeds = Math.abs(t.cash - t.tax); // net of fees, pre-tax
        const gain = proceeds - avg * t.shares;
        if (!t.reversed) {
          if (t.shares > h.shares + 1e-6) oversold++;
          h.realized += gain;
          totals.realized += gain;
          h.costBasis -= avg * Math.min(t.shares, h.shares);
          h.shares -= t.shares;
        } else {
          h.realized -= gain;
          totals.realized -= gain;
          h.costBasis += avg * t.shares;
          h.shares += t.shares;
        }
        h.trades++;
        break;
      }
      case 'DIVIDEND':
        h.dividends += t.cash;
        totals.dividends += t.cash;
        break;
    }
    if (Math.abs(h.shares) < 1e-7) {
      h.shares = 0;
      h.costBasis = 0;
    }
    if (h.shares < 0) {
      h.shares = 0;
      h.costBasis = 0;
    }
    h.avgCost = h.shares > EPS ? h.costBasis / h.shares : 0;
  }
  if (oversold) warnings.push(`${oversold} sell(s) exceed the reconstructed position — the export may be missing earlier buys or transfers in.`);
  return { holdings: [...map.values()], totals, warnings };
}

/** External cash flows from the investor's perspective (negative = paid in). */
export function externalFlows(txs: Transaction[], scope: Scope): CashFlow[] {
  const out: CashFlow[] = [];
  for (const t of txs) {
    if (scope === 'account') {
      if (EXTERNAL_KINDS.has(t.kind) && t.cash !== 0) out.push({ date: t.date, amount: -t.cash });
    } else if ((t.kind === 'BUY' || t.kind === 'SELL' || t.kind === 'DIVIDEND') && t.cash !== 0) {
      out.push({ date: t.date, amount: t.cash });
    }
  }
  return out;
}

export interface Valuation {
  marketValue: number;
  cash: number;
  autoTotal: number;
  /** Holdings with no user-entered price, valued at their last trade price. */
  estimatedKeys: string[];
}

export function valueHoldings(holdings: Holding[], prices: Record<string, number>, cashBalance: number, scope: Scope): Valuation {
  let mv = 0;
  const estimatedKeys: string[] = [];
  for (const h of holdings) {
    if (h.shares <= 0) continue;
    const p = prices[h.key];
    if (p != null && Number.isFinite(p)) mv += h.shares * p;
    else {
      mv += h.shares * (h.lastPrice ?? h.avgCost);
      estimatedKeys.push(h.key);
    }
  }
  const cash = scope === 'account' ? cashBalance : 0;
  return { marketValue: mv, cash, autoTotal: mv + cash, estimatedKeys };
}

export interface TimelinePoint {
  date: string;
  day: number;
  invested: number;
  portfolio: number | null;
  fixed?: number;
  benchmark?: number | null;
}

/**
 * Daily-ish series of cumulative net invested capital and an estimated portfolio value,
 * marking each position at its most recent trade price (the export has no historical
 * quotes). The final point is pinned to the actual valuation.
 */
export function buildTimeline(
  txs: Transaction[],
  flows: CashFlow[],
  scope: Scope,
  endDate: string,
  endValue: number,
  maxPoints = 500,
): TimelinePoint[] {
  if (!flows.length) return [];
  const start = dayNumber(flows[0].date);
  const end = Math.max(dayNumber(endDate), start);
  const step = Math.max(1, Math.ceil((end - start) / maxPoints));
  const days: number[] = [];
  for (let d = start; d < end; d += step) days.push(d);
  days.push(end);

  const sortedFlows = [...flows].sort((a, b) => (a.date < b.date ? -1 : 1));
  const shares = new Map<string, number>();
  const price = new Map<string, number>();
  let cash = 0;
  let invested = 0;
  let ti = 0;
  let fi = 0;
  const out: TimelinePoint[] = [];
  for (const d of days) {
    while (ti < txs.length && dayNumber(txs[ti].date) <= d) {
      const t = txs[ti++];
      if (t.kind === 'IGNORE') continue;
      cash += t.cash;
      if (t.price && t.kind !== 'DIVIDEND') price.set(t.key, t.price);
      const dir = t.reversed ? -1 : 1;
      if (t.kind === 'BUY' || t.kind === 'BONUS') shares.set(t.key, (shares.get(t.key) ?? 0) + dir * t.shares);
      if (t.kind === 'SELL') shares.set(t.key, Math.max(0, (shares.get(t.key) ?? 0) - dir * t.shares));
    }
    while (fi < sortedFlows.length && dayNumber(sortedFlows[fi].date) <= d) invested -= sortedFlows[fi++].amount;
    let mv = 0;
    for (const [k, s] of shares) mv += s * (price.get(k) ?? 0);
    const value = d === end ? endValue : mv + (scope === 'account' ? cash : 0);
    out.push({ date: fromDayNumber(d), day: d, invested, portfolio: value });
  }
  return out;
}
