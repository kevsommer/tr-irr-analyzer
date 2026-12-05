export type DecimalStyle = 'dot' | 'comma';
export type DecimalFormat = 'auto' | DecimalStyle;

function clean(raw: string): string {
  return raw
    .replace(/[  \s']/g, '')
    .replace(/[−‒–]/g, '-')
    .replace(/[€$£%]|EUR|USD/gi, '');
}

/**
 * Guess whether a set of numeric strings uses "." or "," as decimal separator.
 * Unambiguous evidence (both separators present, or a separator not followed
 * by exactly 3 digits) is weighted heavily; "1.234"-style values barely count.
 */
export function detectDecimal(samples: Iterable<string>): DecimalStyle {
  let comma = 0;
  let dot = 0;
  for (const raw of samples) {
    if (!raw) continue;
    const s = clean(raw);
    if (!/\d/.test(s)) continue;
    const lc = s.lastIndexOf(',');
    const ld = s.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) {
      if (lc > ld) comma += 10;
      else dot += 10;
    } else if (lc >= 0) {
      comma += s.length - lc - 1 === 3 ? 0.1 : 10;
    } else if (ld >= 0) {
      dot += s.length - ld - 1 === 3 ? 0.1 : 10;
    }
  }
  return comma > dot ? 'comma' : 'dot';
}

/** Parse a localized number string. Returns null for empty / unparseable input. */
export function parseNumber(raw: string | null | undefined, style: DecimalStyle = 'dot'): number | null {
  if (raw == null) return null;
  let s = clean(String(raw));
  if (s === '' || s === '-') return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.endsWith('-')) {
    negative = !negative;
    s = s.slice(0, -1);
  }
  if (style === 'comma') s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}
