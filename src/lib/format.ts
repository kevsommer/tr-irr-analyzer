const eur = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat('de-DE', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 6 });

export const fmtEur = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : eur.format(x));
export const fmtEur0 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : eur0.format(x));
export const fmtPct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : pct.format(x));
export const fmtNum = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? '—' : num.format(x));
export const signClass = (x: number | null | undefined) => (x == null || !Number.isFinite(x) || Math.abs(x) < 1e-9 ? '' : x > 0 ? 'pos' : 'neg');
