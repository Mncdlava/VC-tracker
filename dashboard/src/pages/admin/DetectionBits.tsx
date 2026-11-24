import { useQueryClient } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, money } from '../../lib/format.ts';
import type { DetectionWithSources } from '../../lib/types.ts';
import { Pill } from '../../components/bits.tsx';

/** Name + "NEW COMPANY" badge, or "→ Linked to {company}". */
export function DetectionTitle({ d }: { d: DetectionWithSources }) {
  const { L } = useLang();
  return (
    <>
      <span className="d-name">{d.company_name || '—'}</span>
      {d.company_id
        ? <span className="linked">→ {L.linkedTo} {d.companies?.name ?? ''}</span>
        : <span className="badge-new">{L.newCompany}</span>}
    </>
  );
}

/** Round pill · amount · valuation · announcement date. */
export function DetectionFigures({ d, big }: { d: DetectionWithSources; big?: boolean }) {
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

export function DetectionMeta({ d }: { d: DetectionWithSources }) {
  const { L } = useLang();
  return (
    <div className="d-meta">
      <span>{L.investors}: <b>{d.investors.join(', ') || '—'}</b></span>
      <span>{L.sector}: <b>{d.sector_detected || '—'}</b></span>
    </div>
  );
}

/** After approve / reject / edit: refresh everything that may have changed. */
export function useRefreshAfterReview() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['queue'] }),
    qc.invalidateQueries({ queryKey: ['waitingCount'] }),
    qc.invalidateQueries({ queryKey: ['rejected'] }),
    qc.invalidateQueries({ queryKey: ['detection'] }),
    qc.invalidateQueries({ queryKey: ['admin'] }),
    qc.invalidateQueries({ queryKey: ['pub'] }),
  ]);
}
