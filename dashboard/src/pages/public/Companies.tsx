import { useMemo, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLang } from '../../lib/i18n.tsx';
import { fig, money, norm, toUSD } from '../../lib/format.ts';
import { MARKETS, ROUNDS, STAGES, type PublicCompany } from '../../lib/types.ts';
import { ErrorBox, Pill, Skeletons } from '../../components/bits.tsx';
import { hqOf, useFundingRounds, usePublicCompanies } from './shared.tsx';

type MenuKey = 'sector' | 'stage' | 'country' | 'market';
const FIELD: Record<MenuKey, keyof PublicCompany> = { sector: 'secteur', stage: 'stade', country: 'hq_country', market: 'marche_cible' };

// Cursor-follow glow on the card border.
const spotMove = (ev: MouseEvent<HTMLElement>) => {
  const t = ev.currentTarget, b = t.getBoundingClientRect();
  t.style.setProperty('--mx', ev.clientX - b.left + 'px');
  t.style.setProperty('--my', ev.clientY - b.top + 'px');
  t.style.setProperty('--so', '1');
};
const spotLeave = (ev: MouseEvent<HTMLElement>) => ev.currentTarget.style.setProperty('--so', '0');

export default function Companies() {
  const { L, lang } = useLang();
  const companies = usePublicCompanies();
  const rounds = useFundingRounds();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Record<MenuKey, string>>({ sector: 'all', stage: 'all', country: 'all', market: 'all' });
  const [open, setOpen] = useState<MenuKey | null>(null);

  const cos = companies.data ?? [];
  const uniq = (a: (string | null)[]) => [...new Set(a.filter((x): x is string => !!x))].sort((x, y) => x.localeCompare(y));

  const menus: [MenuKey, string, string[]][] = [
    ['sector', L.sector, uniq(cos.map((c) => c.secteur))],
    ['stage', L.stage, STAGES.filter((x) => cos.some((c) => c.stade === x))],
    ['country', L.country, uniq(cos.map((c) => c.hq_country))],
    ['market', L.market, MARKETS.filter((x) => cos.some((c) => c.marche_cible === x))],
  ];

  // The public view has no aliases: search covers name and sector.
  const q = norm(search);
  const list = cos.filter((c) =>
    (!q || norm(c.name + ' ' + (c.secteur || '')).includes(q)) &&
    (Object.keys(FIELD) as MenuKey[]).every((k) => filter[k] === 'all' || c[FIELD[k]] === filter[k]));

  const bars = useMemo(() => {
    const agg: Record<string, { v: number; f: number; n: number }> = {};
    for (const r of rounds.data ?? []) {
      if (r.valuation_amount == null || !r.round_type) continue;
      const a = (agg[r.round_type] ??= { v: 0, f: 0, n: 0 });
      a.v += toUSD(r.valuation_amount, r.valuation_currency);
      a.f += toUSD(r.amount || 0, r.currency);
      a.n++;
    }
    const keys = ROUNDS.filter((k) => agg[k]);
    const mx = Math.max(1, ...keys.map((k) => agg[k].v));
    return keys.map((k) => {
      const a = agg[k], pct = Math.min(100, Math.round((a.f / a.v) * 100));
      return { label: k, valTxt: money(a.v, 'USD'), h: Math.max(8, Math.round((a.v / mx) * 190)), innerH: Math.max(pct, 2), pct, fundTxt: money(a.f, 'USD'), n: a.n };
    });
  }, [rounds.data]);

  return (
    <main className="page">
      <div className="co-intro">
        <div className="kicker">{L.kicker}</div>
        <h1>{L.h1}</h1>
        <p>{L.sub}</p>
        {bars.length > 0 && (
          <div className="chart">
            <div className="chart-head"><span className="title">{L.chartTitle}</span><span className="hint">{L.chartHint}</span></div>
            <div className="bars">
              {bars.map((b) => (
                <div key={b.label} className="bar-col">
                  <div className="top">{b.valTxt}</div>
                  <div className="bar" style={{ height: b.h }}>
                    <div className="inner" style={{ height: b.innerH + '%' }} />
                    <div className="pct">{b.pct}%</div>
                    <div className="fund">{b.fundTxt} {L.raised}</div>
                  </div>
                  <div className="lbl">{b.label}</div>
                  <div className="cnt">{b.n} {b.n === 1 ? L.round : L.rounds}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="stats">
          <div><div className="n accent">{cos.length}</div><div className="l">{L.stTotal}</div></div>
          <div><div className="n">{rounds.data?.length ?? 0}</div><div className="l">{L.stRounds}</div></div>
          <div><div className="n">{uniq(cos.map((c) => c.hq_country)).length}</div><div className="l">{L.stCountries}</div></div>
          <div><div className="n">{uniq(cos.map((c) => c.stade)).length}</div><div className="l">{L.stStages}</div></div>
        </div>
      </div>

      <div className="filters">
        <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.search} aria-label={L.search} />
        {open && <div className="menu-backdrop" onClick={() => setOpen(null)} />}
        <div className="menubar" role="menubar">
          {menus.map(([k, label, opts]) => {
            const cur = filter[k], isOpen = open === k;
            return (
              <div key={k} className="menu">
                <button
                  className={'menu-trigger' + (cur !== 'all' ? ' set' : '') + (isOpen ? ' open' : '')}
                  onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : k); }}
                  aria-haspopup="true" aria-expanded={isOpen}
                >
                  <span>{label}</span><span className="v">{cur === 'all' ? '' : ' · ' + cur}</span><span className="chev">{isOpen ? '▴' : '▾'}</span>
                </button>
                {isOpen && (
                  <div className="menu-pop" role="menu">
                    {['all', ...opts].map((o) => (
                      <button key={o} className="menu-item" role="menuitem" onClick={(e) => { e.stopPropagation(); setFilter((f) => ({ ...f, [k]: o })); setOpen(null); }}>
                        <span className="tick">{o === cur ? '✓' : ''}</span><span style={{ whiteSpace: 'nowrap' }}>{o === 'all' ? L.all : o}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <span className="result-count">{list.length} {L.results}</span>
      </div>

      {companies.error && <div style={{ padding: 32 }}><ErrorBox error={companies.error} /></div>}
      {companies.isLoading && <div style={{ padding: 32 }}><Skeletons n={3} /></div>}
      <div className="co-grid">
        {list.map((c) => {
          const v = fig(c, 'valuation', lang);
          return (
            <Link key={c.id} to={`/companies/${c.id}`} className="glow-card" onMouseMove={spotMove} onMouseLeave={spotLeave}>
              <div className="ring" />
              <div className="between"><span className="name">{c.name}</span><Pill value={c.stade} /></div>
              <div className="three-col">
                <div><div className="label-xs">{L.val}</div><div className="fig-v main">{v.txt}</div><div className="fig-m">{v.month}</div></div>
                <div><div className="label-xs">{L.funding}</div><div className="fig-v">{fig(c, 'funding_total', lang).txt}</div></div>
                <div><div className="label-xs">{L.arr}</div><div className="fig-v">{fig(c, 'arr', lang).txt}</div></div>
              </div>
              <div className="card-foot">
                <span>{c.secteur || '—'} · {hqOf(c)}</span>
                <span className="faint">{[c.marche_cible, c.modele_de_revenue].filter(Boolean).join(' · ')}</span>
              </div>
            </Link>
          );
        })}
      </div>
      {companies.data && list.length === 0 && <div style={{ padding: 60, textAlign: 'center' }} className="mono muted">{L.empty}</div>}
    </main>
  );
}
