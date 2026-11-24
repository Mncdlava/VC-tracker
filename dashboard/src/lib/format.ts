// Pure display helpers, ported from the prototype (numdeal-core.js).
// They only turn stored values into text; they never change data.
// The core rule: an estimate is never shown as an exact number.
import { STRINGS, type Lang } from './strings.ts';

const SYM: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', Autre: '' };

const trimNum = (x: number) => String(parseFloat(x.toFixed(x < 10 ? 2 : x < 100 ? 1 : 0)));
const unitOf = (n: number): [string, number] => (n >= 1e9 ? ['B', 1e9] : n >= 1e6 ? ['M', 1e6] : n >= 1e3 ? ['K', 1e3] : ['', 1]);

/** 67500000 -> "67.5M" */
export const compact = (n: number) => {
  const [u, d] = unitOf(Math.abs(n));
  return trimNum(n / d) + u;
};

/** 67500000, "EUR" -> "€67.5M". Empty string when there is no amount. */
export function money(n: number | null | undefined, cur: string | null | undefined, lang: Lang = 'en'): string {
  if (n == null) return '';
  if (cur === 'Autre') return `${compact(n)} (${STRINGS[lang].other})`;
  return (SYM[cur ?? ''] ?? '') + compact(n);
}

const locale = (lang: Lang) => (lang === 'fr' ? 'fr-FR' : 'en-GB');

/** "2026-01-01" -> "Jan 2026" */
export function monthL(d: string | null | undefined, lang: Lang): string {
  if (!d) return '';
  return new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleString(locale(lang), { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "2026-10-05" or a timestamp -> "5 Oct 2026" */
export function dateL(d: string | null | undefined, lang: Lang): string {
  if (!d) return '';
  return new Date(d.slice(0, 10) + 'T00:00:00Z').toLocaleString(locale(lang), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export interface FigureText {
  txt: string;
  month: string;
  /** true when nothing is known ("Not disclosed") */
  nd: boolean;
}

type FigureSource = Record<string, unknown>;

/**
 * Text for one figure group (valuation, funding_total, arr, employees),
 * following the display table in frontend-prompt.md:
 *   min = max, not estimate -> "$4.1B";  estimate -> "~$60M";
 *   min < max -> "$8–15B";  min only -> "$850M+";  max only -> "up to 20";
 *   nothing -> "Not disclosed".
 */
export function fig(obj: object, p: string, lang: Lang, kind?: 'count'): FigureText {
  const o = obj as FigureSource;
  const L = STRINGS[lang];
  const num = (v: unknown) => (v == null || v === '' ? null : Number(v));
  const min = num(o[p + '_min']);
  const max = num(o[p + '_max']);
  const est = !!o[p + '_is_estimate'];
  const cur = (o[p + '_currency'] as string | null) ?? null;
  const count = kind === 'count';
  const one = (v: number) => (count ? v.toLocaleString('en-US') : money(v, cur, lang));
  let txt: string;
  if (min == null && max == null) txt = L.nd;
  else if (min != null && max != null && min === max) txt = (est ? '~' : '') + one(min);
  else if (min != null && max != null) {
    if (count) txt = one(min) + '–' + one(max);
    else {
      const [u1] = unitOf(min);
      const [u2, d2] = unitOf(max);
      txt = u1 === u2
        ? (SYM[cur ?? ''] ?? '') + trimNum(min / d2) + '–' + trimNum(max / d2) + u2 + (cur === 'Autre' ? ` (${L.other})` : '')
        : one(min) + '–' + one(max);
    }
  } else if (min != null) txt = one(min) + '+';
  else txt = (count ? L.fewerThan : L.upTo) + ' ' + one(max as number);
  return { txt, month: count ? '' : monthL(o[p + '_as_of'] as string | null, lang), nd: min == null && max == null };
}

/** Round type -> the new company's stage prefill (UI only). IPO means the company is now Public. */
export function roundToStage(r: string | null | undefined): string | null {
  if (r === 'IPO') return 'Public';
  const stages = ['Pre-seed', 'Seed', 'Series A', 'Series B', 'Series C', 'Series D', 'Series E', 'Series F', 'Series G'];
  return r && stages.includes(r) ? r : null;
}

/** Stage / round colour used by pills, timeline dots and the admin table. */
export function stageColor(st: string | null | undefined): string {
  const t = st || '';
  if (/Pre-seed|^Seed/.test(t)) return '#f08a4b';
  if (/Series A/.test(t)) return '#e8c559';
  if (/Series [BC]/.test(t)) return '#5ad48f';
  if (/Series [D-G]/.test(t)) return '#59c8e8';
  if (/Pre-IPO/.test(t)) return '#b58cf5';
  if (/Public|Acquired|IPO/.test(t)) return '#9aa4b5';
  return '#a9c2b1';
}

/** Fixed exchange rates, only for the public valuation chart. */
export const toUSD = (n: number, cur: string | null) => n * (cur === 'EUR' ? 1.08 : cur === 'GBP' ? 1.27 : 1);

/** Lowercase + collapse spaces, same rule as the database's normalize_name(). */
export const norm = (s: string | null | undefined) => (s || '').toLowerCase().replace(/\s+/g, ' ').trim();

const MONTHS: Record<string, number> = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/**
 * The database's approval_suggestions() writes figures in its own raw format
 * (format_figure in schema.sql): "892400000 EUR (Oct 2026)", "~60000000 USD",
 * "8000000000–15000000000 USD", "850000000+ USD", "up to 20".
 * This rewrites that text for display only ("€892.4M · Oct 2026"). The
 * values sent back to the database are never taken from this text.
 * Anything that does not match is returned unchanged.
 */
export function prettyDbFigure(text: string | null | undefined, lang: Lang): string {
  if (!text) return '';
  const m = /^(up to )?(~)?(\d+(?:\.\d+)?)(?:–(\d+(?:\.\d+)?))?(\+)?(?: (EUR|USD|GBP|Autre))?(?: \(([A-Z][a-z]{2}) (\d{4})\))?$/.exec(text.trim());
  if (!m) return text;
  const [, upTo, tilde, a, b, plus, cur, mon, year] = m;
  const o: FigureSource = {
    x_min: upTo ? null : Number(a),
    x_max: upTo ? Number(a) : plus ? null : b != null ? Number(b) : Number(a),
    x_is_estimate: !!tilde,
    x_currency: cur ?? null,
    x_as_of: mon && year && MONTHS[mon] != null ? `${year}-${String(MONTHS[mon] + 1).padStart(2, '0')}-01` : null,
  };
  const f = fig(o, 'x', lang);
  return f.month ? `${f.txt} · ${f.month}` : f.txt;
}

/** Text from a comma-separated input -> trimmed list without empties. */
export const splitList = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);

/** Blank form value -> null, otherwise trimmed text. */
export const blankToNull = (v: string | null | undefined) => {
  const t = (v ?? '').trim();
  return t === '' ? null : t;
};

/** Form value -> number or null; NaN when it is not a number (caller reports it). */
export const toNumberOrNull = (v: string | number | null | undefined): number | null => {
  if (v == null) return null;
  const t = String(v).trim();
  if (t === '') return null;
  return Number(t);
};
