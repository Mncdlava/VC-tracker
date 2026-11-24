import { Link } from 'react-router-dom';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, money } from '../../lib/format.ts';
import { ErrorBox, Pill, Skeletons, Sources } from '../../components/bits.tsx';
import { roundAmount, useFundingRounds, usePublicSources } from './shared.tsx';

export default function Rounds() {
  const { L, lang } = useLang();
  const rounds = useFundingRounds();
  const sources = usePublicSources(rounds.data);

  return (
    <main className="page">
      <div className="wrap w-1100" style={{ paddingTop: 44 }}>
        <div className="kicker" style={{ marginBottom: 14 }}>{L.latestTitle}</div>
        <h1 style={{ font: '600 42px/1.08 var(--sans)', letterSpacing: '-.025em' }}>{L.latestH1}</h1>
        <p style={{ margin: '12px 0 32px', font: '400 15px var(--sans)', color: 'var(--muted)' }}>{L.latestSub2}</p>
        <ErrorBox error={rounds.error} />
        {rounds.isLoading && <Skeletons n={4} />}
        {rounds.data && rounds.data.length === 0 && <div className="empty-box">{L.noRounds}</div>}
        {rounds.data && rounds.data.length > 0 && (
          <div className="list-1px">
            {rounds.data.map((r) => (
              <div key={r.id} className="feed-row">
                <div className="feed-date">{dateL(r.announced_on, lang)}</div>
                <div className="stack" style={{ gap: 9, minWidth: 0 }}>
                  <div className="row">
                    <Link to={`/companies/${r.company_id}`} className="feed-company">{r.company}</Link>
                    <Pill value={r.round_type} />
                    <span className="mono accent" style={{ font: '600 18px var(--mono)' }}>{roundAmount(r, lang, L.nd)}</span>
                    {r.valuation_amount != null && <span className="d-val">{L.valuationAt} {money(r.valuation_amount, r.valuation_currency, lang)}</span>}
                  </div>
                  {r.summary && <div className="tl-summary" style={{ maxWidth: 'none', textWrap: 'pretty' } as React.CSSProperties}>{r.summary}</div>}
                  {r.investors.length > 0 && <div className="tl-inv">{L.investors}: {r.investors.join(', ')}</div>}
                  <Sources list={sources.data?.[r.id]} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
