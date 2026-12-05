export type FieldKey =
  | 'date'
  | 'datetime'
  | 'type'
  | 'category'
  | 'amount'
  | 'shares'
  | 'price'
  | 'fee'
  | 'tax'
  | 'isin'
  | 'name'
  | 'currency'
  | 'description'
  | 'transactionId';

export interface FieldDef {
  key: FieldKey;
  label: string;
  required?: boolean;
  synonyms: string[];
}

export const FIELDS: FieldDef[] = [
  { key: 'date', label: 'Date', required: true, synonyms: ['date', 'datum', 'buchungsdatum', 'booking date', 'valuta', 'value date', 'datetime', 'timestamp', 'zeitpunkt'] },
  { key: 'datetime', label: 'Timestamp (ordering only)', synonyms: ['datetime', 'timestamp', 'zeitpunkt', 'uhrzeit', 'zeit'] },
  { key: 'type', label: 'Transaction type', required: true, synonyms: ['type', 'typ', 'transaction type', 'transaktionstyp', 'transaktionsart', 'buchungsart', 'art'] },
  { key: 'category', label: 'Category', synonyms: ['category', 'kategorie'] },
  { key: 'amount', label: 'Amount (€)', required: true, synonyms: ['amount', 'betrag', 'wert', 'value', 'total', 'summe', 'gesamtbetrag', 'gesamt'] },
  { key: 'shares', label: 'Shares', synonyms: ['shares', 'anzahl', 'stück', 'stueck', 'stk', 'quantity', 'menge', 'units'] },
  { key: 'price', label: 'Price per share', synonyms: ['price', 'kurs', 'preis', 'price per share', 'ausführungskurs', 'stückpreis'] },
  { key: 'fee', label: 'Fee', synonyms: ['fee', 'fees', 'gebühr', 'gebühren', 'gebuehren', 'kosten', 'fremdkosten'] },
  { key: 'tax', label: 'Tax', synonyms: ['tax', 'taxes', 'steuer', 'steuern'] },
  { key: 'isin', label: 'ISIN / symbol', synonyms: ['isin', 'symbol', 'wkn', 'ticker'] },
  { key: 'name', label: 'Security name', synonyms: ['name', 'wertpapier', 'titel', 'instrument', 'security', 'bezeichnung'] },
  { key: 'currency', label: 'Currency', synonyms: ['currency', 'währung', 'waehrung'] },
  { key: 'description', label: 'Description / note', synonyms: ['description', 'beschreibung', 'notiz', 'note', 'verwendungszweck', 'text', 'payment reference'] },
  { key: 'transactionId', label: 'Transaction / booking ID', synonyms: ['transaction id', 'transaktions id', 'transaktionsid', 'buchungs id', 'booking id', 'reference', 'referenz', 'id', 'order id'] },
];

export type ColumnMapping = Partial<Record<FieldKey, string>>;

export function normHeader(h: string): string {
  return h
    .replace(/^﻿/, '')
    .trim()
    .toLowerCase()
    .replace(/[_\-.]+/g, ' ')
    .replace(/\s+/g, ' ');
}

/** Auto-detect which CSV header feeds each canonical field (exact synonym match first, then substring). */
export function detectColumns(headers: string[]): ColumnMapping {
  const used = new Set<string>();
  const result: ColumnMapping = {};
  const normed = headers.map((h) => ({ h, n: normHeader(h) }));
  for (const pass of ['exact', 'contains'] as const) {
    for (const field of FIELDS) {
      if (result[field.key]) continue;
      for (const syn of field.synonyms) {
        const hit = normed.find(({ h, n }) => !used.has(h) && (pass === 'exact' ? n === syn : syn.length > 3 && n.includes(syn) && !n.startsWith('original')));
        if (hit) {
          result[field.key] = hit.h;
          used.add(hit.h);
          break;
        }
      }
    }
  }
  return result;
}

export const KINDS = [
  'BUY',
  'SELL',
  'DIVIDEND',
  'INTEREST',
  'DEPOSIT',
  'WITHDRAWAL',
  'CARD',
  'TRANSFER',
  'FEE',
  'TAX',
  'BONUS',
  'INCOME',
  'OTHER',
  'IGNORE',
] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_LABEL: Record<Kind, string> = {
  BUY: 'Buy / savings plan',
  SELL: 'Sell',
  DIVIDEND: 'Dividend',
  INTEREST: 'Interest',
  DEPOSIT: 'Deposit (external in)',
  WITHDRAWAL: 'Withdrawal (external out)',
  CARD: 'Card payment (external)',
  TRANSFER: 'Transfer (external, sign from amount)',
  FEE: 'Fee',
  TAX: 'Tax / tax refund',
  BONUS: 'Bonus shares (Saveback)',
  INCOME: 'Other income (referral, cash bonus)',
  OTHER: 'Unknown — review',
  IGNORE: 'Ignore row',
};

/** Kinds that move money across the boundary of the whole Trade Republic account. */
export const EXTERNAL_KINDS: ReadonlySet<Kind> = new Set(['DEPOSIT', 'WITHDRAWAL', 'CARD', 'TRANSFER']);

/** Expected cash-account sign of a normal (non-reversed) booking of each kind. */
export function defaultSign(kind: Kind): -1 | 0 | 1 {
  switch (kind) {
    case 'BUY':
    case 'WITHDRAWAL':
    case 'CARD':
    case 'FEE':
    case 'TAX':
      return -1;
    case 'SELL':
    case 'DIVIDEND':
    case 'INTEREST':
    case 'DEPOSIT':
    case 'TRANSFER':
    case 'INCOME':
      return 1;
    default:
      return 0;
  }
}

const RULES: [RegExp, Kind][] = [
  [/saveback/, 'BONUS'],
  // Cash credited by the broker itself (referral bonus, promotions): internal income, not a deposit.
  [/referral|empfehlung|prämie|praemie|reward|cashback|bonus|incentive|promotion/, 'INCOME'],
  [/\bcard\b|card |karte|kartenzahlung|mcc/, 'CARD'],
  [/sparplan|savings ?plan|round ?up|aufrund|roundup/, 'BUY'],
  [/verkauf|\bsell|\bsale\b|\bsold\b/, 'SELL'],
  [/kauf|\bbuy|purchase|bought/, 'BUY'],
  [/dividend|ausschüttung|ausschuettung|distribution|ertrag/, 'DIVIDEND'],
  [/zins|interest/, 'INTEREST'],
  [/einzahlung|deposit|inbound|incoming|eingang|top ?up|aufladung/, 'DEPOSIT'],
  [/auszahlung|withdraw|outbound|outgoing|payout|ausgang/, 'WITHDRAWAL'],
  [/transfer|überweisung|ueberweisung|sepa/, 'TRANSFER'],
  [/gebühr|gebuehr|\bfees?\b/, 'FEE'],
  [/steuer|\btax/, 'TAX'],
];

/** Classify a raw "category / type" label (German or English) into a canonical kind. */
export function classifyType(label: string): Kind {
  const s = ' ' + label.toLowerCase().replace(/[_\-/]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  for (const [re, kind] of RULES) if (re.test(s)) return kind;
  return 'OTHER';
}

const CORRECTION_RE = /storno|stornierung|korrektur|correction|reversal|reversed|cancel|canceled|cancelled|rückbuchung|rueckbuchung/i;

export function isCorrectionText(...parts: (string | undefined)[]): boolean {
  return parts.some((p) => !!p && CORRECTION_RE.test(p));
}
