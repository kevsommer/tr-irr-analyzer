import Papa from 'papaparse';
import { describe, expect, it } from 'vitest';
import { classifyType, detectColumns } from './mapping';
import { defaultSettings, normalize, type RawRow } from './normalize';
import { parseNumber, detectDecimal } from './numbers';
import { parseDate } from './dates';
import { buildHoldings, externalFlows } from './portfolio';
import { demoCsv } from './demo';

const TR_HEADER = 'datetime,date,account_type,category,type,asset_class,name,symbol,shares,price,amount,fee,tax,currency,original_amount,original_currency,fx_rate,description,transaction_id,counterparty_name,counterparty_iban,payment_reference,mcc_code';

function parse(csv: string): { rows: RawRow[]; headers: string[] } {
  const r = Papa.parse<RawRow>(csv.trim(), { header: true, skipEmptyLines: true });
  return { rows: r.data, headers: r.meta.fields ?? [] };
}

function run(csv: string) {
  const { rows, headers } = parse(csv);
  return normalize(rows, defaultSettings(detectColumns(headers)));
}

describe('column detection', () => {
  it('maps the Trade Republic export headers', () => {
    const cols = detectColumns(TR_HEADER.split(','));
    expect(cols).toMatchObject({
      date: 'date', datetime: 'datetime', type: 'type', category: 'category', amount: 'amount', shares: 'shares',
      price: 'price', fee: 'fee', tax: 'tax', isin: 'symbol', name: 'name', currency: 'currency',
      description: 'description', transactionId: 'transaction_id',
    });
  });
  it('maps German headers', () => {
    const cols = detectColumns(['Datum', 'Typ', 'Wert', 'ISIN', 'Anzahl', 'Gebühren', 'Steuern', 'Notiz']);
    expect(cols).toMatchObject({ date: 'Datum', type: 'Typ', amount: 'Wert', isin: 'ISIN', shares: 'Anzahl', fee: 'Gebühren', tax: 'Steuern', description: 'Notiz' });
  });
});

describe('type classification (DE + EN)', () => {
  it.each([
    ['Kauf', 'BUY'], ['Buy', 'BUY'], ['Verkauf', 'SELL'], ['Sell', 'SELL'], ['Sparplan', 'BUY'], ['Savings plan', 'BUY'],
    ['TRADING / SAVINGS_PLAN', 'BUY'], ['Dividende', 'DIVIDEND'], ['CORPORATE_ACTION / DIVIDEND', 'DIVIDEND'],
    ['Zinsen', 'INTEREST'], ['CASH / INTEREST_PAYMENT', 'INTEREST'], ['Einzahlung', 'DEPOSIT'], ['Deposit', 'DEPOSIT'],
    ['CASH / CUSTOMER_INBOUND', 'DEPOSIT'], ['Auszahlung', 'WITHDRAWAL'], ['Withdrawal', 'WITHDRAWAL'],
    ['CASH / CUSTOMER_OUTBOUND_REQUEST', 'WITHDRAWAL'], ['CARD / CARD_TRANSACTION', 'CARD'], ['TRADING / SAVEBACK', 'BONUS'],
    ['CASH / REFERRAL', 'INCOME'], ['Prämie', 'INCOME'], ['CASH / TRANSFER_INBOUND', 'DEPOSIT'], ['CASH / DISTRIBUTION', 'DIVIDEND'],
    ['CASH / TAX_OPTIMIZATION', 'TAX'], ['CASH / DIVIDEND', 'DIVIDEND'], ['TRADING / Transaktion', 'OTHER'],
  ])('%s → %s', (label, kind) => expect(classifyType(label)).toBe(kind));
});

describe('number & date parsing', () => {
  it('parses European and standard decimals', () => {
    expect(parseNumber('1.234,56', 'comma')).toBe(1234.56);
    expect(parseNumber('-1,234.56', 'dot')).toBe(-1234.56);
    expect(parseNumber('12,5 €', 'comma')).toBe(12.5);
    expect(parseNumber('', 'dot')).toBeNull();
    expect(detectDecimal(['1.234,56', '12,50', '3'])).toBe('comma');
    expect(detectDecimal(['1234.56', '0.123456'])).toBe('dot');
  });
  it('parses ISO 8601 timestamps and German dates', () => {
    expect(parseDate('2024-03-05T09:15:00.000Z')).toBe('2024-03-05');
    expect(parseDate('05.03.2024')).toBe('2024-03-05');
    expect(parseDate('03/05/2024', 'mdy')).toBe('2024-03-05');
    expect(parseDate('Mar 05, 2024')).toBe('2024-03-05');
    expect(parseDate('2024-02-30')).toBeNull();
  });
});

describe('dividend corrections are netted, not double-counted', () => {
  it('signed export: booking + negative Storno + rebooking = corrected dividend only', () => {
    const csv = `${TR_HEADER}
2024-05-10T08:00:00Z,2024-05-10,DEFAULT,CORPORATE_ACTION,DIVIDEND,STOCK,Allianz SE,DE0008404005,8,,100.00,,-26.38,EUR,,,,Dividend,d1,,,,
2024-05-13T08:00:00Z,2024-05-13,DEFAULT,CORPORATE_ACTION,DIVIDEND,STOCK,Allianz SE,DE0008404005,8,,-100.00,,26.38,EUR,,,,Storno Dividend,d2,,,,
2024-05-13T08:05:00Z,2024-05-13,DEFAULT,CORPORATE_ACTION,DIVIDEND,STOCK,Allianz SE,DE0008404005,8,,110.40,,-29.12,EUR,,,,Dividend corrected,d3,,,,`;
    const res = run(csv);
    expect(res.signedUsed).toBe(true);
    const { totals, holdings } = buildHoldings(res.transactions);
    expect(totals.dividends).toBeCloseTo(110.4 - 29.12, 6);
    expect(holdings[0].dividends).toBeCloseTo(81.28, 6);
    expect(res.transactions[1].reversed).toBe(true);
  });

  it('unsigned German export: a Storno row with a positive amount is reversed by keyword', () => {
    const csv = `Datum;Typ;Wert;ISIN;Notiz;Steuern
10.05.2024;Dividende;100,00;DE0008404005;Dividende Allianz;26,38
13.05.2024;Dividende;100,00;DE0008404005;Storno Dividende Allianz;26,38
13.05.2024;Dividende;110,40;DE0008404005;Dividende Allianz;29,12`;
    const res = run(csv);
    expect(res.signedUsed).toBe(false);
    expect(res.decimalUsed).toBe('comma');
    const { totals } = buildHoldings(res.transactions);
    expect(totals.dividends).toBeCloseTo(110.4 - 29.12, 6);
    expect(totals.taxes).toBeCloseTo(29.12, 6);
  });
});

describe('deduplication & holdings', () => {
  const base = `${TR_HEADER}
2024-01-01T07:00:00Z,2024-01-01,DEFAULT,CASH,CUSTOMER_INBOUND,,,,,,1000.00,,,EUR,,,,In,t1,,,,
2024-01-02T09:00:00Z,2024-01-02,DEFAULT,TRADING,BUY,FUND,MSCI World,IE00B4L5Y983,10,80,-800.00,-1.00,,EUR,,,,Buy,t2,,,,
2024-06-03T09:00:00Z,2024-06-03,DEFAULT,TRADING,SELL,FUND,MSCI World,IE00B4L5Y983,-4,100,400.00,-1.00,-20.00,EUR,,,,Sell,t3,,,,
2024-07-01T07:00:00Z,2024-07-01,DEFAULT,CASH,CUSTOMER_OUTBOUND_REQUEST,,,,,,-300.00,,,EUR,,,,Out,t4,,,,`;

  it('removes rows repeated across overlapping exports by transaction_id', () => {
    const lines = base.split('\n');
    const res = run([...lines, ...lines.slice(2)].join('\n'));
    expect(res.duplicatesRemoved).toBe(3);
    expect(res.transactions).toHaveLength(4);
  });

  it('reconstructs shares, average cost, realized gain, fees and cash', () => {
    const { transactions } = run(base);
    const { holdings, totals } = buildHoldings(transactions);
    const h = holdings[0];
    expect(h.shares).toBeCloseTo(6, 9);
    expect(h.costBasis).toBeCloseTo(801 * 0.6, 6); // cost incl. fee
    expect(h.realized).toBeCloseTo(399 - 801 * 0.4, 6); // proceeds net of fee, pre-tax
    expect(totals.fees).toBeCloseTo(2, 9);
    expect(totals.taxes).toBeCloseTo(20, 9);
    expect(totals.cashBalance).toBeCloseTo(1000 - 801 + 379 - 300, 6);
  });

  it('referral bonus is internal cash income, not an external deposit', () => {
    const csv = `${base}
2024-08-01T07:00:00Z,2024-08-01,DEFAULT,CASH,REFERRAL,,,,,,15.000000,,,EUR,,,,Referral,t5,,,,`;
    const { transactions } = run(csv);
    const { totals } = buildHoldings(transactions);
    expect(transactions[transactions.length - 1].kind).toBe('INCOME');
    expect(totals.otherIncome).toBeCloseTo(15, 9);
    expect(totals.cashBalance).toBeCloseTo(1000 - 801 + 379 - 300 + 15, 6);
    expect(externalFlows(transactions, 'account')).toHaveLength(2);
  });

  it('account scope uses only deposits/withdrawals; securities scope uses trades', () => {
    const { transactions } = run(base);
    expect(externalFlows(transactions, 'account')).toEqual([
      { date: '2024-01-01', amount: -1000 },
      { date: '2024-07-01', amount: 300 },
    ]);
    expect(externalFlows(transactions, 'securities')).toEqual([
      { date: '2024-01-02', amount: -801 },
      { date: '2024-06-03', amount: 379 },
    ]);
  });
});

describe('demo data', () => {
  it('parses cleanly with dedupe, the Storno case, and no unknown rows', () => {
    const res = run(demoCsv());
    expect(res.duplicatesRemoved).toBe(8);
    expect(res.transactions.some((t) => t.kind === 'OTHER')).toBe(false);
    expect(res.transactions.some((t) => t.kind === 'DIVIDEND' && t.reversed)).toBe(true);
    const { totals } = buildHoldings(res.transactions);
    expect(totals.cashBalance).toBeGreaterThan(0);
  });
});
