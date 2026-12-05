import { FIELDS, KIND_LABEL, KINDS, type Kind } from '../lib/mapping';
import type { ImportSettings, NormalizeResult, RawRow, SignMode } from '../lib/normalize';
import type { DecimalFormat } from '../lib/numbers';

interface Props {
  headers: string[];
  settings: ImportSettings;
  onChange: (s: ImportSettings) => void;
  norm: NormalizeResult | null;
  sampleRow?: RawRow;
  open?: boolean;
}

export function MappingPanel({ headers, settings, onChange, norm, sampleRow, open }: Props) {
  const unknown = norm?.typeKeys.filter((t) => t.effective === 'OTHER').length ?? 0;
  return (
    <details className="card mapping" open={open || unknown > 0}>
      <summary>
        <h2>Column &amp; type mapping</h2>
        <span className="muted small">
          {unknown ? <span className="neg">{unknown} unrecognised type(s) — please map</span> : 'auto-detected · click to inspect or override'}
        </span>
      </summary>
      <div className="mapping-grid">
        <div>
          <h3>Columns</h3>
          <table className="table compact">
            <thead>
              <tr>
                <th>Field</th>
                <th>CSV column</th>
                <th>Sample</th>
              </tr>
            </thead>
            <tbody>
              {FIELDS.map((f) => {
                const col = settings.columns[f.key];
                return (
                  <tr key={f.key}>
                    <td>
                      {f.label}
                      {f.required && <span className="req">*</span>}
                    </td>
                    <td>
                      <select
                        value={col ?? ''}
                        onChange={(e) => onChange({ ...settings, columns: { ...settings.columns, [f.key]: e.target.value || undefined } })}
                      >
                        <option value="">— none —</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="muted mono ellipsis">{col && sampleRow ? sampleRow[col] : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="opts">
            <label>
              <span>Decimal separator</span>
              <select value={settings.decimal} onChange={(e) => onChange({ ...settings, decimal: e.target.value as DecimalFormat })}>
                <option value="auto">Auto-detect{norm ? ` (${norm.decimalUsed === 'comma' ? '1.234,56' : '1,234.56'})` : ''}</option>
                <option value="dot">1,234.56</option>
                <option value="comma">1.234,56</option>
              </select>
            </label>
            <label>
              <span>Amount signs</span>
              <select value={settings.signMode} onChange={(e) => onChange({ ...settings, signMode: e.target.value as SignMode })}>
                <option value="auto">Auto ({norm?.signedUsed ? 'signed' : 'unsigned'})</option>
                <option value="signed">Signed (−buy, +sell)</option>
                <option value="unsigned">Unsigned (infer from type)</option>
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={settings.amountIncludesFees} onChange={(e) => onChange({ ...settings, amountIncludesFees: e.target.checked })} />
              Amount already includes fees &amp; taxes
            </label>
          </div>
        </div>
        <div>
          <h3>Transaction types</h3>
          <table className="table compact">
            <thead>
              <tr>
                <th>Category / type in file</th>
                <th className="num">Rows</th>
                <th>Treated as</th>
              </tr>
            </thead>
            <tbody>
              {norm?.typeKeys.map((t) => (
                <tr key={t.key} className={t.effective === 'OTHER' ? 'row-warn' : ''}>
                  <td className="mono">{t.key}</td>
                  <td className="num">{t.count}</td>
                  <td>
                    <select
                      value={t.effective}
                      onChange={(e) => {
                        const v = e.target.value as Kind;
                        const ko = { ...settings.kindOverrides };
                        if (v === t.auto) delete ko[t.key];
                        else ko[t.key] = v;
                        onChange({ ...settings, kindOverrides: ko });
                      }}
                    >
                      {KINDS.map((k) => (
                        <option key={k} value={k}>
                          {KIND_LABEL[k]}
                          {k === t.auto ? ' (auto)' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">
            Rows whose type or description contains <em>Storno</em>, <em>Korrektur</em>, <em>correction</em>, <em>reversal</em> or <em>cancel</em> are treated as
            reversals in unsigned files; in signed files the amount sign decides. Duplicates across overlapping exports are removed by transaction ID.
          </p>
        </div>
      </div>
    </details>
  );
}
