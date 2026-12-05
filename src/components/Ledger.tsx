import { useMemo, useState } from 'react';
import { fmtEur, fmtNum, signClass } from '../lib/format';
import { KIND_LABEL, KINDS, type Kind } from '../lib/mapping';
import type { Transaction } from '../lib/normalize';

const PAGE = 50;

export function Ledger({ transactions }: { transactions: Transaction[] }) {
  const [kind, setKind] = useState<Kind | 'ALL'>('ALL');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return transactions
      .filter(
        (t) =>
          (kind === 'ALL' || t.kind === kind) &&
          (!from || t.date >= from) &&
          (!to || t.date <= to) &&
          (!needle || `${t.name} ${t.isin} ${t.description} ${t.typeKey}`.toLowerCase().includes(needle)),
      )
      .slice()
      .reverse();
  }, [transactions, kind, q, from, to]);

  const counts = useMemo(() => {
    const m = new Map<Kind, number>();
    for (const t of transactions) m.set(t.kind, (m.get(t.kind) ?? 0) + 1);
    return m;
  }, [transactions]);

  const sum = filtered.reduce((s, t) => s + t.cash, 0);

  return (
    <section className="card">
      <div className="card-head">
        <h2>Transaction ledger</h2>
        <span className="muted small">
          {filtered.length} of {transactions.length} · net cash effect <span className={signClass(sum)}>{fmtEur(sum)}</span>
        </span>
      </div>
      <div className="filters">
        <select value={kind} onChange={(e) => { setKind(e.target.value as Kind | 'ALL'); setLimit(PAGE); }} aria-label="Filter by type">
          <option value="ALL">All types</option>
          {KINDS.filter((k) => counts.get(k)).map((k) => (
            <option key={k} value={k}>
              {KIND_LABEL[k]} ({counts.get(k)})
            </option>
          ))}
        </select>
        <input type="search" placeholder="Search name, ISIN, description…" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
      </div>
      <div className="table-wrap">
        <table className="table compact">
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Security / description</th>
              <th className="num">Shares</th>
              <th className="num">Price</th>
              <th className="num">Fee</th>
              <th className="num">Tax</th>
              <th className="num">Cash effect</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, limit).map((t) => (
              <tr key={t.uid}>
                <td className="mono nowrap">{t.date}</td>
                <td>
                  <span className={`tag k-${t.kind.toLowerCase()}`}>{KIND_LABEL[t.kind].split(' (')[0]}</span>
                  {t.reversed && <span className="tag rev" title="Reversal / correction">reversal</span>}
                </td>
                <td>
                  <div className="ellipsis">{t.name || t.description || t.typeKey}</div>
                  {t.name && t.description && <div className="muted small ellipsis">{t.description}</div>}
                </td>
                <td className="num">{t.shares ? fmtNum(t.shares) : ''}</td>
                <td className="num">{t.price && t.kind !== 'DIVIDEND' ? fmtEur(t.price) : ''}</td>
                <td className="num">{t.fee ? fmtEur(t.fee) : ''}</td>
                <td className="num">{t.tax ? fmtEur(t.tax) : ''}</td>
                <td className={`num ${signClass(t.cash)}`}>{fmtEur(t.cash)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length > limit && (
        <button className="btn ghost more" onClick={() => setLimit((l) => l + PAGE * 5)}>
          Show more ({filtered.length - limit} remaining)
        </button>
      )}
    </section>
  );
}
