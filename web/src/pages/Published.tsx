import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { channel, num, when } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { ReelFrame } from '../components/media';
import { Empty, Loaded, PageHeader, Segmented, Skeleton, useToast } from '../components/ui';

function engagementRate(m: any): string {
  if (!m || !(m.reach > 0)) return '—';
  return `${((((m.likes || 0) + (m.comments || 0) + (m.shares || 0) + (m.saved || 0)) / m.reach) * 100).toFixed(1)}%`;
}

export function Published() {
  const ch = useChannelParam();
  const toast = useToast();
  const [show, setShow] = useState<'live' | 'all'>('live');
  const q = useQuery({
    queryKey: ['published', ch, show],
    queryFn: () => api.get<any[]>(`/published${qs({ channel: ch, includeDryRun: show === 'all' ? 'true' : undefined, limit: 100 })}`),
    refetchInterval: 60_000,
  });
  return (
    <>
      <PageHeader
        title="Published Reels"
        description="Only reels the platform confirmed with a post ID appear here. Metrics come from Instagram insights and refresh every few hours."
        actions={<Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'live', label: 'Published' }, { value: 'all', label: 'Include dry-run simulations' }]} />}
      />
      <Loaded q={q} skeleton={<div className="space-y-3">{[0, 1, 2].map(i => <Skeleton key={i} className="h-36" />)}</div>}>
        {list =>
          list.length === 0 ? (
            <Empty title="Nothing published yet">Reels appear here once Instagram confirms the post. In dry run, choose “Include dry-run simulations” to see what would have gone out.</Empty>
          ) : (
            <div className="space-y-3">
              {list.map(p => {
                const ig = (p.platforms || []).find((x: any) => x.platform === 'instagram' && !x.dry_run);
                const m = p.metrics;
                return (
                  <article key={p.id} className="grid grid-cols-[88px_1fr] gap-4 rounded-lg border border-line bg-surface p-3 sm:grid-cols-[100px_1fr_auto]">
                    {p.thumbnail_url ? (
                      <img src={p.thumbnail_url} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[9/16] w-full rounded object-cover" />
                    ) : (
                      <ReelFrame job={{ ...p, status: 'published' }} />
                    )}
                    <div className="min-w-0">
                      <Link to={`/published/${p.id}`} className="line-clamp-2 font-medium hover:underline devanagari">{p.headline}</Link>
                      <p className="mt-1 text-xs text-muted">
                        <span className="mr-1.5 inline-block h-2 w-2 rounded-sm" style={{ background: channel(p.channel).color }} />
                        {channel(p.channel).handle}, {when(p.published_at)}{p.dry_run ? ' (simulated)' : ''}
                      </p>
                      <p className="mt-1 text-xs text-faint">{(p.platforms || []).map((x: any) => x.platform).join(', ')}</p>
                      <dl className="mt-3 grid max-w-xl grid-cols-3 gap-x-4 gap-y-2 text-sm sm:grid-cols-6">
                        <div><dt className="text-xs text-muted">Views</dt><dd>{num(m?.views)}</dd></div>
                        <div><dt className="text-xs text-muted">Likes</dt><dd>{num(m?.likes)}</dd></div>
                        <div><dt className="text-xs text-muted">Comments</dt><dd>{num(m?.comments)}</dd></div>
                        <div><dt className="text-xs text-muted">Shares</dt><dd>{num(m?.shares)}</dd></div>
                        <div><dt className="text-xs text-muted">Saves</dt><dd>{num(m?.saved)}</dd></div>
                        <div><dt className="text-xs text-muted">Engagement</dt><dd>{engagementRate(m)}</dd></div>
                      </dl>
                    </div>
                    <div className="col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-sm sm:col-span-1 sm:flex-col sm:items-end">
                      {ig?.url && <a href={ig.url} target="_blank" rel="noopener noreferrer" className="hover:underline">View on Instagram</a>}
                      {ig?.url && <button className="text-left text-muted hover:text-text" onClick={() => navigator.clipboard.writeText(ig.url).then(() => toast('Link copied'))}>Copy link</button>}
                      <Link to={`/published/${p.id}`} className="text-muted hover:text-text">Analytics and logs</Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        }
      </Loaded>
    </>
  );
}
