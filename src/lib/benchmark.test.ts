import { describe, expect, it } from 'vitest';
import { dayNumber } from './dates';
import { applyTer, parsePriceCsv, parsePriceJson, priceAt, simulateBenchmark, simulateFixedYield, unpackSeries, type BuiltinData, type PricePoint } from './benchmark';
import type { CashFlow } from './xirr';

const pts = (rows: [string, number][]): PricePoint[] => rows.map(([date, close]) => ({ date, day: dayNumber(date), close }));

describe('cash-flow-matched benchmark', () => {
  const flows: CashFlow[] = [
    { date: '2020-01-02', amount: -1000 },
    { date: '2021-01-04', amount: -1000 },
  ];

  it('buys fractional units on each flow date at that day’s close', () => {
    const series = pts([['2020-01-02', 100], ['2021-01-04', 200], ['2022-01-03', 200]]);
    const sim = simulateBenchmark(flows, series, '2022-01-03');
    expect(sim.finalValue).toBeCloseTo(10 * 200 + 5 * 200, 9);
    expect(sim.valueAt(dayNumber('2020-06-01'))).toBeCloseTo(1000, 9);
  });

  it('uses the last close before a weekend / holiday flow date', () => {
    const series = pts([['2020-01-03', 50], ['2020-01-06', 80]]);
    expect(priceAt(series, dayNumber('2020-01-05'))).toBe(50);
    expect(priceAt(series, dayNumber('2019-12-31'))).toBe(50); // before series start → first close
    const sim = simulateBenchmark([{ date: '2020-01-05', amount: -100 }], series, '2020-01-06');
    expect(sim.finalValue).toBeCloseTo(160, 9);
  });

  it('withdrawals sell units', () => {
    const series = pts([['2020-01-01', 100], ['2020-06-01', 200], ['2021-01-01', 200]]);
    const sim = simulateBenchmark([{ date: '2020-01-01', amount: -1000 }, { date: '2020-06-01', amount: 400 }], series, '2021-01-01');
    expect(sim.finalValue).toBeCloseTo((10 - 2) * 200, 9);
  });

  it('flat prices give 0% IRR and value = net deposits', () => {
    const series = pts([['2020-01-01', 42], ['2023-01-01', 42]]);
    const sim = simulateBenchmark(flows, series, '2023-01-01');
    expect(sim.finalValue).toBeCloseTo(2000, 9);
    expect(sim.irr.ok && sim.irr.rate).toBeCloseTo(0, 9);
  });

  it('fixed yield counterfactual returns exactly its own rate as IRR', () => {
    const many: CashFlow[] = [
      { date: '2019-03-01', amount: -500 },
      { date: '2020-07-15', amount: -1500 },
      { date: '2021-02-01', amount: 300 },
      { date: '2023-11-30', amount: -700 },
    ];
    for (const rate of [0, 0.025, 0.07]) {
      const sim = simulateFixedYield(many, rate, '2026-12-01');
      expect(sim.irr.ok && sim.irr.rate).toBeCloseTo(rate, 9);
    }
    const one = simulateFixedYield([{ date: '2020-01-01', amount: -1000 }], 0.03, '2021-01-01', 366);
    expect(one.finalValue).toBeCloseTo(1030, 9);
  });
});

describe('price file parsing', () => {
  it('reads Yahoo Finance CSV (prefers Adj Close)', () => {
    const csv = 'Date,Open,High,Low,Close,Adj Close,Volume\n2024-01-02,1,1,1,80.5,79.1,100\n2024-01-03,1,1,1,81,80,100\nnull,null,null,null,null,null,null';
    const r = parsePriceCsv(csv);
    expect(r.priceCol).toBe('Adj Close');
    expect(r.points.map((p) => p.close)).toEqual([79.1, 80]);
  });
  it('reads Investing.com style CSV with MM/DD/YYYY and thousands separators', () => {
    const csv = '"Date","Price","Open","High","Low","Vol.","Change %"\n"01/03/2024","3,169.18","3,160.00","3,170.00","3,150.00","","0.5%"\n"12/29/2023","3,150.00","3,140.00","3,160.00","3,130.00","","0.1%"';
    const r = parsePriceCsv(csv);
    expect(r.points[0]).toMatchObject({ date: '2023-12-29', close: 3150 });
    expect(r.points[1]).toMatchObject({ date: '2024-01-03', close: 3169.18 });
  });
  it('reads German CSV and JSON arrays', () => {
    const r = parsePriceCsv('Datum;Schlusskurs\n02.01.2024;80,50\n03.01.2024;81,25');
    expect(r.points.map((p) => p.close)).toEqual([80.5, 81.25]);
    const j = parsePriceJson('[{"date":"2024-01-02","close":10},{"date":"2024-01-03","close":11}]');
    expect(j).toHaveLength(2);
  });
});

describe('TER deduction & bundled index data', () => {
  it('reduces the annual growth factor by exactly (1 − TER)', () => {
    // Index growing 8 % p.a. on a 365.25-day year
    const pts: PricePoint[] = [0, 1, 2, 3, 4, 5].map((y) => {
      const day = dayNumber('2015-01-01') + Math.round(y * 365.25);
      return { day, date: '', close: 100 * Math.pow(1.08, (day - dayNumber('2015-01-01')) / 365.25) };
    });
    const adj = applyTer(pts, 0.2);
    const yearsTotal = (adj[5].day - adj[0].day) / 365.25;
    expect(Math.pow(adj[5].close / adj[0].close, 1 / yearsTotal)).toBeCloseTo(1.08 * 0.998, 10);
    expect(applyTer(pts, 0)).toBe(pts);
  });

  it('cash-flow-matched IRR on a TER-adjusted index ≈ (1+r)(1−TER) − 1', () => {
    const start = dayNumber('2018-01-01');
    const pts: PricePoint[] = Array.from({ length: 3000 }, (_, i) => ({ day: start + i, date: '', close: 50 * Math.pow(1.1, i / 365.25) }));
    const flows: CashFlow[] = [
      { date: '2018-03-01', amount: -1000 },
      { date: '2019-06-15', amount: -2500 },
      { date: '2021-09-01', amount: 800 },
    ];
    const sim = simulateBenchmark(flows, applyTer(pts, 0.5), '2026-01-01');
    expect(sim.irr.ok && sim.irr.rate).toBeCloseTo(1.1 * 0.995 - 1, 6);
  });

  const bundled = Object.values(import.meta.glob<BuiltinData>('../data/benchmarks.json', { eager: true, import: 'default' }))[0];
  it.skipIf(!bundled)('downloaded MSCI World and S&P 500 series unpack to sane EUR histories', () => {
    for (const s of bundled!.series) {
      const pts = unpackSeries(s);
      expect(pts.length).toBeGreaterThan(5000);
      expect(pts[0].date).toBe(s.start);
      expect(pts[pts.length - 1].date).toBe(s.end);
      for (let i = 1; i < pts.length; i++) {
        expect(pts[i].day).toBeGreaterThan(pts[i - 1].day);
        expect(Math.abs(Math.log(pts[i].close / pts[i - 1].close))).toBeLessThan(0.2); // no unit/FX glitches
      }
    }
  });
});
