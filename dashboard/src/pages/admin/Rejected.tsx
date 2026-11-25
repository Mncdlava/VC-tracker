import { useInfiniteQuery } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { dateL, money } from '../../lib/format.ts';
import { fetchRejectedPage } from '../../lib/api.ts';
import { DetectionFlag } from './DetectionBits.tsx';
import { ErrorBox, Pill, Skeletons, Sources } from '../../components/bits.tsx';

const PAGE = 50;

export default function Rejected() {
  const { L, lang } = useLang();
  const list = useInfiniteQuery({
    queryKey: ['rejected'],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchRejectedPage(pageParam, pageParam + PAGE - 1),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = list.data?.pages[0]?.total ?? 0;

  return (
    <main className="page">
      <div className="wrap w-1180">
        <h1 className="page-title">{L.rejectedTitle}</h1>
        <p className="page-sub" style={{ margin: '10px 0 26px' }}>{L.rejectedSub}</p>
        <ErrorBox error={list.error} />
        {list.isLoading && <Skeletons n={3} />}
        {list.data && rows.length === 0 && <div className="empty-box">{L.noneRejected}</div>}
        {rows.length > 0 && (
          <div className="list-1px">
            {rows.map((d) => (
              <div key={d.id} style={{ background: 'var(--bg)', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="row">
                  <DetectionFlag d={d} />
                  <span style={{ font: '600 17px var(--sans)' }}>{d.company_name || '—'}</span>
                  <Pill value={d.round_type} />
                  <span className="mono" style={{ font: '600 14px var(--mono)', color: 'var(--text-2)' }}>{money(d.amount, d.currency, lang) || L.nd}</span>
                  <span className="d-date" style={{ marginLeft: 'auto' }}>{L.reviewed} {dateL(d.reviewed_at, lang)}</span>
                </div>
                {d.summary && <div style={{ font: '400 13px/1.5 var(--sans)', color: 'var(--muted)' }}>{d.summary}</div>}
                {d.review_note && <div className="mono" style={{ fontSize: 12, color: 'var(--err)' }}>✕ {d.review_note}</div>}
                <Sources list={d.detection_sources} small />
              </div>
            ))}
          </div>
        )}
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
