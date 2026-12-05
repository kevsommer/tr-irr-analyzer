import { dayNumber } from './dates';

/** A dated cash flow from the investor's point of view: negative = money paid in, positive = money received. */
export interface CashFlow {
  date: string; // ISO YYYY-MM-DD
  amount: number;
}

export interface XirrOptions {
  /** Day-count denominator. 365.25 (default) or 365 to match Excel's XIRR exactly. */
  dayBase?: number;
  guess?: number;
}

export type XirrResult = { ok: true; rate: number; method: 'newton' | 'brent' } | { ok: false; reason: string };

interface Prepared {
  t: number[];
  a: number[];
}

function prepare(flows: CashFlow[], base: number): Prepared {
  const days = flows.map((f) => dayNumber(f.date));
  const d0 = Math.min(...days);
  return { t: days.map((d) => (d - d0) / base), a: flows.map((f) => f.amount) };
}

function npv(rate: number, p: Prepared): number {
  const l = Math.log1p(rate);
  let s = 0;
  for (let i = 0; i < p.a.length; i++) s += p.a[i] * Math.exp(-p.t[i] * l);
  return s;
}

function dnpv(rate: number, p: Prepared): number {
  const l = Math.log1p(rate);
  let s = 0;
  for (let i = 0; i < p.a.length; i++) s -= p.t[i] * p.a[i] * Math.exp(-(p.t[i] + 1) * l);
  return s;
}

/** Net present value of dated cash flows, discounted to the earliest date. */
export function xnpv(rate: number, flows: CashFlow[], dayBase = 365.25): number {
  return npv(rate, prepare(flows, dayBase));
}

/** Brent's method on [a, b] where f(a) and f(b) have opposite signs. */
export function brent(f: (x: number) => number, a: number, b: number, tol = 1e-12, maxIter = 200): number | null {
  let fa = f(a);
  let fb = f(b);
  if (!Number.isFinite(fa) || !Number.isFinite(fb) || fa * fb > 0) return null;
  if (Math.abs(fa) < Math.abs(fb)) {
    [a, b] = [b, a];
    [fa, fb] = [fb, fa];
  }
  let c = a;
  let fc = fa;
  let d = b - a;
  let mflag = true;
  for (let i = 0; i < maxIter; i++) {
    if (fb === 0 || Math.abs(b - a) < tol) return b;
    let s: number;
    if (fa !== fc && fb !== fc) {
      s = (a * fb * fc) / ((fa - fb) * (fa - fc)) + (b * fa * fc) / ((fb - fa) * (fb - fc)) + (c * fa * fb) / ((fc - fa) * (fc - fb));
    } else {
      s = b - (fb * (b - a)) / (fb - fa);
    }
    const lo = (3 * a + b) / 4;
    const cond1 = !((s > Math.min(lo, b) && s < Math.max(lo, b)));
    const cond2 = mflag && Math.abs(s - b) >= Math.abs(b - c) / 2;
    const cond3 = !mflag && Math.abs(s - b) >= Math.abs(c - d) / 2;
    const cond4 = mflag && Math.abs(b - c) < tol;
    const cond5 = !mflag && Math.abs(c - d) < tol;
    if (cond1 || cond2 || cond3 || cond4 || cond5) {
      s = (a + b) / 2;
      mflag = true;
    } else {
      mflag = false;
    }
    const fs = f(s);
    d = c;
    c = b;
    fc = fb;
    if (fa * fs < 0) {
      b = s;
      fb = fs;
    } else {
      a = s;
      fa = fs;
    }
    if (Math.abs(fa) < Math.abs(fb)) {
      [a, b] = [b, a];
      [fa, fb] = [fb, fa];
    }
  }
  return b;
}

const GRID = [
  -0.999999, -0.9999, -0.999, -0.99, -0.95, -0.9, -0.8, -0.7, -0.6, -0.5, -0.4, -0.3, -0.2, -0.15, -0.1, -0.05, -0.02, 0, 0.02,
  0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1, 1.5, 2, 3, 5, 10, 20, 50, 100, 1000, 1e4,
];

/**
 * Annualized internal rate of return for irregular dated cash flows:
 * solves Σ a_i / (1+r)^((d_i − d_0)/dayBase) = 0.
 * Newton–Raphson first; if it fails to converge, scans a rate grid for sign
 * changes and solves each bracket with Brent's method, returning the root
 * closest to the guess.
 */
export function xirr(flows: CashFlow[], opts: XirrOptions = {}): XirrResult {
  const base = opts.dayBase ?? 365.25;
  const guess = opts.guess ?? 0.1;
  const fl = flows.filter((f) => Number.isFinite(f.amount) && f.amount !== 0);
  if (fl.length < 2) return { ok: false, reason: 'Need at least two non-zero cash flows.' };
  if (!fl.some((f) => f.amount > 0) || !fl.some((f) => f.amount < 0))
    return { ok: false, reason: 'Cash flows need at least one positive and one negative value.' };
  const p = prepare(fl, base);
  if (Math.max(...p.t) === 0) return { ok: false, reason: 'All cash flows are on the same day.' };
  const scale = fl.reduce((s, f) => s + Math.abs(f.amount), 0);
  const f = (r: number) => npv(r, p);

  // Newton–Raphson
  let r = guess;
  for (let i = 0; i < 100; i++) {
    const v = f(r);
    const dv = dnpv(r, p);
    if (!Number.isFinite(v) || !Number.isFinite(dv) || dv === 0) break;
    const next = r - v / dv;
    if (!Number.isFinite(next) || next <= -1) break;
    if (Math.abs(next - r) < 1e-12) {
      if (Math.abs(f(next)) < 1e-7 * scale) return { ok: true, rate: next, method: 'newton' };
      break;
    }
    r = next;
  }

  // Bracketing + Brent fallback
  const roots: number[] = [];
  let prevX = GRID[0];
  let prevV = f(prevX);
  for (let i = 1; i < GRID.length; i++) {
    const x = GRID[i];
    const v = f(x);
    if (Number.isFinite(v) && Number.isFinite(prevV)) {
      if (v === 0) roots.push(x);
      else if (prevV * v < 0) {
        const root = brent(f, prevX, x);
        if (root != null) roots.push(root);
      }
    }
    prevX = x;
    prevV = v;
  }
  if (!roots.length) return { ok: false, reason: 'No rate found where the net present value crosses zero.' };
  roots.sort((x, y) => Math.abs(x - guess) - Math.abs(y - guess));
  return { ok: true, rate: roots[0], method: 'brent' };
}
