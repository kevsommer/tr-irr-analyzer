import { describe, expect, it } from 'vitest';
import { brent, xirr, xnpv } from './xirr';

describe('xirr — Excel XIRR reference cases (dayBase 365)', () => {
  it('matches the Microsoft Excel documentation example (0.373362535)', () => {
    const flows = [
      { date: '2008-01-01', amount: -10000 },
      { date: '2008-03-01', amount: 2750 },
      { date: '2008-10-30', amount: 4250 },
      { date: '2009-02-15', amount: 3250 },
      { date: '2009-04-01', amount: 2750 },
    ];
    const r = xirr(flows, { dayBase: 365 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rate).toBeCloseTo(0.373362535, 8);
  });

  it('single period: -1000 → +1100 after 365 days is exactly 10%', () => {
    const r = xirr([{ date: '2019-01-01', amount: -1000 }, { date: '2020-01-01', amount: 1100 }], { dayBase: 365 });
    expect(r.ok && r.rate).toBeCloseTo(0.1, 12);
  });

  it('leap year span with 365 base equals the closed form 1.1^(365/366) - 1', () => {
    const r = xirr([{ date: '2020-01-01', amount: -1000 }, { date: '2021-01-01', amount: 1100 }], { dayBase: 365 });
    expect(r.ok && r.rate).toBeCloseTo(Math.pow(1.1, 365 / 366) - 1, 12);
  });

  it('negative return: -1000 → 800 over two years (Excel: -0.105572...)', () => {
    const r = xirr([{ date: '2018-01-01', amount: -1000 }, { date: '2020-01-01', amount: 800 }], { dayBase: 365 });
    expect(r.ok && r.rate).toBeCloseTo(Math.pow(0.8, 365 / 730) - 1, 10);
  });

  it('monthly savings plan with a final valuation', () => {
    // 12 monthly deposits of 100 and a value of 1250 on the last day; verified via xnpv ≈ 0
    const flows = Array.from({ length: 12 }, (_, i) => ({ date: `2023-${String(i + 1).padStart(2, '0')}-01`, amount: -100 }));
    flows.push({ date: '2023-12-31', amount: 1250 });
    const r = xirr(flows, { dayBase: 365 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(Math.abs(xnpv(r.rate, flows, 365))).toBeLessThan(1e-6);
      expect(r.rate).toBeGreaterThan(0.07);
      expect(r.rate).toBeLessThan(0.08);
    }
  });
});

describe('xirr — 365.25 day base and edge cases', () => {
  it('uses days/365.25 by default', () => {
    const r = xirr([{ date: '2019-01-01', amount: -1000 }, { date: '2020-01-01', amount: 1100 }]);
    expect(r.ok && r.rate).toBeCloseTo(Math.pow(1.1, 365.25 / 365) - 1, 12);
  });

  it('rejects flows that never change sign', () => {
    expect(xirr([{ date: '2020-01-01', amount: -1 }, { date: '2021-01-01', amount: -1 }]).ok).toBe(false);
    expect(xirr([{ date: '2020-01-01', amount: 1 }]).ok).toBe(false);
    expect(xirr([]).ok).toBe(false);
  });

  it('rejects flows all on the same day', () => {
    expect(xirr([{ date: '2020-01-01', amount: -1 }, { date: '2020-01-01', amount: 2 }]).ok).toBe(false);
  });

  it('handles near-total loss (-99%) and huge gains', () => {
    const loss = xirr([{ date: '2020-01-01', amount: -1000 }, { date: '2021-01-01', amount: 10 }], { dayBase: 366 });
    expect(loss.ok && loss.rate).toBeCloseTo(-0.99, 8);
    const gain = xirr([{ date: '2020-01-01', amount: -1 }, { date: '2020-02-01', amount: 3 }], { dayBase: 365 });
    expect(gain.ok && gain.rate).toBeCloseTo(Math.pow(3, 365 / 31) - 1, 2);
  });

  it('falls back to Brent when Newton is given a hopeless guess', () => {
    const flows = [{ date: '2020-01-01', amount: -1000 }, { date: '2021-01-01', amount: 1500 }];
    const r = xirr(flows, { dayBase: 366, guess: 500 });
    expect(r.ok && r.rate).toBeCloseTo(0.5, 9);
  });

  it('brent finds sqrt(2)', () => {
    expect(brent((x) => x * x - 2, 0, 2)).toBeCloseTo(Math.SQRT2, 10);
    expect(brent((x) => x * x + 1, 0, 2)).toBeNull();
  });
});
