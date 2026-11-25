import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLang } from '../../lib/i18n.tsx';
import { useAuth } from '../../lib/auth.tsx';
import { fig, norm } from '../../lib/format.ts';
import { countryCode } from '../../lib/geo.ts';
import { byValuation, GROUP_BY, groupCompanies, groupId, parseGroupId, savedGroupBy, saveGroupBy, type Group, type GroupBy } from '../../lib/group.ts';
import { compactName } from '../../lib/match.ts';
import type { Company, PublicCompany } from '../../lib/types.ts';
import { ErrorBox, Flag, Pill, Skeletons } from '../../components/bits.tsx';
import { useAdminCompanies } from '../admin/Approve.tsx';
import { useFundingRounds, usePublicCompanies } from './shared.tsx';

/** Companies shown in each block before "+14 more". */
const PREVIEW = 5;

/** The companies as blocks by sector, stage, country or region. Signed in: also "Add company" and search by alias. */
export default function Companies() {
  const { L, lang } = useLang();
  const { isAdmin } = useAuth();
  const pub = usePublicCompanies();
  const admin = useAdminCompanies(isAdmin);
  const companies = isAdmin ? admin : pub;
  const rounds = useFundingRounds();
  const [search, setSearch] = useState('');
  // The open block is kept in the address, so the browser's Back button
  // returns to the pop-up after looking at a company.
  const [params, setParams] = useSearchParams();
  const [by, setBy] = useState<GroupBy>(() => parseGroupId(params.get('open'))?.by ?? savedGroupBy());
  const choose = (v: GroupBy) => {
    setBy(v);
    saveGroupBy(v);
  };

  const all: PublicCompany[] = [...(companies.data ?? [])].sort(byValuation);
  const names = (c: PublicCompany) => [c.name, ...((c as Partial<Company>).aliases ?? [])];
  const q = norm(search), k = compactName(search);
  const found = q ? all.filter((c) => names(c).some((n) => norm(n).includes(q) || (!!k && compactName(n).includes(k)))) : all;
  const groups = groupCompanies(all, by, lang);
  const label: Record<GroupBy, string> = { sector: L.sector, stage: L.stage, country: L.country, region: L.region };
  const open = groups.find((g) => groupId(by, g.key) === params.get('open'));
  const count = (xs: (string | null)[]) => new Set(xs.filter(Boolean)).size;

  return (
    <main className="page">
      <div className="co-intro">
        <div className="kicker">{L.kicker}</div>
        <h1>{L.h1}</h1>
        <p>{L.sub}</p>
        <div className="stats">
          <div><div className="n accent">{all.length}</div><div className="l">{L.stTotal}</div></div>
          <div><div className="n">{rounds.data?.length ?? 0}</div><div className="l">{L.stRounds}</div></div>
          <div><div className="n">{count(all.map((c) => countryCode(c.hq_country)))}</div><div className="l">{L.stCountries}</div></div>
          <div><div className="n">{count(all.map((c) => c.stade))}</div><div className="l">{L.stStages}</div></div>
        </div>
      </div>
      <div className="wrap w-1280" style={{ paddingTop: 24 }}>
        <div className="group-bar">
          <input className="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.search} aria-label={L.search} />
          <span className="mono muted" style={{ fontSize: 11 }}>{L.groupBy}</span>
          <div className="segmented" role="group" aria-label={L.groupBy}>
            {GROUP_BY.map((g) => (
              <button key={g} className={by === g ? 'on' : ''} aria-pressed={by === g} onClick={() => choose(g)}>{label[g]}</button>
            ))}
          </div>
          {isAdmin && <Link to="/companies/new" className="btn btn-primary" style={{ marginLeft: 'auto' }}>+ {L.addCompany}</Link>}
        </div>
        <ErrorBox error={companies.error} />
        {companies.isLoading && <Skeletons n={4} height={40} />}

        {/* Searching: the matching companies directly. Otherwise: the blocks. */}
        {q
          ? found.length > 0 && <div className="co-list">{found.map((c) => <CompanyRow key={c.id} c={c} />)}</div>
          : (
            <div className="blocks">
              {groups.map((g) => <Block key={by + g.key} g={g} onOpen={() => setParams({ open: groupId(by, g.key) })} />)}
            </div>
          )}
        {companies.data && found.length === 0 && <div className="empty-box">{L.empty}</div>}
        {open && <GroupPopup key={by + open.key} g={open} from={groupId(by, open.key)} onClose={() => setParams({}, { replace: true })} />}
      </div>
    </main>
  );
}

function BlockTitle({ g }: { g: Group<PublicCompany> }) {
  return <>{g.flag && <span className="flag">{g.flag} </span>}{g.title}</>;
}

function Block({ g, onOpen }: { g: Group<PublicCompany>; onOpen: () => void }) {
  const { L, lang } = useLang();
  const more = g.companies.length - PREVIEW;
  return (
    <button className="block" onClick={onOpen} aria-haspopup="dialog">
      <span className="block-head"><span className="t"><BlockTitle g={g} /> <span className="n">({g.companies.length})</span></span></span>
      <span className="block-list" style={{ minHeight: PREVIEW * 30 + 12 }}>
        {g.companies.slice(0, PREVIEW).map((c) => {
          const v = fig(c, 'valuation', lang);
          return (
            <span key={c.id} className="block-row">
              <Flag code={countryCode(c.hq_country)} slot />
              <span className="name">{c.name}</span>
              {!v.nd && <span className="v">{v.txt}</span>}
            </span>
          );
        })}
      </span>
      <span className="block-more">{more > 0 ? `+${more} ${L.more}` : ''}</span>
    </button>
  );
}

function GroupPopup({ g, from, onClose }: { g: Group<PublicCompany>; from: string; onClose: () => void }) {
  const { L } = useLang();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);
  return (
    // A click on the dialog element itself is a click outside its content.
    <dialog ref={ref} className="pop" aria-label={g.title} onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="pop-head">
        <h2><BlockTitle g={g} /> <span className="n">({g.companies.length})</span></h2>
        <button className="btn btn-outline" style={{ marginLeft: 'auto', padding: '8px 12px', fontSize: 11 }} onClick={() => ref.current?.close()}>✕ {L.close}</button>
      </div>
      <div className="pop-body">
        {g.companies.map((c) => <CompanyRow key={c.id} c={c} from={from} />)}
      </div>
    </dialog>
  );
}

/** `from` is the group it was opened from, for the path on the company page. */
function CompanyRow({ c, from }: { c: PublicCompany; from?: string }) {
  const { lang } = useLang();
  const v = fig(c, 'valuation', lang);
  return (
    <Link to={`/companies/${c.id}`} state={from ? { from } : undefined} className="co-row">
      <Flag code={countryCode(c.hq_country)} slot />
      <span><span className="name">{c.name}</span><span className="sector">{c.secteur || '—'}</span></span>
      <Pill value={c.stade} />
      <span className={'v' + (v.nd ? ' nd' : '')}>{v.nd ? '—' : v.txt}</span>
    </Link>
  );
}
