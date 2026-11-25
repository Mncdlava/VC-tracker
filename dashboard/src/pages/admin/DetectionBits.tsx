import { useQueryClient } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import type { DetectionWithSources } from '../../lib/types.ts';
import { Flag } from '../../components/bits.tsx';
import { countryCode, countryFromText } from '../../lib/geo.ts';

/**
 * Where the detection's company is from: your own data when it is linked,
 * otherwise what the scraper noted, otherwise what the article text states.
 */
export function detectionCountry(d: DetectionWithSources): { code: string | null; fromArticle: boolean } {
  const own = countryCode(d.companies?.hq_country);
  if (own) return { code: own, fromArticle: false };
  const noted = countryCode(d.country_detected);
  return { code: noted ?? countryFromText(d.company_name, d.summary, (d.detection_sources ?? []).map((s) => s.title)), fromArticle: true };
}

export function DetectionFlag({ d }: { d: DetectionWithSources }) {
  const { L } = useLang();
  const { code, fromArticle } = detectionCountry(d);
  return <Flag code={code} hint={fromArticle ? L.toArticle : undefined} />;
}

/** Flag + name + "NEW COMPANY" badge, or "→ Linked to {company}". */
export function DetectionTitle({ d }: { d: DetectionWithSources }) {
  const { L } = useLang();
  return (
    <>
      <DetectionFlag d={d} />
      <span className="d-name">{d.company_name || '—'}</span>
      {d.company_id
        ? <span className="linked">→ {L.linkedTo} {d.companies?.name ?? ''}</span>
        : <span className="badge-new">{L.newCompany}</span>}
    </>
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
