import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, fig, money } from '../../lib/format.ts';
import { ErrorBox, Pill } from '../../components/bits.tsx';
import { roundAmount, useFundingRounds, usePublicCompanies, usePublicSources } from './shared.tsx';

// three.js is large: only the home page downloads it.
const WaveAnimation = lazy(() => import('../../components/WaveAnimation.tsx'));

export default function Home() {
  const { L, lang } = useLang();
  const companies = usePublicCompanies();
  const rounds = useFundingRounds();
  const latest = (rounds.data ?? []).slice(0, 6);
  const sources = usePublicSources(latest);

  const carousel = (companies.data ?? []).filter((c) => !fig(c, 'valuation', lang).nd);

  const card = (c: (typeof carousel)[number], hidden?: boolean) => (
    <Link key={c.id + (hidden ? '-b' : '')} to={`/companies/${c.id}`} className="co-card" tabIndex={hidden ? -1 : undefined}>
      <div className="between"><span className="name">{c.name}</span><Pill value={c.stade} /></div>
      <div className="row" style={{ gap: 6 }}>
        <span className="label-xs">{L.val}</span>
        <span className="val">{fig(c, 'valuation', lang).txt}</span>
      </div>
      <div className="meta">{[c.secteur, c.hq_city].filter(Boolean).join(' · ')}</div>
    </Link>
  );

  return (
    <main>
      <div className="hero">
        <Suspense fallback={null}>
          <WaveAnimation waveSpeed={3} waveIntensity={40} particleColor="#56e39f" pointSize={1.8} gridDistance={2.5} />
        </Suspense>
        <h1 className="hero-title">NumDeal</h1>
        <div className="hero-fade" />
      </div>

      <div className="intro">
        <div className="kicker">{L.badge}</div>
        <p>{L.intro}</p>
      </div>

      <div style={{ padding: '44px 0 10px' }}>
        <div className="carousel-head">
          <span className="title">{L.carouselTitle}</span>
          <Link to="/companies" className="btn-ghost">{L.seeAll} →</Link>
        </div>
        {companies.error ? (
          <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 32px' }}><ErrorBox error={companies.error} /></div>
        ) : carousel.length > 0 && (
          <div className="carousel">
            <div className="carousel-fade left" />
            <div className="carousel-fade right" />
            <div className="carousel-track">
              <div className="carousel-group">{carousel.map((c) => card(c))}</div>
              <div className="carousel-group" aria-hidden="true">{carousel.map((c) => card(c, true))}</div>
            </div>
          </div>
        )}
      </div>

      <div className="teaser">
        <div className="teaser-head">
          <div>
            <h2>{L.latestTitle}</h2>
            <p>{L.latestSub}</p>
          </div>
          <Link to="/rounds" className="btn btn-primary">{L.latestCta} →</Link>
        </div>
        <ErrorBox error={rounds.error} />
        {rounds.data && latest.length === 0 && <div className="empty-box">{L.noRounds}</div>}
        <div className="teaser-grid">
          {latest.map((r) => {
            const so = sources.data?.[r.id] ?? [];
            return (
              <Link key={r.id} to="/rounds" className="news-card">
                <div className="between"><span className="company">{r.company}</span><Pill value={r.round_type} /></div>
                <div className="row">
                  <span className="amount">{roundAmount(r, lang, L.nd)}</span>
                  {r.valuation_amount != null && <span className="d-val" style={{ fontSize: 11 }}>{L.valuationAt} {money(r.valuation_amount, r.valuation_currency, lang)}</span>}
                </div>
                <div className="summary">{r.summary}</div>
                <div className="foot"><span>{dateL(r.announced_on, lang)}</span><span>{[...new Set(so.map((s) => s.outlet).filter(Boolean))].join(' · ')}</span></div>
              </Link>
            );
          })}
        </div>
      </div>
    </main>
  );
}
