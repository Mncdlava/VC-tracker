// Small shared pieces used across pages.
import type { ReactNode } from 'react';
import { stageColor } from '../lib/format.ts';
import { countryName, flagOf } from '../lib/geo.ts';
import type { Source } from '../lib/types.ts';
import { useLang } from '../lib/i18n.tsx';

export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" style={{ display: 'block' }} aria-hidden="true">
      <rect x="4" y="4" width="92" height="92" fill="#ffffff" stroke="#2f6b31" strokeWidth="7" />
      <polygon points="34,8 68,8 68,44" fill="#2f6b31" />
      <polygon points="32,56 32,92 66,92" fill="#2f6b31" />
    </svg>
  );
}

/** Stage / round pill: 1px border in the stage colour at 55 alpha, text in the colour. */
export function Pill({ value, big }: { value: string | null | undefined; big?: boolean }) {
  const c = stageColor(value);
  return (
    <span className="pill" style={{ color: c, borderColor: c + '55', ...(big ? { fontSize: 11, padding: '3px 9px' } : {}) }}>
      {value || '—'}
    </span>
  );
}

/** Country flag. `slot` keeps its width when the country is unknown, so names stay aligned. */
export function Flag({ code, slot, hint }: { code: string | null; slot?: boolean; hint?: string }) {
  const { L, lang } = useLang();
  if (!code) return slot ? <span className="flag slot none" title={L.countryUnknown}>?</span> : null;
  const label = countryName(code, lang) + (hint ? ` (${hint})` : '');
  return <span className={'flag' + (slot ? ' slot' : '')} role="img" aria-label={label} title={label}>{flagOf(code)}</span>;
}

/** The articles behind a round, one per line: "Outlet — Title ↗", opening in a new tab. */
export function Sources({ list, small, clip }: { list: Source[] | undefined; small?: boolean; clip?: boolean }) {
  if (!list || list.length === 0) return null;
  return (
    <div className={'sources' + (small ? ' small' : '') + (clip ? ' clip' : '')}>
      {list.map((a) => (
        <a key={a.id} href={a.url} target="_blank" rel="noopener noreferrer">
          <span className="outlet">{a.outlet || hostOf(a.url)} —</span> {a.title || a.url} ↗
        </a>
      ))}
    </div>
  );
}

const hostOf = (url: string) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};

/** Database (or validation) error, shown verbatim. */
export function ErrorBox({ error, style }: { error: unknown; style?: React.CSSProperties }) {
  if (!error) return null;
  const msg = error instanceof Error ? error.message : String(error);
  return <div className="error-box" role="alert" style={style}>{msg}</div>;
}

export function Skeletons({ n = 3, height = 96 }: { n?: number; height?: number }) {
  const { L } = useLang();
  return (
    <div className="stack" style={{ gap: 12 }} aria-busy="true" aria-label={L.loading}>
      {Array.from({ length: n }, (_, i) => <div key={i} className="skeleton" style={{ minHeight: height }} />)}
    </div>
  );
}

export function Field({ label, full, children, style }: { label: string; full?: boolean; children: ReactNode; style?: React.CSSProperties }) {
  return <label className={'field' + (full ? ' full' : '')} style={style}>{label}{children}</label>;
}

export function Check({ on, size, warn }: { on: boolean; size?: 'sm'; warn?: boolean }) {
  return <span className={'checkbox' + (size ? ' ' + size : '') + (warn ? ' warn' : '')} aria-hidden="true">{on ? '✓' : ''}</span>;
}
