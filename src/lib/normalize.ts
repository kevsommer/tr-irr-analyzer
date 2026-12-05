import { detectSlashOrder, parseDate } from './dates';
import { classifyType, defaultSign, isCorrectionText, type ColumnMapping, type Kind } from './mapping';
import { detectDecimal, parseNumber, type DecimalFormat, type DecimalStyle } from './numbers';

export type SignMode = 'auto' | 'signed' | 'unsigned';

export interface ImportSettings {
  columns: ColumnMapping;
  decimal: DecimalFormat;
  signMode: SignMode;
  /** If true, the amount column already contains fees and taxes (net cash). */
  amountIncludesFees: boolean;
  /** Manual overrides of the auto-classified kind, keyed by "category / type" label. */
  kindOverrides: Record<string, Kind>;
}

export interface Transaction {
  uid: string;
  index: number;
  date: string;
  sortKey: string;
  kind: Kind;
  typeKey: string;
  name: string;
  isin: string;
  /** Holding key: ISIN if present, else name. */
  key: string;
  /** Absolute number of shares on the row. */
  shares: number;
  /** Per-share price if given (else derived from amount / shares). */
  price: number | null;
  /** Raw amount as parsed (sign as in file). */
  amount: number;
  /** Absolute fee. */
  fee: number;
  /** Tax effect on cash (negative = tax paid, positive = refund). */
  tax: number;
  /** Signed effect on the cash account including fee & tax. */
  cash: number;
  /** Row reverses the normal direction for its kind (Storno / correction / refund). */
  reversed: boolean;
  isCorrection: boolean;
  currency: string;
  description: string;
  transactionId: string;
}

export interface TypeKeyInfo {
  key: string;
  count: number;
  auto: Kind;
  effective: Kind;
}

export interface NormalizeResult {
  transactions: Transaction[];
  duplicatesRemoved: number;
  invalidRows: number;
  typeKeys: TypeKeyInfo[];
  decimalUsed: DecimalStyle;
  signedUsed: boolean;
  warnings: string[];
}

export type RawRow = Record<string, string>;

export function typeKeyOf(row: RawRow, cols: ColumnMapping): string {
  const cat = cols.category ? (row[cols.category] ?? '').trim() : '';
  const typ = cols.type ? (row[cols.type] ?? '').trim() : '';
  return [cat, typ].filter(Boolean).join(' / ') || '(empty)';
}

export function defaultSettings(columns: ColumnMapping): ImportSettings {
  return { columns, decimal: 'auto', signMode: 'auto', amountIncludesFees: false, kindOverrides: {} };
}

/** Convert raw CSV rows into typed, de-duplicated, chronologically sorted transactions. */
export function normalize(rows: RawRow[], s: ImportSettings): NormalizeResult {
  const c = s.columns;
  const get = (row: RawRow, k: keyof ColumnMapping) => (c[k] ? (row[c[k]!] ?? '').trim() : '');
  const warnings: string[] = [];

  const numericSamples = function* () {
    for (const row of rows.slice(0, 2000))
      for (const k of ['amount', 'shares', 'price', 'fee', 'tax'] as const) {
        const v = get(row, k);
        if (v) yield v;
      }
  };
  const decimalUsed: DecimalStyle = s.decimal === 'auto' ? detectDecimal(numericSamples()) : s.decimal;
  const slash = detectSlashOrder(rows.slice(0, 500).map((r) => get(r, 'date')));
  const num = (v: string) => parseNumber(v, decimalUsed);

  const signedUsed = s.signMode === 'auto' ? rows.some((r) => (num(get(r, 'amount')) ?? 0) < 0) : s.signMode === 'signed';

  // Type keys
  const counts = new Map<string, number>();
  for (const row of rows) {
    const k = typeKeyOf(row, c);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const typeKeys: TypeKeyInfo[] = [...counts.entries()]
    .map(([key, count]) => {
      const auto = classifyType(key);
      return { key, count, auto, effective: s.kindOverrides[key] ?? auto };
    })
    .sort((a, b) => b.count - a.count);
  const kindOf = new Map(typeKeys.map((t) => [t.key, t.effective]));

  const seen = new Set<string>();
  let duplicatesRemoved = 0;
  let invalidRows = 0;
  const out: Transaction[] = [];

  rows.forEach((row, index) => {
    const date = parseDate(get(row, 'date'), slash) ?? parseDate(get(row, 'datetime'), slash);
    if (!date) {
      invalidRows++;
      return;
    }
    const typeKey = typeKeyOf(row, c);
    const kind = kindOf.get(typeKey) ?? 'OTHER';
    const amount = num(get(row, 'amount')) ?? 0;
    const sharesRaw = num(get(row, 'shares'));
    const priceRaw = num(get(row, 'price'));
    const feeRaw = num(get(row, 'fee'));
    const taxRaw = num(get(row, 'tax'));
    const description = get(row, 'description');
    const transactionId = get(row, 'transactionId');
    const isCorrection = isCorrectionText(typeKey, description);

    // Deduplicate overlapping exports. With a booking ID we key on ID + leg details
    // (an ID can legitimately carry several legs); without one, on the full row.
    const dedupeKey = transactionId
      ? `${transactionId}|${kind}|${amount}|${sharesRaw ?? ''}`
      : JSON.stringify(Object.keys(row).sort().map((k) => [k, row[k]]));
    if (seen.has(dedupeKey)) {
      duplicatesRemoved++;
      return;
    }
    seen.add(dedupeKey);

    const ds = defaultSign(kind);
    const absAmt = Math.abs(amount);
    let base: number;
    if (kind === 'BONUS' || kind === 'IGNORE') base = 0;
    else if (signedUsed) base = amount;
    else if (kind === 'OTHER') base = 0;
    else base = ds * absAmt * (isCorrection ? -1 : 1);
    const reversed = ds !== 0 && base !== 0 && Math.sign(base) !== ds;

    const fee = Math.abs(feeRaw ?? 0);
    const tax = taxRaw == null ? 0 : signedUsed ? taxRaw : -Math.abs(taxRaw) * (isCorrection ? -1 : 1);
    let cash = base;
    if (!s.amountIncludesFees && kind !== 'BONUS' && kind !== 'IGNORE' && kind !== 'FEE' && kind !== 'TAX') {
      cash += (reversed ? fee : -fee) + tax;
    }

    const shares = Math.abs(sharesRaw ?? 0);
    const price = priceRaw && priceRaw > 0 ? priceRaw : shares > 0 && absAmt > 0 ? absAmt / shares : null;
    const isin = get(row, 'isin');
    const name = get(row, 'name') || isin;

    out.push({
      uid: transactionId ? `${transactionId}#${index}` : `row${index}`,
      index,
      date,
      sortKey: `${date}|${get(row, 'datetime')}|${String(index).padStart(7, '0')}`,
      kind,
      typeKey,
      name,
      isin,
      key: isin || name,
      shares,
      price,
      amount,
      fee,
      tax,
      cash: roundMicro(cash),
      reversed,
      isCorrection,
      currency: get(row, 'currency') || 'EUR',
      description,
      transactionId,
    });
  });

  out.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));

  const other = out.filter((t) => t.kind === 'OTHER').length;
  if (other) warnings.push(`${other} row(s) have an unrecognised type and are not counted as cash flows. Map them in “Column & type mapping”.`);
  if (invalidRows) warnings.push(`${invalidRows} row(s) skipped because the date could not be parsed.`);
  const foreign = out.filter((t) => t.currency && t.currency.toUpperCase() !== 'EUR').length;
  if (foreign) warnings.push(`${foreign} row(s) are in a currency other than EUR; amounts are used as-is.`);

  return { transactions: out, duplicatesRemoved, invalidRows, typeKeys, decimalUsed, signedUsed, warnings };
}

function roundMicro(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}
