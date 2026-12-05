export interface Quote {
  isin: string;
  symbol: string;
  exchange: string;
  currency: string;
  price: number;
  priceEur: number;
  time: string; // ISO timestamp of the quote
}

const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/** Structural ISIN check including the Luhn-style check digit. */
export function isIsin(s: string | null | undefined): boolean {
  if (!s || !ISIN_RE.test(s)) return false;
  const digits = s
    .slice(0, 11)
    .split('')
    .map((c) => (/\d/.test(c) ? c : String(c.charCodeAt(0) - 55)))
    .join('');
  let sum = 0;
  let dbl = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (dbl) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    dbl = !dbl;
  }
  return (10 - (sum % 10)) % 10 === Number(s[11]);
}

/**
 * Normalise a quote currency: Yahoo reports London prices in pence ("GBp"/"GBX")
 * and Johannesburg in cents ("ZAc"). Returns the ISO currency and the divisor.
 */
export function normaliseCurrency(currency: string): { iso: string; divisor: number } {
  if (currency === 'GBp' || currency === 'GBX') return { iso: 'GBP', divisor: 100 };
  if (currency === 'ZAc' || currency === 'ZAC') return { iso: 'ZAR', divisor: 100 };
  if (currency === 'ILA') return { iso: 'ILS', divisor: 100 };
  return { iso: currency.toUpperCase(), divisor: 1 };
}

/** Browser side: ask the local dev/preview server for a quote. Only the ISIN is sent. */
export async function fetchQuote(isin: string): Promise<Quote> {
  let res: Response;
  try {
    res = await fetch(`/api/quote?isin=${encodeURIComponent(isin)}`, { cache: 'no-store' });
  } catch {
    throw new Error('Local price service unreachable');
  }
  if (res.status === 404 && !res.headers.get('content-type')?.includes('json'))
    throw new Error('Price lookup needs the local server — start the app with `npm run dev` or `npm run preview`');
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as Quote;
}

/** OpenFIGI exchange codes → Yahoo Finance symbol suffixes, in order of preference (EUR venues first). */
const FIGI_EXCHANGES: [string, string][] = [
  ['GY', '.DE'], // Xetra
  ['GF', '.F'], // Frankfurt
  ['US', ''], // US composite
  ['LN', '.L'],
  ['NA', '.AS'],
  ['FP', '.PA'],
  ['IM', '.MI'],
  ['SM', '.MC'],
  ['SW', '.SW'],
  ['BB', '.BR'],
  ['AV', '.VI'],
  ['DC', '.CO'],
  ['SS', '.ST'],
  ['NO', '.OL'],
  ['FH', '.HE'],
  ['ID', '.IR'],
  ['CN', '.TO'],
  ['JT', '.T'],
  ['AU', '.AX'],
];

/** Turn an OpenFIGI mapping result into Yahoo symbols to try, best venue first. */
export function figiToYahooSymbols(rows: { ticker?: string; exchCode?: string }[]): string[] {
  const out: string[] = [];
  for (const [code, suffix] of FIGI_EXCHANGES) {
    const row = rows.find((r) => r.exchCode === code && r.ticker);
    if (!row) continue;
    const sym = row.ticker!.replace(/\//g, '-').replace(/\*$/, '') + suffix;
    if (!out.includes(sym)) out.push(sym);
  }
  return out;
}
