import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useLang } from '../../lib/i18n.tsx';
import { dateL } from '../../lib/format.ts';
import { ROUNDS, type DetectionWithSources } from '../../lib/types.ts';
import { fetchQueuePage, fetchWaitingCount, rejectDetection, type QueueFilters } from '../../lib/api.ts';
import { ErrorBox, Skeletons, Sources } from '../../components/bits.tsx';
import { useToast } from '../../components/Toast.tsx';
import { DetectionFigures, DetectionMeta } from '../../components/RoundBits.tsx';
import { DetectionTitle, useRefreshAfterReview } from './DetectionBits.tsx';

const PAGE = 25;

export default function Queue() {
  const { L } = useLang();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [link, setLink] = useState<QueueFilters['link']>('all');
  const [round, setRound] = useState('all');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const filters: QueueFilters = { search: debounced, link, round };
  const waiting = useQuery({ queryKey: ['waitingCount'], queryFn: fetchWaitingCount });
  const queue = useInfiniteQuery({
    queryKey: ['queue', filters],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => fetchQueuePage(filters, pageParam, pageParam + PAGE - 1),
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.rows.length, 0);
      return loaded < last.total ? loaded : undefined;
    },
  });

  const rows = queue.data?.pages.flatMap((p) => p.rows) ?? [];
  const total = queue.data?.pages[0]?.total ?? 0;

  return (
    <main className="page">
      <div className="wrap w-queue">
        <div className="row" style={{ gap: 16 }}>
          <h1 className="page-title">{L.queueTitle}</h1>
          <span className="mono accent" style={{ font: '600 14px var(--mono)' }}>{waiting.data ?? '…'} {L.waiting}</span>
        </div>
        <div className="row-c" style={{ margin: '24px 0 18px' }}>
          <input className="search" style={{ flex: 1, minWidth: 200 }} value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L.searchCompany} aria-label={L.searchCompany} />
          <div className="segmented">
            {([['all', L.filterAll], ['new', L.filterNew], ['linked', L.filterLinked]] as const).map(([k, label]) => (
              <button key={k} className={link === k ? 'on' : ''} onClick={() => setLink(k)}>{label}</button>
            ))}
          </div>
          <select className="select" style={{ width: 'auto', background: 'var(--surface)', borderColor: 'var(--border)', fontSize: 12, padding: '9px 10px' }}
            value={round} onChange={(e) => setRound(e.target.value)} aria-label={L.roundType}>
            <option value="all">{L.allRounds}</option>
            {ROUNDS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>

        <ErrorBox error={queue.error || waiting.error} />
        {queue.isLoading && <Skeletons n={3} height={180} />}
        <div className="stack" style={{ gap: 20 }}>
          {rows.map((d) => <QueueCard key={d.id} d={d} />)}
        </div>
        {queue.data && rows.length === 0 && <div className="empty-box">{L.noneWaiting}</div>}
        {rows.length > 0 && (
          <div className="pager">
            <span>{L.showing} {rows.length} {L.of} {total}</span>
            {queue.hasNextPage && (
              <button className="btn btn-outline" style={{ color: 'var(--accent)', padding: '9px 18px' }} disabled={queue.isFetchingNextPage} onClick={() => queue.fetchNextPage()}>
                {queue.isFetchingNextPage ? L.loading : L.loadMore}
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  );
}

function QueueCard({ d }: { d: DetectionWithSources }) {
  const { L, lang } = useLang();
  const navigate = useNavigate();
  const toast = useToast();
  const refresh = useRefreshAfterReview();
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');

  const reject = useMutation({
    mutationFn: () => rejectDetection(d.id, note.trim() || null),
    onSuccess: async () => {
      toast(`${L.rejectedOk} · ${d.company_name ?? ''}`);
      setRejecting(false);
      await refresh();
    },
  });

  return (
    <div className="card q-card">
      <div className="q-main">
        <div className="row-c"><DetectionTitle d={d} /></div>
        <DetectionFigures d={d} />
        {d.summary && <div className="d-summary">{d.summary}</div>}
        <DetectionMeta d={d} />
        <div className="dashed-top"><Sources list={d.detection_sources} clip /></div>
        {rejecting && (
          <div className="reject-strip">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={L.rejectNote} aria-label={L.rejectNote} autoFocus />
            <button className="btn btn-danger" style={{ fontSize: 11, padding: '9px 14px' }} disabled={reject.isPending} onClick={() => reject.mutate()}>{L.confirmReject}</button>
            <button className="btn-ghost" style={{ fontSize: 11, padding: '9px 6px' }} onClick={() => { setRejecting(false); reject.reset(); }}>{L.cancel}</button>
            <ErrorBox error={reject.error} style={{ flexBasis: '100%', fontSize: 12 }} />
          </div>
        )}
      </div>
      <div className="q-side">
        <button className="btn btn-primary" onClick={() => navigate(`/admin/approve/${d.id}`)}>{L.review} →</button>
        {!rejecting && <button className="btn btn-outline danger" style={{ width: '100%' }} onClick={() => { setNote(''); setRejecting(true); }}>{L.reject}</button>}
        <div className="when">{L.detected} {dateL(d.created_at, lang)}</div>
      </div>
    </div>
  );
}
