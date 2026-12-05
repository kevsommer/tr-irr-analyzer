import { useMemo, useState } from 'react';
import { fmtEur, fmtNum, fmtPct, signClass } from '../lib/format';
import type { Holding } from '../lib/portfolio';
import type { Quote } from '../lib/quotes';

interface Props {
  holdings: Holding[];
  prices: Record<string, string>;
  priceNums: Record<string, number>;
  onPrice: (key: string, value: string) => void;
  quotes: Record<string, Quote>;
  onFetchPrices: () => void;
  quoteStatus: { busy: boolean; text: string };
}

type SortKey = 'name' | 'shares' | 'costBasis' | 'value' | 'allocation' | 'unrealized' | 'realized' | 'dividends' | 'fees';

export function HoldingsTable({ holdings, prices, priceNums, onPrice, quotes, onFetchPrices, quoteStatus }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'value', dir: -1 });
  const [showClosed, setShowClosed] = useState(false);

  const rows = useMemo(() => {
    const enriched = holdings.map((h) => {
      const price = priceNums[h.key] ?? h.lastPrice ?? h.avgCost;
      const value = h.shares * price;
      return { h, price, value, estimated: priceNums[h.key] == null, unrealized: value - h.costBasis };
    });
    const total = enriched.reduce((s, r) => s + r.value, 0);
    const list = enriched
      .filter((r) => showClosed || r.h.shares > 0)
      .map((r) => ({ ...r, allocation: total > 0 ? r.value / total : 0 }));
    const val = (r: (typeof list)[number]): number | string => {
      switch (sort.key) {
        case 'name':
          return r.h.name.toLowerCase();
        case 'shares':
          return r.h.shares;
        case 'costBasis':
          return r.h.costBasis;
        case 'value':
        case 'allocation':
          return r.value;
        case 'unrealized':
          return r.unrealized;
        case 'realized':
          return r.h.realized;
        case 'dividends':
          return r.h.dividends;
        case 'fees':
          return r.h.fees;
      }
    };
    return list.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [holdings, priceNums, sort, showClosed]);

  const closedCount = holdings.filter((h) => h.shares <= 0).length;
  const Th = ({ k, children, num = true }: { k: SortKey; children: React.ReactNode; num?: boolean }) => (
    <th className={num ? 'num' : ''} aria-sort={sort.key === k ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
      <button className="sort" onClick={() => setSort((s) => ({ key: k, dir: s.key === k ? ((-s.dir) as 1 | -1) : k === 'name' ? 1 : -1 }))}>
        {children}
        {sort.key === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );

  return (
    <section className="card">
      <div className="card-head">
        <h2>Holdings</h2>
        <div className="head-actions">
          <button className="btn" onClick={onFetchPrices} disabled={quoteStatus.busy} title="Opt-in: sends only the ISINs of open positions to Yahoo Finance">
            {quoteStatus.busy ? quoteStatus.text : 'Fetch current prices'}
          </button>
        {closedCount > 0 && (
          <label className="check small">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show {closedCount} closed position(s)
          </label>
        )}
        </div>
      </div>
      <p className="muted small">
        Positions without a current price are valued at their last trade price (shown in grey, no unrealized gain). Type today’s price per share, or click
        “Fetch current prices” — that sends only the ISINs to Yahoo Finance.
      </p>
      {quoteStatus.text && !quoteStatus.busy && <p className="small status">{quoteStatus.text}</p>}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <Th k="name" num={false}>
                Security
              </Th>
              <Th k="shares">Shares</Th>
              <Th k="costBasis">Cost basis</Th>
              <th className="num">Avg. buy-in</th>
              <th className="num">Current price</th>
              <Th k="value">Value</Th>
              <Th k="allocation">Allocation</Th>
              <Th k="unrealized">Unrealized</Th>
              <Th k="realized">Realized</Th>
              <Th k="dividends">Dividends</Th>
              <Th k="fees">Fees</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ h, price, value, estimated, unrealized, allocation }) => (
              <tr key={h.key} className={h.shares <= 0 ? 'closed' : ''}>
                <td>
                  <div className="sec-name">{h.name}</div>
                  <div className="muted small mono">{h.isin}</div>
                </td>
                <td className="num">{fmtNum(h.shares)}</td>
                <td className="num">{fmtEur(h.costBasis)}</td>
                <td className="num">{h.shares > 0 ? fmtEur(h.avgCost) : '—'}</td>
                <td className="num price-cell">
                  {h.shares > 0 ? (
                    <>
                    <input
                      className={`price-input ${estimated ? 'est' : ''}`}
                      inputMode="decimal"
                      placeholder={price.toFixed(2)}
                      value={prices[h.key] ?? ''}
                      onChange={(e) => onPrice(h.key, e.target.value)}
                      aria-label={`Current price for ${h.name}`}
                      title={estimated && h.lastPriceDate ? `Last trade price from ${h.lastPriceDate}` : undefined}
                    />
                    <div className="muted price-src">
                      {quotes[h.key]
                        ? `${quotes[h.key].symbol} · ${new Date(quotes[h.key].time).toLocaleDateString('de-DE')}${quotes[h.key].currency !== 'EUR' ? ` · from ${quotes[h.key].currency}` : ''}`
                        : estimated
                          ? `last trade ${h.lastPriceDate ? new Date(h.lastPriceDate).toLocaleDateString('de-DE') : ''}`
                          : 'manual'}
                    </div>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className={`num ${estimated && h.shares > 0 ? 'muted' : ''}`}>{fmtEur(value)}</td>
                <td className="num">
                  <div className="alloc">
                    <span>{fmtPct(allocation)}</span>
                    <span className="bar" style={{ width: `${Math.max(2, allocation * 100)}%` }} />
                  </div>
                </td>
                <td className={`num ${estimated ? '' : signClass(unrealized)}`}>
                  {h.shares <= 0 ? '—' : estimated ? <span className="muted small" title="Enter or fetch a current price">needs price</span> : fmtEur(unrealized)}
                </td>
                <td className={`num ${signClass(h.realized)}`}>{fmtEur(h.realized)}</td>
                <td className="num">{fmtEur(h.dividends)}</td>
                <td className="num">{fmtEur(h.fees)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
