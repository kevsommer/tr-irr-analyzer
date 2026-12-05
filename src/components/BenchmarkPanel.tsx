import { useState } from 'react';
import type { BenchRun, BuiltinIndex, BuiltinSetting } from '../App';
import { fetchYahooPrices, parsePriceCsv, parsePriceJson, type PriceSeries, type Simulation } from '../lib/benchmark';
import { fmtEur, fmtPct, signClass } from '../lib/format';
import type { XirrResult } from '../lib/xirr';
import { Dropzone } from './Dropzone';

interface Props {
  fixedRate: number;
  onFixedRate: (r: number) => void;
  benchmark: PriceSeries | null;
  onBenchmark: (b: PriceSeries | null) => void;
  fromDate: string;
  toDate: string;
  actual: { value: number; irr: XirrResult };
  fixed: Simulation | null;
  runs: BenchRun[];
  builtins: { generated: string; series: BuiltinIndex[] } | null;
  builtinSetting: (b: BuiltinIndex) => BuiltinSetting;
  onBuiltin: (id: string, s: BuiltinSetting) => void;
  netInvested: number;
}

export function BenchmarkPanel(p: Props) {
  const [error, setError] = useState('');
  const [ticker, setTicker] = useState('EUNL.DE');
  const [fetchEnabled, setFetchEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  const onFile = (files: { name: string; text: string }[]) => {
    const f = files[0];
    try {
      const isJson = f.name.toLowerCase().endsWith('.json') || /^\s*[[{]/.test(f.text);
      const points = isJson ? parsePriceJson(f.text) : parsePriceCsv(f.text).points;
      p.onBenchmark({ name: f.name.replace(/\.(csv|json|txt)$/i, ''), points });
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const doFetch = async () => {
    setBusy(true);
    setError('');
    try {
      const points = await fetchYahooPrices(ticker.trim(), p.fromDate, p.toDate);
      p.onBenchmark({ name: ticker.trim().toUpperCase(), points });
    } catch (e) {
      setError(
        `Fetching ${ticker} failed (${(e as Error).message || 'network/CORS'}). Yahoo usually blocks direct browser requests — download the daily history CSV from Yahoo Finance or Investing.com and upload it instead.`,
      );
    } finally {
      setBusy(false);
    }
  };

  const irrDelta = (r: XirrResult) => (r.ok && p.actual.irr.ok ? p.actual.irr.rate - r.rate : null);

  return (
    <section className="card benchmark">
      <h2>Cash-flow-matched benchmarks</h2>
      <p className="muted small">
        Every external cash flow (same date, same euro amount) is invested in the alternative instead. This answers “what if I had put exactly the same
        money in at exactly the same times into …?”
      </p>
      <div className="bench-box builtins">
        <span className="label">Index benchmarks (bundled data, after annual ETF costs)</span>
        {!p.builtins && <span className="muted small">Loading index data…</span>}
        {p.builtins && !p.builtins.series.length && (
          <span className="muted small">
            Index data not downloaded yet. Run <code>npm run update-benchmarks</code> and reload.
          </span>
        )}
        {p.builtins?.series.map((b) => {
          const st = p.builtinSetting(b);
          return (
            <div key={b.id} className="builtin-row">
              <label className="check">
                <input type="checkbox" checked={st.enabled} onChange={(e) => p.onBuiltin(b.id, { ...st, enabled: e.target.checked })} />
                <span className={`swatch ${b.id === 'msci-world' ? 's2' : 's3'}`} />
                <strong>{b.name}</strong>
              </label>
              <label className="ter">
                <span className="muted small">TER % p.a.</span>
                <input
                  type="number"
                  min={0}
                  max={3}
                  step={0.01}
                  value={st.ter}
                  onChange={(e) => p.onBuiltin(b.id, { ...st, ter: Math.max(0, Math.min(3, Number(e.target.value) || 0)) })}
                />
              </label>
              <span className="muted small desc">
                {b.description} Data {b.start} → {b.end}.
              </span>
            </div>
          );
        })}
      </div>
      <div className="bench-controls">
        <div className="bench-box">
          <label htmlFor="rate">
            <span>Fixed annual yield (Tagesgeld)</span>
            <strong className="mono">{p.fixedRate.toFixed(2)} % p.a.</strong>
          </label>
          <input id="rate" type="range" min={0} max={10} step={0.05} value={p.fixedRate} onChange={(e) => p.onFixedRate(Number(e.target.value))} />
          <div className="range-labels muted small">
            <span>0 %</span>
            <span>10 %</span>
          </div>
        </div>
        <div className="bench-box">
          <span className="label">Your own benchmark price series (optional)</span>
          {p.benchmark ? (
            <div className="bench-loaded">
              <span>
                <strong>{p.benchmark.name}</strong>
                <span className="muted small">
                  {' '}
                  · {p.benchmark.points.length} prices · {p.benchmark.points[0].date} → {p.benchmark.points[p.benchmark.points.length - 1].date}
                </span>
              </span>
              <button className="btn ghost" onClick={() => p.onBenchmark(null)}>Remove</button>
            </div>
          ) : (
            <Dropzone onFiles={onFile} label="Upload daily prices (CSV / JSON)" accept=".csv,.json,.txt" multiple={false} />
          )}
          <p className="muted small">Yahoo Finance “Historical data” CSV (uses Adj Close), Investing.com CSV, or JSON [{'{'}date, close{'}'}]. Use a EUR-listed ETF to avoid FX effects.</p>
          <label className="check small">
            <input type="checkbox" checked={fetchEnabled} onChange={(e) => setFetchEnabled(e.target.checked)} />
            Allow fetching public prices online
          </label>
          {fetchEnabled && (
            <div className="fetch-row">
              <input value={ticker} onChange={(e) => setTicker(e.target.value)} aria-label="Ticker" list="tickers" />
              <datalist id="tickers">
                <option value="EUNL.DE">iShares Core MSCI World (Xetra)</option>
                <option value="VUAA.DE">Vanguard S&amp;P 500 Acc (Xetra)</option>
                <option value="VWCE.DE">Vanguard FTSE All-World Acc (Xetra)</option>
                <option value="SXR8.DE">iShares Core S&amp;P 500 (Xetra)</option>
              </datalist>
              <button className="btn" onClick={doFetch} disabled={busy || !ticker.trim()}>
                {busy ? 'Fetching…' : 'Fetch'}
              </button>
              <span className="muted small">Sends only “{ticker || '…'}” and the date range to Yahoo Finance.</span>
            </div>
          )}
          {error && <p className="warn small">{error}</p>}
        </div>
      </div>

      <div className="table-wrap">
        <table className="table comparison">
          <thead>
            <tr>
              <th>Scenario</th>
              <th className="num">Ending value</th>
              <th className="num">Profit</th>
              <th className="num">IRR p.a.</th>
              <th className="num">Your IRR vs. this</th>
            </tr>
          </thead>
          <tbody>
            <tr className="actual">
              <td>
                <span className="swatch s1" /> Your portfolio
              </td>
              <td className="num">{fmtEur(p.actual.value)}</td>
              <td className={`num ${signClass(p.actual.value - p.netInvested)}`}>{fmtEur(p.actual.value - p.netInvested)}</td>
              <td className="num">{p.actual.irr.ok ? fmtPct(p.actual.irr.rate) : '—'}</td>
              <td className="num muted">—</td>
            </tr>
            {p.fixed && (
              <Row name={`Fixed ${p.fixedRate.toFixed(2)} % p.a.`} color="var(--series-4)" sim={p.fixed} net={p.netInvested} delta={irrDelta(p.fixed.irr)} />
            )}
            {p.runs.map((r) => (
              <Row key={r.id} name={r.name} color={r.color} sim={r.sim} net={p.netInvested} delta={irrDelta(r.sim.irr)} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Row({ name, color, sim, net, delta }: { name: string; color: string; sim: Simulation; net: number; delta: number | null }) {
  return (
    <tr>
      <td>
        <span className="swatch" style={{ background: color }} /> {name}
      </td>
      <td className="num">{fmtEur(sim.finalValue)}</td>
      <td className={`num ${signClass(sim.finalValue - net)}`}>{fmtEur(sim.finalValue - net)}</td>
      <td className="num">{sim.irr.ok ? fmtPct(sim.irr.rate) : '—'}</td>
      <td className={`num ${signClass(delta)}`}>{delta == null ? '—' : `${delta >= 0 ? '+' : ''}${(delta * 100).toFixed(2)} pp`}</td>
    </tr>
  );
}
