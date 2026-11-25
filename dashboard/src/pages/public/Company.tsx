import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, fig, money, stageColor } from '../../lib/format.ts';
import { fetchCompany, fetchCompanyRounds, fetchPublicCompany } from '../../lib/api.ts';
import { useAuth } from '../../lib/auth.tsx';
import type { Company as FullCompany, PublicCompany } from '../../lib/types.ts';
import { CompanyPath } from '../../components/CompanyPath.tsx';
import { Editor } from '../admin/CompanyEditor.tsx';
import { countryCode } from '../../lib/geo.ts';
import { ErrorBox, Flag, Pill, Skeletons, Sources } from '../../components/bits.tsx';
import { hqOf, roundAmount, usePublicSources } from './shared.tsx';

/**
 * A company's profile. Everyone sees the public part and the funding history.
 * Signed in: also the private part and the Edit button (read-only until clicked).
 */
export default function Company() {
  const { id = '' } = useParams();
  const { L, lang } = useLang();
  const { ready, isAdmin } = useAuth();
  const company = useQuery<PublicCompany | FullCompany | null>({
    queryKey: [isAdmin ? 'admin' : 'pub', 'company', id],
    queryFn: () => (isAdmin ? fetchCompany(id) : fetchPublicCompany(id)),
    enabled: ready,
  });
  const [editing, setEditing] = useState<string | null>(null); // id of the company being edited
  const rounds = useQuery({ queryKey: ['pub', 'companyRounds', id], queryFn: () => fetchCompanyRounds(id) });
  const sources = usePublicSources(rounds.data);
  const co = company.data;

  return (
    <main className="page">
      <div className="company">
        {co && <CompanyPath company={co} />}
        <ErrorBox error={company.error || rounds.error} />
        {company.isLoading && <Skeletons n={2} height={120} />}
        {company.data === null && <div className="empty-box">{L.notFound}</div>}
        {co && isAdmin && 'note' in co && editing === co.id && <Editor company={co} onDone={() => setEditing(null)} />}
        {co && editing !== co.id && (
          <>
            <div className="row" style={{ gap: 14 }}>
              <h1><Flag code={countryCode(co.hq_country)} /> {co.name}</h1>
              <Pill value={co.stade} big />
              <span className="mono muted" style={{ fontSize: 12 }}>{hqOf(co)}</span>
              {isLink(co.website) && (
                <a href={co.website} target="_blank" rel="noopener noreferrer" className="mono" style={{ fontSize: 12, fontWeight: 500 }}>
                  {co.website.replace(/^https?:\/\//, '')} ↗
                </a>
              )}
              {isAdmin && 'note' in co && (
                <button className="btn btn-primary" style={{ marginLeft: 'auto', padding: '11px 20px' }} onClick={() => setEditing(co.id)}>✎ {L.edit}</button>
              )}
            </div>
            <div className="tiles">
              {([['valuation', L.val], ['funding_total', L.funding], ['arr', L.arr], ['employees', L.employees, 'count']] as const).map(([p, label, kind]) => {
                const x = fig(co, p, lang, kind);
                return (
                  <div key={p}>
                    <span className="label">{label}</span>
                    <span className="v" style={{ color: x.nd ? 'var(--faint)' : 'var(--text)' }}>{x.txt}</span>
                    {x.month && <span className="m">{x.month}</span>}
                  </div>
                );
              })}
            </div>
            {(co.figures_note || isLink(co.figures_source_url)) && (
              <p className="fig-note">
                {co.figures_note} {isLink(co.figures_source_url) && <a href={co.figures_source_url} target="_blank" rel="noopener noreferrer">{L.figSource} ↗</a>}
              </p>
            )}
            <div className="facts">
              <div className="stack" style={{ gap: 14 }}>
                <div><div className="label">{L.sector}</div><div className="fact-v">{co.secteur || '—'}</div></div>
                <div><div className="label">{L.revenueModel}</div><div className="fact-v">{co.modele_de_revenue || '—'}</div></div>
                <div><div className="label">{L.targetMarket}</div><div className="fact-v">{co.marche_cible || '—'}</div></div>
                {'aliases' in co && co.aliases.length > 0 && <div><div className="label">{L.aliases.replace(/ \(.*\)$/, '')}</div><div className="fact-v">{co.aliases.join(', ')}</div></div>}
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
            {'note' in co && <PrivatePart c={co} />}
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

const isLink = (u: string | null): u is string => /^https?:\/\//i.test(u ?? '');

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="label">{label}</div><div className="fact-v">{children || '—'}</div></div>;
}

/** Only for the signed-in admin; the database never sends these columns to visitors. */
function PrivatePart({ c }: { c: FullCompany }) {
  const { L, lang } = useLang();
  return (
    <section className="panel private">
      <span className="panel-title">{L.privateL} · {L.adminOnly}</span>
      <div className="label">{L.notes}</div>
      <div style={{ font: '400 14px/1.6 var(--sans)', color: 'var(--text-body)', whiteSpace: 'pre-wrap' }}>{c.note || '—'}</div>
      <div className="facts">
        <Fact label={L.etat}>{c.etat.join(', ')}</Fact>
        <Fact label={L.toDig}>{c.a_creuser ? <span style={{ color: 'var(--warn)' }}>● {L.aCreuser}</span> : '—'}</Fact>
        <Fact label={L.lastCheck}>{dateL(c.date_derniere_verif, lang)}</Fact>
      </div>
    </section>
  );
}
