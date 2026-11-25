import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { fetchPublicDetections } from '../../lib/api.ts';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, fig } from '../../lib/format.ts';
import { countryCode } from '../../lib/geo.ts';
import { ErrorBox, Flag, Pill, Skeletons } from '../../components/bits.tsx';
import { roundAmount, roundCountry, usePublicCompanies, usePublicSources } from './shared.tsx';

// three.js is large: only the home page downloads it.
const WaveAnimation = lazy(() => import('../../components/WaveAnimation.tsx'));

export default function Home() {
  const { L, lang } = useLang();
  const companies = usePublicCompanies();
  const rounds = useQuery({ queryKey: ['pub', 'latest'], queryFn: () => fetchPublicDetections({ search: '', check: 'all', round: 'all' }, 0, 5) });
  const latest = rounds.data?.rows ?? [];
  const sources = usePublicSources(latest);

  const carousel = (companies.data ?? []).filter((c) => !fig(c, 'valuation', lang).nd);

  const card = (c: (typeof carousel)[number], hidden?: boolean) => (
    <Link key={c.id + (hidden ? '-b' : '')} to={`/companies/${c.id}`} className="co-card" tabIndex={hidden ? -1 : undefined}>
      <div className="between"><span className="name"><Flag code={countryCode(c.hq_country)} /> {c.name}</span><Pill value={c.stade} /></div>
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
            {/* 8 seconds per card, however many there are */}
            <div className="carousel-track" style={{ animationDuration: `${carousel.length * 8}s` }}>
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
        {rounds.isLoading && <Skeletons n={6} height={46} />}
        {rounds.data && latest.length === 0 && <div className="empty-box">{L.noRoundsFound}</div>}
        {latest.length > 0 && (
          <div className="co-list">
            {latest.map((r) => (
              <Link key={r.id} to={`/rounds?q=${encodeURIComponent(r.company)}`} className="news-row">
                <Flag code={roundCountry(r, sources.data?.[r.id])} slot />
                <span className="who"><span className="name">{r.company}</span><span className="sector">{r.sector_detected || ''}</span></span>
                {r.round_type ? <Pill value={r.round_type} /> : <span className="pill" style={{ border: 'none' }} />}
                <span className="amount">{roundAmount(r, lang, '—')}</span>
                <span className="date">{dateL(r.announced_on ?? r.detected_at, lang)}</span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
