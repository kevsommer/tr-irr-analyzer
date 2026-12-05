import { useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtEur, fmtEur0 } from '../lib/format';
import type { BenchRun } from '../App';

interface Props {
  data: Record<string, number | string | null | undefined>[];
  fixedRate: number;
  runs: BenchRun[];
}

export function PerformanceChart({ data, fixedRate, runs }: Props) {
  const [showTable, setShowTable] = useState(false);
  if (!data.length) return null;
  const series: { key: string; name: string; color: string; dash?: string; type?: 'stepAfter' }[] = [
    { key: 'invested', name: 'Net invested capital', color: 'var(--series-neutral)', dash: '5 4', type: 'stepAfter' as const },
    { key: 'portfolio', name: 'Your portfolio (est.)', color: 'var(--series-1)' },
    ...runs.map((r) => ({ key: `b_${r.id}`, name: r.name, color: r.color })),
    { key: 'fixed', name: `Fixed ${fixedRate.toFixed(2)} % p.a.`, color: 'var(--series-4)' },
  ];
  const years = (Number(data[data.length - 1].day) - Number(data[0].day)) / 365;
  const tick = (d: string) => (years > 2 ? d.slice(0, 7) : d.slice(5));
  return (
    <section className="card chart-card">
      <div className="card-head">
        <h2>Value over time</h2>
        <button className="btn ghost small" onClick={() => setShowTable((s) => !s)}>
          {showTable ? 'Show chart' : 'Show as table'}
        </button>
      </div>
      <p className="muted small">
        Portfolio line marks each position at its latest trade price (the export has no daily quotes) and ends at your actual valuation. Benchmark and fixed-yield lines
        are exact counterfactuals of your cash flows.
      </p>
      {showTable ? (
        <div className="table-wrap tall">
          <table className="table compact">
            <thead>
              <tr>
                <th>Date</th>
                {series.map((s) => (
                  <th key={s.key} className="num">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={String(d.date)}>
                  <td className="mono">{d.date}</td>
                  {series.map((s) => (
                    <td key={s.key} className="num">
                      {fmtEur(d[s.key] as number | null)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 8 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="date" tickFormatter={tick} minTickGap={48} stroke="var(--axis)" tick={{ fill: 'var(--text-secondary)', fontSize: 12 }} tickLine={false} />
              <YAxis
                tickFormatter={(v) => fmtEur0(v)}
                width={88}
                stroke="var(--axis)"
                tick={{ fill: 'var(--text-secondary)', fontSize: 12 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, color: 'var(--text)' }}
                labelStyle={{ color: 'var(--text)', fontWeight: 600 }}
                itemStyle={{ color: 'var(--text)' }}
                formatter={(v: number) => fmtEur(v)}
                cursor={{ stroke: 'var(--axis)' }}
              />
              <Legend wrapperStyle={{ fontSize: 13, color: 'var(--text-secondary)' }} />
              {series.map((s) => (
                <Line
                  key={s.key}
                  type={s.type ?? 'monotone'}
                  dataKey={s.key}
                  name={s.name}
                  stroke={s.color}
                  strokeWidth={2}
                  strokeDasharray={s.dash}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)' }}
                  isAnimationActive={false}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
