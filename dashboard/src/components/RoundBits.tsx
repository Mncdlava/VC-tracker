// How one funding round is shown, shared by the public list and the review queue.
import { useLang } from '../lib/i18n.tsx';
import { dateL, money } from '../lib/format.ts';
import type { Detection } from '../lib/types.ts';
import { Pill } from './bits.tsx';

type Figures = Pick<Detection, 'round_type' | 'amount' | 'currency' | 'valuation_amount' | 'valuation_currency' | 'announced_on'>;

/** Round pill · amount · valuation · announcement date. */
export function DetectionFigures({ d, big }: { d: Figures; big?: boolean }) {
  const { L, lang } = useLang();
  return (
    <div className="row">
      <Pill value={d.round_type} />
      <span className="d-amount" style={big ? { fontSize: 20 } : undefined}>{money(d.amount, d.currency, lang) || L.nd}</span>
      {d.valuation_amount != null && <span className="d-val">{L.valuationAt} {money(d.valuation_amount, d.valuation_currency, lang)}</span>}
      <span className="d-date">{dateL(d.announced_on, lang)}</span>
    </div>
  );
}

export function DetectionMeta({ d }: { d: Pick<Detection, 'investors' | 'sector_detected'> }) {
  const { L } = useLang();
  return (
    <div className="d-meta">
      <span>{L.investors}: <b>{d.investors.join(', ') || '—'}</b></span>
      <span>{L.sector}: <b>{d.sector_detected || '—'}</b></span>
    </div>
  );
}
