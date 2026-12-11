import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { ago, channel, CHANNEL_IDS, usd, when } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { AutopilotControls } from '../components/controls';
import { PipelineLane, ReelFrame } from '../components/media';
import { Empty, Loaded, PageHeader, Panel, Skeleton, Stat, Status } from '../components/ui';
import { ActivityList } from './Activity';

const ROWS: { key: string; label: string }[] = [
  { key: 'trends_discovered', label: 'Trends discovered' },
  { key: 'trends_analyzed', label: 'Trends analysed' },
  { key: 'content_ideas', label: 'Content ideas' },
  { key: 'videos_generated', label: 'Videos generated' },
  { key: 'drafts_awaiting', label: 'Drafts awaiting review' },
  { key: 'scheduled', label: 'Approved or scheduled' },
  { key: 'published', label: 'Published reels' },
  { key: 'failed_jobs', label: 'Failed jobs' },
];

export function Overview() {
  const ch = useChannelParam();
  const ov = useQuery({ queryKey: ['overview'], queryFn: () => api.get('/dashboard/overview'), refetchInterval: 15_000 });
  const jobs = useQuery({ queryKey: ['studio-jobs', ch], queryFn: () => api.get<any[]>(`/studio/jobs${qs({ channel: ch, status: 'queued,producing,awaiting_approval,ready,publishing' })}`), refetchInterval: 10_000 });
  const review = (jobs.data || []).filter(j => j.status === 'awaiting_approval');
  const visibleChannels = ch ? [ch] : CHANNEL_IDS;

  return (
    <>
      <PageHeader title="Overview" description="What Reelsmith is doing right now, and what needs you." />

      <Loaded q={ov} skeleton={<Skeleton className="h-28 w-full" />}>
        {d => {
          const s = d.status;
          return (
            <Panel className="mb-6">
              <div className="flex flex-wrap items-start justify-between gap-6">
                <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
                  <Stat
                    label="Autopilot"
                    value={<Status tone={!s.enabled ? 'neutral' : s.paused ? 'warn' : 'good'}>{!s.enabled ? 'Off' : s.paused ? 'Paused' : 'Running'}</Status>}
                    hint={s.dryRun ? 'Dry run: nothing is posted' : 'Publishing live'}
                  />
                  <Stat label="Last discovery" value={<span className="text-base">{ago(s.lastDiscoveryAt)}</span>} hint={`Next ${when(s.nextDiscoveryAt)}`} />
                  <Stat label="Last trend analysis" value={<span className="text-base">{ago(s.lastAnalysisAt)}</span>} hint={`Next ${when(s.nextAnalysisAt)}`} />
                  <Stat
                    label="Spend today"
                    value={<span className="text-base">{usd(Object.values(d.spendTodayUsd as Record<string, number>).reduce((a, b) => a + b, 0))}</span>}
                    hint={`Budget ${usd(Object.values(d.budgetUsd as Record<string, number>).reduce((a, b) => a + b, 0))} · month ${usd(d.spendMonthUsd)}`}
                  />
                </div>
                <div className="w-full max-w-md">
                  <AutopilotControls />
                </div>
              </div>
            </Panel>
          );
        }}
      </Loaded>

      <section className="mb-6">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Waiting for your review</h2>
          <Link to="/drafts" className="text-sm text-muted hover:text-text">All drafts</Link>
        </div>
        {jobs.isPending ? (
          <div className="flex gap-3">{[0, 1, 2, 3].map(i => <Skeleton key={i} className="aspect-[9/16] w-36" />)}</div>
        ) : review.length === 0 ? (
          <Empty title="Nothing to review">
            New reels land here when a channel requires approval. Approval is set on the Autopilot page.
          </Empty>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {review.map(j => (
              <Link key={j.id} to={`/drafts/${j.id}`} className="w-36 shrink-0 sm:w-40">
                <ReelFrame job={j} />
                <p className="mt-2 line-clamp-2 text-sm leading-snug devanagari">{j.headline || j.concept}</p>
                <p className="mt-0.5 text-xs text-muted">{channel(j.channel).short}</p>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="mb-6">
        <div className="mb-3 flex items-baseline justify-between">
          <h2 className="text-lg font-semibold">Production line</h2>
          <Link to="/studio" className="text-sm text-muted hover:text-text">Content Studio</Link>
        </div>
        <Loaded q={jobs} skeleton={<Skeleton className="h-36 w-full" />}>
          {list => <PipelineLane jobs={list} />}
        </Loaded>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
        <Panel title="By channel" pad={false}>
          <Loaded q={ov}>
            {d => (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="px-4 py-2 font-medium">Metric</th>
                    {visibleChannels.map(c => (
                      <th key={c} className="px-4 py-2 text-right font-medium">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: channel(c).color }} />{channel(c).handle}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map(r => (
                    <tr key={r.key} className="border-b border-line/60 last:border-0">
                      <td className="px-4 py-2 text-muted">{r.label}</td>
                      {visibleChannels.map(c => {
                        const row = d.channels.find((x: any) => x.channel === c) || {};
                        const v = row[r.key] ?? 0;
                        return <td key={c} className={`px-4 py-2 text-right font-medium ${r.key === 'failed_jobs' && v > 0 ? 'text-bad' : ''}`}>{v}</td>;
                      })}
                    </tr>
                  ))}
                  <tr>
                    <td className="px-4 py-2 text-muted">Spend today / budget</td>
                    {visibleChannels.map(c => <td key={c} className="px-4 py-2 text-right">{usd(d.spendTodayUsd[c])} / {usd(d.budgetUsd[c])}</td>)}
                  </tr>
                </tbody>
              </table>
            )}
          </Loaded>
        </Panel>
        <Panel title="Latest activity" actions={<Link to="/activity" className="text-xs text-muted hover:text-text">Everything</Link>}>
          <ActivityList category="all" limit={10} compact />
        </Panel>
      </div>
    </>
  );
}
