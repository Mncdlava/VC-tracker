import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, fig, money, stageColor } from '../../lib/format.ts';
import { fetchCompanyRounds, fetchPublicCompany } from '../../lib/api.ts';
import { ErrorBox, Pill, Skeletons, Sources } from '../../components/bits.tsx';
import { hqOf, roundAmount, usePublicSources } from './shared.tsx';

export default function Company() {
  const { id = '' } = useParams();
  const { L, lang } = useLang();
  const company = useQuery({ queryKey: ['pub', 'company', id], queryFn: () => fetchPublicCompany(id) });
  const rounds = useQuery({ queryKey: ['pub', 'companyRounds', id], queryFn: () => fetchCompanyRounds(id) });
  const sources = usePublicSources(rounds.data);
  const co = company.data;

  return (
    <main className="page">
      <div className="company">
        <Link to="/companies" className="btn-ghost back">← {L.companies}</Link>
        <ErrorBox error={company.error || rounds.error} />
        {company.isLoading && <Skeletons n={2} height={120} />}
        {company.data === null && <div className="empty-box">{L.notFound}</div>}
        {co && (
          <>
            <div className="row" style={{ gap: 14 }}>
              <h1>{co.name}</h1>
              <Pill value={co.stade} big />
              <span className="mono muted" style={{ fontSize: 12 }}>{hqOf(co)}</span>
              {co.website && (
                <a href={co.website} target="_blank" rel="noopener noreferrer" className="mono" style={{ fontSize: 12, fontWeight: 500 }}>
                  {co.website.replace(/^https?:\/\//, '')} ↗
                </a>
              )}
            </div>
            <div className="tiles">
              {([['valuation', L.val], ['funding_total', L.funding], ['arr', L.arr], ['employees', L.employees, 'count']] as const).map(([p, label, kind]) => {
                const x = fig(co, p, lang, kind);
                return (
                  <div key={p}>
                    <span className="label">{label}</span>
                    <span className="v" style={{ color: x.nd ? '#5d7365' : '#e8f2ea' }}>{x.txt}</span>
                    {x.month && <span className="m">{x.month}</span>}
                  </div>
                );
              })}
            </div>
            {co.figures_note && <p className="fig-note">{co.figures_note}</p>}
            <div className="facts">
              <div className="stack" style={{ gap: 14 }}>
                <div><div className="label">{L.sector}</div><div className="fact-v">{co.secteur || '—'}</div></div>
                <div><div className="label">{L.revenueModel}</div><div className="fact-v">{co.modele_de_revenue || '—'}</div></div>
                <div><div className="label">{L.targetMarket}</div><div className="fact-v">{co.marche_cible || '—'}</div></div>
              </div>
              <div className="stack" style={{ gap: 10 }}>
                <div className="label">{L.investors}</div>
                <div className="chips">
                  {co.investors.length ? co.investors.map((i) => <span key={i} className="chip">{i}</span>) : <span className="muted">—</span>}
                </div>
              </div>
              {co.concurrents && (
                <div className="stack" style={{ gap: 10 }}>
                  <div className="label">{L.competitors}</div>
                  <div style={{ font: '400 14px/1.6 var(--sans)', color: 'var(--text-body)' }}>{co.concurrents}</div>
                </div>
              )}
            </div>
            <div className="stack" style={{ gap: 14 }}>
              <h2 style={{ font: '600 24px var(--sans)', letterSpacing: '-.02em' }}>{L.history}</h2>
              {rounds.data && rounds.data.length === 0 && <div className="mono muted" style={{ fontSize: 13 }}>{L.noRounds}</div>}
              <div className="timeline">
                {(rounds.data ?? []).map((r) => {
                  const sc = stageColor(r.round_type);
                  return (
                    <div key={r.id} className="tl-item">
                      <span className="tl-dot" style={{ background: sc }} />
                      <div className="row">
                        <span className="tl-date">{dateL(r.announced_on, lang)}</span>
                        <span className="tl-round" style={{ color: sc }}>{r.round_type}</span>
                        <span className="tl-amount">{roundAmount(r, lang, L.nd)}</span>
                        {r.valuation_amount != null && <span className="tl-val">{L.valuationAt} {money(r.valuation_amount, r.valuation_currency, lang)}</span>}
                      </div>
                      {r.summary && <div className="tl-summary">{r.summary}</div>}
                      {r.investors.length > 0 && <div className="tl-inv">{L.investors}: {r.investors.join(', ')}</div>}
                      <Sources list={sources.data?.[r.id]} />
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    </main>
  );
}
