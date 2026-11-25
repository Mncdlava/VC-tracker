import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { fetchPublicDetections, type RoundFilters } from '../../lib/api.ts';
import { ROUNDS, type PublicDetection, type Source } from '../../lib/types.ts';
import { ErrorBox, Flag, Skeletons, Sources } from '../../components/bits.tsx';
import { DetectionFigures, DetectionMeta } from '../../components/RoundBits.tsx';
import { roundCountry, usePublicSources } from './shared.tsx';

const PAGE = 25;

/** Every detected round, shown like the review queue but read-only. */
export default function Rounds() {
  const { L } = useLang();
  const [params] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [debounced, setDebounced] = useState(search);
  const [check, setCheck] = useState<RoundFilters['check']>('all');
  const [round, setRound] = useState('all');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const filters: RoundFilters = { search: debounced, check, round };
  const list = useInfiniteQuery({
    queryKey: ['pub', 'detections', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchPublicDetections(filters, pageParam, pageParam + PAGE - 1),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;
  const sources = usePublicSources(rows);

  return (
    <main className="page">
      <div className="wrap w-queue">
        <h1 className="page-title">{L.latestH1}</h1>
        <p className="page-sub" style={{ marginTop: 10 }}>{L.latestSub2}</p>
        <div className="row-c" style={{ margin: '24px 0 18px' }}>
          <input className="search" style={{ flex: 1, minWidth: 200 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.searchCompany} aria-label={L.searchCompany} />
          <div className="segmented">
            {([['all', L.filterAll], ['verified', L.verified], ['unverified', L.unverified]] as const).map(([k, label]) => (
              <button key={k} className={check === k ? 'on' : ''} aria-pressed={check === k} onClick={() => setCheck(k)}>{label}</button>
            ))}
          </div>
          <select className="select" style={{ width: 'auto', background: 'var(--surface)', borderColor: 'var(--border)', fontSize: 12, padding: '9px 10px' }}
            value={round} onChange={(e) => setRound(e.target.value)} aria-label={L.roundType}>
            <option value="all">{L.allRounds}</option>
            {ROUNDS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>

        <ErrorBox error={list.error} />
        {list.isLoading && <Skeletons n={3} height={180} />}
        <div className="stack" style={{ gap: 20 }}>
          {rows.map((d) => <RoundCard key={d.id} d={d} sources={sources.data?.[d.id]} />)}
        </div>
        {list.data && rows.length === 0 && <div className="empty-box">{L.noRoundsFound}</div>}
        {rows.length > 0 && (
          <div className="pager">
            <span>{L.showing} {rows.length} {L.of} {total}</span>
            {list.hasNextPage && (
              <button className="btn btn-outline" style={{ color: 'var(--accent)', padding: '9px 18px' }} disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {list.isFetchingNextPage ? L.loading : L.loadMore}
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

function RoundCard({ d, sources }: { d: PublicDetection; sources: Source[] | undefined }) {
  const { L } = useLang();
  return (
    <div className="card q-main">
      <div className="row-c">
        <Flag code={roundCountry(d, sources)} />
        {d.company_id
          ? <Link to={`/companies/${d.company_id}`} className="feed-company">{d.company}</Link>
          : <span className="d-name">{d.company}</span>}
        <span className={d.verified ? 'badge-ok' : 'badge-todo'}>{d.verified ? L.verified : L.unverified}</span>
      </div>
      <DetectionFigures d={d} />
      {d.summary && <div className="d-summary">{d.summary}</div>}
      <DetectionMeta d={d} />
      {sources && sources.length > 0 && <div className="dashed-top"><Sources list={sources} clip /></div>}
    </div>
  );
}
