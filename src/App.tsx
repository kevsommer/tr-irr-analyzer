import Papa from 'papaparse';
import { useEffect, useMemo, useState } from 'react';
import { BenchmarkPanel } from './components/BenchmarkPanel';
import { Dropzone } from './components/Dropzone';
import { HoldingsTable } from './components/HoldingsTable';
import { Kpis } from './components/Kpis';
import { Ledger } from './components/Ledger';
import { MappingPanel } from './components/MappingPanel';
import { PerformanceChart } from './components/PerformanceChart';
import { applyTer, simulateBenchmark, simulateFixedYield, unpackSeries, type BuiltinData, type PricePoint, type PriceSeries, type Simulation } from './lib/benchmark';
import { dayNumber, todayIso } from './lib/dates';
import { demoCsv, demoCurrentPrices } from './lib/demo';
import { fmtEur } from './lib/format';
import { detectColumns } from './lib/mapping';
import { defaultSettings, normalize, type ImportSettings, type RawRow } from './lib/normalize';
import { parseNumber } from './lib/numbers';
import { buildHoldings, buildTimeline, externalFlows, valueHoldings, type Scope } from './lib/portfolio';
import { fetchQuote, isIsin, type Quote } from './lib/quotes';
import { xirr } from './lib/xirr';

interface SourceFile {
  name: string;
  text: string;
}

interface Persisted {
  files: SourceFile[];
  settings: ImportSettings;
  scope: Scope;
  manualValue: string;
  prices: Record<string, string>;
  valuationDate: string;
  dayBase: number;
  fixedRate: number;
  benchmark: PriceSeries | null;
  builtins?: Record<string, BuiltinSetting>;
}

export interface BuiltinSetting {
  enabled: boolean;
  ter: number;
}

export interface BuiltinIndex {
  id: string;
  name: string;
  description: string;
  defaultTer: number;
  start: string;
  end: string;
  points: PricePoint[];
}

export interface BenchRun {
  id: string;
  name: string;
  color: string;
  sim: Simulation;
  points: PricePoint[];
}

const BUILTIN_COLORS: Record<string, string> = { 'msci-world': 'var(--series-2)', sp500: 'var(--series-3)' };

const STORAGE_KEY = 'tr-irr-analyzer:v1';

function loadPersisted(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Persisted) : null;
  } catch {
    return null;
  }
}

function parseFiles(files: SourceFile[]): { rows: RawRow[]; headers: string[]; errors: string[] } {
  const rows: RawRow[] = [];
  const headers: string[] = [];
  const errors: string[] = [];
  for (const f of files) {
    const res = Papa.parse<RawRow>(f.text.replace(/^﻿/, ''), { header: true, skipEmptyLines: 'greedy', transformHeader: (h) => h.trim() });
    for (const h of res.meta.fields ?? []) if (!headers.includes(h)) headers.push(h);
    rows.push(...res.data);
    if (res.errors.length) errors.push(`${f.name}: ${res.errors.length} malformed line(s) (first: ${res.errors[0].message}, row ${res.errors[0].row})`);
  }
  return { rows, headers, errors };
}

export default function App() {
  const persisted = useMemo(loadPersisted, []);
  const [files, setFiles] = useState<SourceFile[]>(persisted?.files ?? []);
  const [settings, setSettings] = useState<ImportSettings | null>(persisted?.settings ?? null);
  const [scope, setScope] = useState<Scope>(persisted?.scope ?? 'account');
  const [manualValue, setManualValue] = useState(persisted?.manualValue ?? '');
  const [prices, setPrices] = useState<Record<string, string>>(persisted?.prices ?? {});
  const [valuationDate, setValuationDate] = useState(persisted?.valuationDate ?? todayIso());
  const [dayBase, setDayBase] = useState(persisted?.dayBase ?? 365.25);
  const [fixedRate, setFixedRate] = useState(persisted?.fixedRate ?? 2.5);
  const [benchmark, setBenchmark] = useState<PriceSeries | null>(persisted?.benchmark ?? null);
  const [builtinSettings, setBuiltinSettings] = useState<Record<string, BuiltinSetting>>(persisted?.builtins ?? {});
  const [builtinData, setBuiltinData] = useState<{ generated: string; series: BuiltinIndex[] } | null>(null);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [quoteStatus, setQuoteStatus] = useState<{ busy: boolean; text: string }>({ busy: false, text: '' });
  const [remember, setRemember] = useState(!!persisted);
  const [storageError, setStorageError] = useState('');

  useEffect(() => {
    // Bundled public index histories, loaded lazily from the app's own server (no third-party request).
    // The file is generated locally (not in the repo, licensed data); the glob is empty if it is missing.
    const loader = Object.values(import.meta.glob<{ default: BuiltinData }>('./data/benchmarks.json'))[0];
    if (!loader) {
      setBuiltinData({ generated: '', series: [] });
      return;
    }
    loader().then((m) => {
      const data = m.default;
      setBuiltinData({ generated: data.generated, series: data.series.map((s) => ({ ...s, points: unpackSeries(s) })) });
    });
  }, []);

  useEffect(() => {
    try {
      if (!remember) {
        localStorage.removeItem(STORAGE_KEY);
        return;
      }
      if (!settings) return;
      const p: Persisted = { files, settings, scope, manualValue, prices, valuationDate, dayBase, fixedRate, benchmark, builtins: builtinSettings };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
      setStorageError('');
    } catch (e) {
      setStorageError(`Could not save in this browser: ${(e as Error).message}`);
    }
  }, [remember, files, settings, scope, manualValue, prices, valuationDate, dayBase, fixedRate, benchmark, builtinSettings]);

  const parsed = useMemo(() => parseFiles(files), [files]);

  const addFiles = (incoming: SourceFile[], replace = false) => {
    const next = replace ? incoming : [...files, ...incoming];
    setFiles(next);
    if (replace || !settings) setSettings(defaultSettings(detectColumns(parseFiles(next).headers)));
  };

  const loadDemo = () => {
    addFiles([{ name: 'demo-trade-republic-export.csv', text: demoCsv() }], true);
    setPrices(Object.fromEntries(Object.entries(demoCurrentPrices()).map(([k, v]) => [k, String(v)])));
    setManualValue('');
    setScope('account');
    setBenchmark(null);
  };

  const clearAll = () => {
    setFiles([]);
    setSettings(null);
    setPrices({});
    setManualValue('');
    setBenchmark(null);
  };

  const norm = useMemo(() => (settings && parsed.rows.length ? normalize(parsed.rows, settings) : null), [parsed, settings]);
  const txs = useMemo(() => (norm ? norm.transactions.filter((t) => t.date <= valuationDate) : []), [norm, valuationDate]);
  const hold = useMemo(() => buildHoldings(txs), [txs]);
  const priceNums = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(prices)) {
      const n = parseNumber(v, v.includes(',') && !v.includes('.') ? 'comma' : 'dot');
      if (n != null && n >= 0) out[k] = n;
    }
    return out;
  }, [prices]);
  const valuation = useMemo(() => valueHoldings(hold.holdings, priceNums, hold.totals.cashBalance, scope), [hold, priceNums, scope]);
  const manualNum = parseNumber(manualValue, manualValue.includes(',') ? 'comma' : 'dot');
  const currentValue = manualNum ?? valuation.autoTotal;

  const flows = useMemo(() => externalFlows(txs, scope), [txs, scope]);
  const netInvested = -flows.reduce((s, f) => s + f.amount, 0);
  const totalIn = -flows.filter((f) => f.amount < 0).reduce((s, f) => s + f.amount, 0);
  const irr = useMemo(() => xirr([...flows, { date: valuationDate, amount: currentValue }], { dayBase }), [flows, valuationDate, currentValue, dayBase]);

  const fixedSim = useMemo(() => (flows.length ? simulateFixedYield(flows, fixedRate / 100, valuationDate, dayBase) : null), [flows, fixedRate, valuationDate, dayBase]);
  const builtinSetting = (b: BuiltinIndex): BuiltinSetting => builtinSettings[b.id] ?? { enabled: true, ter: b.defaultTer };
  const benchRuns = useMemo<BenchRun[]>(() => {
    if (!flows.length) return [];
    const runs: BenchRun[] = [];
    for (const b of builtinData?.series ?? []) {
      const st = builtinSettings[b.id] ?? { enabled: true, ter: b.defaultTer };
      if (!st.enabled) continue;
      const points = applyTer(b.points, st.ter);
      runs.push({
        id: b.id,
        name: st.ter ? `${b.name} − ${st.ter.toFixed(2)} % TER` : b.name,
        color: BUILTIN_COLORS[b.id] ?? 'var(--series-5)',
        sim: simulateBenchmark(flows, points, valuationDate, dayBase),
        points,
      });
    }
    if (benchmark?.points.length)
      runs.push({ id: 'upload', name: benchmark.name, color: 'var(--series-5)', sim: simulateBenchmark(flows, benchmark.points, valuationDate, dayBase), points: benchmark.points });
    return runs;
  }, [flows, builtinData, builtinSettings, benchmark, valuationDate, dayBase]);

  const timeline = useMemo(() => {
    const pts = buildTimeline(txs, flows, scope, valuationDate, currentValue);
    return pts.map((p) => {
      const row: Record<string, number | string | null | undefined> = { ...p, fixed: fixedSim ? fixedSim.valueAt(p.day) : undefined };
      for (const r of benchRuns) row[`b_${r.id}`] = p.day >= r.points[0].day - 7 ? r.sim.valueAt(p.day) : null;
      return row;
    });
  }, [txs, flows, scope, valuationDate, currentValue, fixedSim, benchRuns]);

  const warnings = [...parsed.errors, ...(norm?.warnings ?? []), ...hold.warnings];
  for (const r of benchRuns) {
    const first = r.points[0];
    const last = r.points[r.points.length - 1];
    if (first.day > dayNumber(flows[0].date) + 7) warnings.push(`${r.name} starts ${first.date}, after your first cash flow (${flows[0].date}); earlier flows are bought at the first available price.`);
    if (last.day < dayNumber(valuationDate) - 7)
      warnings.push(`${r.name} data ends ${last.date}; the counterfactual is valued at that last price.${r.id !== 'upload' ? ' Run `npm run update-benchmarks` to refresh.' : ''}`);
  }
  if (!manualNum && valuation.estimatedKeys.length)
    warnings.push(`${valuation.estimatedKeys.length} holding(s) have no current price and are valued at their last trade price (i.e. what you paid), so their gains are missing. Use “Fetch current prices” in the holdings table, enter prices by hand, or type a total valuation.`);

  const fetchPrices = async () => {
    const targets = hold.holdings.filter((h) => h.shares > 0 && isIsin(h.isin));
    if (!targets.length) {
      setQuoteStatus({ busy: false, text: 'No open positions with a valid ISIN to look up.' });
      return;
    }
    const ok = window.confirm(
      `Look up current prices for ${targets.length} securities on Yahoo Finance?\n\n` +
        `Only the ISINs are sent (via the local server on this computer). Any ISIN Yahoo can't resolve is looked up on OpenFIGI (Bloomberg's public ISIN → ticker service). Share counts, amounts, transactions and everything else stay in your browser.\n\n` +
        targets.map((h) => `• ${h.isin}  ${h.name}`).join('\n'),
    );
    if (!ok) return;
    const failed: string[] = [];
    let done = 0;
    for (const h of targets) {
      setQuoteStatus({ busy: true, text: `Fetching ${done + 1} / ${targets.length} …` });
      try {
        const q = await fetchQuote(h.isin);
        setQuotes((prev) => ({ ...prev, [h.key]: q }));
        setPrices((prev) => ({ ...prev, [h.key]: String(Math.round(q.priceEur * 10000) / 10000) }));
      } catch (e) {
        failed.push(`${h.name} (${(e as Error).message})`);
        if (/local server|unreachable/.test((e as Error).message)) break;
      }
      done++;
    }
    setQuoteStatus({
      busy: false,
      text: `Updated ${targets.length - failed.length} of ${targets.length} prices.${failed.length ? ` Not found: ${failed.join('; ')} — enter those by hand.` : ''}`,
    });
  };

  const hasData = !!norm && norm.transactions.length > 0;

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Trade Republic Portfolio IRR</h1>
          <p className="muted">Annualized money-weighted return (XIRR) and cash-flow-matched benchmarks.</p>
        </div>
        <span className="badge" title="All parsing and calculations happen in this browser tab. No data is uploaded.">
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1 3 5v6c0 5.6 3.8 10.7 9 12 5.2-1.3 9-6.4 9-12V5l-9-4Zm-1 15-4-4 1.4-1.4L11 13.2l5.6-5.6L18 9l-7 7Z" /></svg>
          100% local · nothing leaves your browser
        </span>
      </header>

      {!hasData ? (
        <section className="card hero">
          <Dropzone onFiles={(f) => addFiles(f, true)} big />
          <div className="hero-actions">
            <button className="btn primary" onClick={loadDemo}>Load demo data</button>
            <span className="muted small">Synthetic transactions incl. savings plans, a dividend Storno and overlapping exports.</span>
          </div>
          {files.length > 0 && <p className="warn">The file was read, but no transactions could be parsed. Check the column mapping below.</p>}
          {files.length > 0 && settings && (
            <MappingPanel headers={parsed.headers} settings={settings} onChange={setSettings} norm={norm} sampleRow={parsed.rows[0]} open />
          )}
        </section>
      ) : (
        <>
          <section className="toolbar card">
            <div className="files">
              <strong>{files.map((f) => f.name).join(', ')}</strong>
              <span className="muted small">
                {norm!.transactions.length} transactions · {norm!.duplicatesRemoved} duplicate(s) removed · decimal “{norm!.decimalUsed === 'comma' ? ',' : '.'}” ·{' '}
                {norm!.signedUsed ? 'signed amounts' : 'unsigned amounts'}
              </span>
            </div>
            <div className="toolbar-actions">
              <Dropzone onFiles={(f) => addFiles(f)} label="Add another export" />
              <label className="check small">
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember in this browser
              </label>
              <button className="btn ghost" onClick={clearAll}>Clear data</button>
            </div>
          </section>
          {storageError && <p className="warn">{storageError}</p>}

          <MappingPanel headers={parsed.headers} settings={settings!} onChange={setSettings} norm={norm} sampleRow={parsed.rows[0]} />

          {warnings.length > 0 && (
            <ul className="warnings" role="status">
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}

          <section className="card settings">
            <h2>Valuation</h2>
            <div className="grid-settings">
              <label>
                <span>Portfolio scope</span>
                <select value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
                  <option value="account">Whole account (cash + securities)</option>
                  <option value="securities">Securities only (depot)</option>
                </select>
                <small className="muted">
                  {scope === 'account'
                    ? 'External flows: deposits, withdrawals, transfers, card payments. Value = securities + cash.'
                    : 'External flows: buys (in), sells & dividends (out). Value = securities only.'}
                </small>
              </label>
              <label>
                <span>Valuation date</span>
                <input type="date" value={valuationDate} onChange={(e) => e.target.value && setValuationDate(e.target.value)} />
              </label>
              <label>
                <span>Current total portfolio valuation (€)</span>
                <input inputMode="decimal" placeholder={`auto: ${fmtEur(valuation.autoTotal)}`} value={manualValue} onChange={(e) => setManualValue(e.target.value)} />
                <small className="muted">
                  Auto = securities {fmtEur(valuation.marketValue)}
                  {scope === 'account' && <> + reconstructed cash {fmtEur(valuation.cash)}</>}. Leave empty to use it.
                </small>
              </label>
              <label>
                <span>Day count</span>
                <select value={dayBase} onChange={(e) => setDayBase(Number(e.target.value))}>
                  <option value={365.25}>days / 365.25</option>
                  <option value={365}>days / 365 (Excel XIRR)</option>
                </select>
              </label>
            </div>
          </section>

          <Kpis
            netInvested={netInvested}
            totalIn={totalIn}
            value={currentValue}
            irr={irr}
            dividends={hold.totals.dividends}
            interest={hold.totals.interest}
            otherIncome={hold.totals.otherIncome}
            fees={hold.totals.fees}
            taxes={hold.totals.taxes}
            realized={hold.totals.realized}
            estimated={!manualNum && valuation.estimatedKeys.length > 0}
          />

          <BenchmarkPanel
            fixedRate={fixedRate}
            onFixedRate={setFixedRate}
            benchmark={benchmark}
            onBenchmark={setBenchmark}
            fromDate={flows[0]?.date ?? valuationDate}
            toDate={valuationDate}
            actual={{ value: currentValue, irr }}
            fixed={fixedSim}
            runs={benchRuns}
            builtins={builtinData}
            builtinSetting={builtinSetting}
            onBuiltin={(id, s) => setBuiltinSettings((prev) => ({ ...prev, [id]: s }))}
            netInvested={netInvested}
          />

          <PerformanceChart data={timeline} fixedRate={fixedRate} runs={benchRuns} />

          <HoldingsTable
            holdings={hold.holdings}
            prices={prices}
            onPrice={(k, v) => {
              setPrices((p) => ({ ...p, [k]: v }));
              setQuotes((q) => {
                const { [k]: _drop, ...rest } = q;
                return rest;
              });
            }}
            priceNums={priceNums}
            quotes={quotes}
            onFetchPrices={fetchPrices}
            quoteStatus={quoteStatus}
          />

          <Ledger transactions={norm!.transactions} />
        </>
      )}
      <footer className="muted small">
        IRR solved on exact calendar days with Newton–Raphson and a Brent fallback. Portfolio path between trades is estimated from the last traded price of
        each position, since the export contains no historical quotes.
      </footer>
    </div>
  );
}
