import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { when } from '../lib/format';
import { Button, cx, Empty, ErrorState, PageHeader, Panel, Segmented, Skeleton, Status } from '../components/ui';

const CATEGORIES = [
  { value: 'all', label: 'All' },
  { value: 'discovery', label: 'Discovery' },
  { value: 'analysis', label: 'Analysis' },
  { value: 'production', label: 'Production' },
  { value: 'publishing', label: 'Publishing' },
  { value: 'audit', label: 'Approvals & changes' },
  { value: 'system', label: 'System' },
  { value: 'errors', label: 'Errors' },
];

const LEVEL_TONE = { info: 'neutral', success: 'good', warning: 'warn', error: 'bad' } as const;

function refLink(e: any) {
  if (e.ref_type === 'job') return `/studio/jobs/${e.ref_id}`;
  if (e.ref_type === 'trend') return `/trends/${encodeURIComponent(e.ref_id)}`;
  return null;
}

export function ActivityList({ category, limit = 50, compact }: { category: string; limit?: number; compact?: boolean }) {
  const q = useInfiniteQuery({
    queryKey: ['activity', category, limit],
    queryFn: ({ pageParam }) => api.get<any[]>(`/activity${qs({ category, limit, before: pageParam })}`),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: last => (last.length === limit ? Number(last[last.length - 1].id) : undefined),
    refetchInterval: 10_000,
  });
  if (q.isPending) return <div className="space-y-2">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-10" />)}</div>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const events = q.data.pages.flat();
  if (!events.length) return <Empty title="No activity yet">Events appear here as the autopilot discovers, analyses, produces and publishes.</Empty>;
  return (
    <>
      <ol className="divide-y divide-line/60">
        {events.map(e => {
          const href = refLink(e);
          const body = <span className={cx('devanagari', compact ? 'line-clamp-2' : 'whitespace-pre-line')}>{e.message}</span>;
          return (
            <li key={e.id} className={cx('grid gap-x-3 py-2.5 text-sm', compact ? 'grid-cols-[72px_1fr]' : 'grid-cols-[110px_120px_1fr]')}>
              <time className="text-xs text-faint" dateTime={e.created_at}>{when(e.created_at)}</time>
              {!compact && <Status tone={LEVEL_TONE[e.level as keyof typeof LEVEL_TONE] || 'neutral'}>{e.category}</Status>}
              <div className="min-w-0">
                {href ? <Link to={href} className="hover:underline">{body}</Link> : body}
                {e.actor && !compact && <span className="ml-2 text-xs text-faint">by {e.actor}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      {!compact && q.hasNextPage && (
        <Button className="mt-4" busy={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Load older</Button>
      )}
    </>
  );
}

export function Activity() {
  const [cat, setCat] = useState('all');
  return (
    <>
      <PageHeader title="Activity" description="Everything Reelsmith and its operators did, newest first. Updates every 10 seconds." />
      <div className="mb-4 overflow-x-auto"><Segmented label="Category" value={cat} onChange={setCat} options={CATEGORIES} /></div>
      <Panel><ActivityList category={cat} /></Panel>
    </>
  );
}
