import { describe, expect, it } from 'vitest';
import { figiToYahooSymbols, isIsin, normaliseCurrency } from './quotes';

describe('quote helpers', () => {
  it('validates ISIN check digits', () => {
    for (const ok of ['US0378331005', 'IE00B4L5Y983', 'IE00BK5BQT80', 'DE0008404005']) expect(isIsin(ok)).toBe(true);
    for (const bad of ['US0378331006', 'IE00B4L5Y98', 'Apple Inc.', '', 'us0378331005']) expect(isIsin(bad)).toBe(false);
  });
  it('converts pence / cents quotes to major units', () => {
    expect(normaliseCurrency('GBp')).toEqual({ iso: 'GBP', divisor: 100 });
    expect(normaliseCurrency('USD')).toEqual({ iso: 'USD', divisor: 1 });
  });
});

describe('OpenFIGI fallback mapping', () => {
  it('prefers Xetra, then Frankfurt, then the home market', () => {
    const rows = [
      { ticker: 'GOOGL', exchCode: 'US' },
      { ticker: 'GOOGL', exchCode: 'UW' },
      { ticker: 'ABEA', exchCode: 'GF' },
      { ticker: 'ABEA', exchCode: 'GY' },
      { ticker: 'GOOG1EUR', exchCode: 'EO' },
    ];
    expect(figiToYahooSymbols(rows)).toEqual(['ABEA.DE', 'ABEA.F', 'GOOGL']);
  });
  it('converts share-class slashes to Yahoo dashes', () => {
    expect(figiToYahooSymbols([{ ticker: 'BRK/B', exchCode: 'US' }])).toEqual(['BRK-B']);
  });
});
