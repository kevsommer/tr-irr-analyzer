import type { Plugin } from 'vite';
import { figiToYahooSymbols, isIsin, normaliseCurrency, type Quote } from '../src/lib/quotes';

/**
 * Tiny same-origin price lookup used by the opt-in "Fetch current prices" button.
 * Runs inside the local Vite dev/preview server (browsers can't call Yahoo directly
 * because of CORS). It accepts nothing but a syntactically valid ISIN, so it is not an
 * open proxy, and it forwards only that ISIN — never share counts or amounts.
 */
const UA = { 'User-Agent': 'Mozilla/5.0 (local-portfolio-app)' };
const TTL = 10 * 60 * 1000;
const cache = new Map<string, { at: number; value: Quote | { error: string; status: number } }>();

async function yJson(url: string) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
  return r.json();
}

async function chartMeta(symbol: string) {
  const j = await yJson(`https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`);
  const m = j?.chart?.result?.[0]?.meta;
  if (!m || typeof m.regularMarketPrice !== 'number') throw new Error(`No price for ${symbol}`);
  return m as { regularMarketPrice: number; currency: string; regularMarketTime: number; exchangeName?: string; fullExchangeName?: string; symbol: string };
}

/** Yahoo's own ISIN search. Misses some ISINs (e.g. Alphabet Class A, US02079K3059). */
async function yahooSymbols(isin: string): Promise<string[]> {
  const search = await yJson(`https://query2.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=10&newsCount=0&listsCount=0`);
  const quotes: { symbol?: string; quoteType?: string }[] = search?.quotes ?? [];
  const candidates = quotes.filter((q) => q.symbol && ['EQUITY', 'ETF', 'MUTUALFUND'].includes(q.quoteType ?? ''));
  // Prefer a EUR listing (Xetra / Frankfurt) to avoid FX conversion when Yahoo offers one.
  candidates.sort((a, b) => Number(/\.(DE|F)$/.test(b.symbol!)) - Number(/\.(DE|F)$/.test(a.symbol!)));
  return candidates.map((q) => q.symbol!);
}

/** Fallback: OpenFIGI's public ISIN → exchange-ticker mapping. Only used when Yahoo finds nothing. */
async function figiSymbols(isin: string): Promise<string[]> {
  const r = await fetch('https://api.openfigi.com/v3/mapping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ idType: 'ID_ISIN', idValue: isin }]),
  });
  if (!r.ok) throw new Error(`OpenFIGI HTTP ${r.status}`);
  const j = await r.json();
  return figiToYahooSymbols(j?.[0]?.data ?? []);
}

async function firstWithPrice(symbols: string[]) {
  for (const sym of symbols.slice(0, 5)) {
    try {
      return await chartMeta(sym);
    } catch {
      /* try next venue */
    }
  }
  return null;
}

export async function lookupQuote(isin: string): Promise<Quote> {
  let meta = await firstWithPrice(await yahooSymbols(isin));
  if (!meta) meta = await firstWithPrice(await figiSymbols(isin));
  if (!meta) throw Object.assign(new Error(`No listing found for ${isin}`), { status: 404 });
  const { iso, divisor } = normaliseCurrency(meta.currency);
  const price = meta.regularMarketPrice / divisor;
  let rate = 1;
  if (iso !== 'EUR') rate = (await chartMeta(`${iso}EUR=X`)).regularMarketPrice;
  return {
    isin,
    symbol: meta.symbol,
    exchange: meta.fullExchangeName ?? meta.exchangeName ?? '',
    currency: iso,
    price,
    priceEur: price * rate,
    time: new Date(meta.regularMarketTime * 1000).toISOString(),
  };
}

type Req = { url?: string };
type Res = { statusCode: number; setHeader(k: string, v: string): void; end(body: string): void };

async function handle(req: Req, res: Res, next: () => void) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/api/quote') return next();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  const isin = (url.searchParams.get('isin') ?? '').toUpperCase();
  if (!isIsin(isin)) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ error: 'Invalid ISIN' }));
  }
  const hit = cache.get(isin);
  let value = hit && Date.now() - hit.at < TTL ? hit.value : null;
  if (!value) {
    try {
      value = await lookupQuote(isin);
    } catch (e) {
      value = { error: (e as Error).message, status: (e as { status?: number }).status ?? 502 };
    }
    cache.set(isin, { at: Date.now(), value });
  }
  if ('error' in value) res.statusCode = value.status;
  res.end(JSON.stringify(value));
}

export function quoteProxy(): Plugin {
  return {
    name: 'local-quote-proxy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => void handle(req, res, next));
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => void handle(req, res, next));
    },
  };
}
