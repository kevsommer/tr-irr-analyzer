import { fmtEur, fmtPct, signClass } from '../lib/format';
import type { XirrResult } from '../lib/xirr';

interface Props {
  netInvested: number;
  totalIn: number;
  value: number;
  irr: XirrResult;
  dividends: number;
  interest: number;
  otherIncome: number;
  fees: number;
  taxes: number;
  realized: number;
  estimated: boolean;
}

export function Kpis(p: Props) {
  const profit = p.value - p.netInvested;
  const base = p.netInvested > 0 ? p.netInvested : p.totalIn;
  return (
    <section className="kpis">
      <Kpi label="Net invested capital" value={fmtEur(p.netInvested)} sub={`paid in ${fmtEur(p.totalIn)}`} />
      <Kpi label="Current portfolio value" value={fmtEur(p.value)} sub={p.estimated ? 'partly at last trade prices' : 'as entered'} />
      <Kpi
        label="Total profit / loss"
        value={fmtEur(profit)}
        cls={signClass(profit)}
        sub={base > 0 ? `${fmtPct(profit / base)} of net invested` : undefined}
      />
      <Kpi
        label="Annualized IRR"
        value={p.irr.ok ? fmtPct(p.irr.rate) : '—'}
        cls={p.irr.ok ? signClass(p.irr.rate) : ''}
        sub={p.irr.ok ? 'money-weighted, p.a.' : p.irr.reason}
        hero
      />
      <Kpi label="Dividends (net)" value={fmtEur(p.dividends)} sub={`interest ${fmtEur(p.interest)}${p.otherIncome ? ` · bonuses ${fmtEur(p.otherIncome)}` : ''} · realized ${fmtEur(p.realized)}`} />
      <Kpi label="Fees paid" value={fmtEur(p.fees)} sub={`taxes ${fmtEur(p.taxes)}`} />
    </section>
  );
}

function Kpi({ label, value, sub, cls = '', hero }: { label: string; value: string; sub?: string; cls?: string; hero?: boolean }) {
  return (
    <div className={`card kpi ${hero ? 'hero-kpi' : ''}`}>
      <span className="kpi-label">{label}</span>
      <span className={`kpi-value ${cls}`}>{value}</span>
      {sub && <span className="kpi-sub muted">{sub}</span>}
    </div>
  );
}
