import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { channel, duration, jobState, when } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { ReelFrame, ReelPlayer } from '../components/media';
import { DraftActions } from '../components/draft-actions';
import { Dialog, Empty, Loaded, PageHeader, Segmented, Skeleton, Status } from '../components/ui';

const FILTERS = [
  { value: 'review', label: 'Ready for review', statuses: 'awaiting_approval' },
  { value: 'making', label: 'Being made', statuses: 'queued,producing' },
  { value: 'approved', label: 'Approved & scheduled', statuses: 'ready' },
  { value: 'closed', label: 'Rejected & failed', statuses: 'rejected,failed' },
  { value: 'all', label: 'All drafts', statuses: '' },
] as const;

/** Draft Reels: the heart of the Command Center. Real rendered MP4s, watched and decided on here. */
export function Drafts() {
  const ch = useChannelParam();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('review');
  const [preview, setPreview] = useState<any>(null);
  const statuses = FILTERS.find(f => f.value === filter)!.statuses;
  const q = useQuery({
    queryKey: ['drafts', ch, filter],
    queryFn: () => api.get<any[]>(`/drafts${qs({ channel: ch, status: statuses || undefined })}`),
    refetchInterval: 10_000,
  });

  return (
    <>
      <PageHeader title="Draft Reels" description="Watch each generated reel, then approve, schedule, publish or send it back. Nothing here is public until it’s published." />
      <div className="mb-5 overflow-x-auto"><Segmented label="Draft status" value={filter} onChange={setFilter} options={FILTERS.map(f => ({ value: f.value, label: f.label }))} /></div>
      <Loaded q={q} skeleton={<div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="aspect-[9/16]" />)}</div>}>
        {list =>
          list.length === 0 ? (
            <Empty title={filter === 'review' ? 'No drafts waiting for review' : 'No drafts here'}>
              {filter === 'review' ? 'Finished reels appear here when a channel requires approval; otherwise they go straight to the publishing queue.' : 'Try another status.'}
            </Empty>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
              {list.map(j => {
                const st = jobState(j);
                return (
                  <article key={j.id} className="min-w-0">
                    <button className="group relative block w-full text-left" onClick={() => j.has_video && setPreview(j)} disabled={!j.has_video} aria-label={`Play ${j.headline || j.concept}`}>
                      <ReelFrame job={j} />
                      {j.has_video && (
                        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                          <span className="rounded-full bg-black/70 px-4 py-2 text-sm">Play</span>
                        </span>
                      )}
                    </button>
                    <div className="mt-2 space-y-1">
                      <Link to={`/drafts/${j.id}`} className="line-clamp-2 text-sm font-medium leading-snug hover:underline devanagari">{j.headline || j.concept}</Link>
                      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted">
                        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: channel(j.channel).color }} />{channel(j.channel).handle}</span>
                      </div>
                      <Status tone={st.tone}>{st.label}{j.scheduled_at ? `, ${when(j.scheduled_at)}` : ''}</Status>
                      <div className="text-xs text-faint">
                        {duration(j.duration_sec)}
                        {j.quality?.resolution?.width ? `, ${j.quality.resolution.width}×${j.quality.resolution.height}` : ''}
                        {j.quality ? `, quality ${j.quality.isValid ? 'passed' : 'failed'}` : ''}
                        {`, made ${when(j.created_at)}`}
                      </div>
                      {j.hashtags && <p className="line-clamp-1 text-xs text-faint">{j.hashtags}</p>}
                    </div>
                  </article>
                );
              })}
            </div>
          )
        }
      </Loaded>

      <Dialog open={!!preview} onClose={() => setPreview(null)} title={preview?.headline || 'Preview'} wide>
        {preview && <PreviewBody job={preview} />}
      </Dialog>
    </>
  );
}

function PreviewBody({ job }: { job: any }) {
  // The list row is light; load the full record for word timings, scenes and capabilities
  const q = useQuery({ queryKey: ['job', String(job.id), false], queryFn: () => api.get(`/studio/jobs/${job.id}`) });
  return (
    <div className="grid gap-5 md:grid-cols-[320px_1fr]">
      <ReelPlayer jobId={job.id} words={q.data?.payload?.words} autoPlay />
      <div className="min-w-0 space-y-4">
        <Loaded q={q} skeleton={<Skeleton className="h-60" />}>
          {j => (
            <>
              <DraftActions job={j} compact />
              <div>
                <h3 className="text-xs font-medium text-muted">Caption</h3>
                <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-line text-sm devanagari">{[j.caption, j.engagement_question].filter(Boolean).join('\n\n')}</p>
                <p className="mt-1 text-xs text-faint">{j.hashtags}</p>
              </div>
              {j.payload?.plan?.scenes?.length > 0 && (
                <div>
                  <h3 className="text-xs font-medium text-muted">Scenes</h3>
                  <ol className="mt-1 space-y-1 text-sm">
                    {j.payload.plan.scenes.map((s: any, i: number) => <li key={i} className="devanagari"><span className="text-faint">{i + 1}.</span> {s.title || s.description}</li>)}
                  </ol>
                </div>
              )}
              <Link to={`/drafts/${j.id}`} className="inline-block text-sm text-muted hover:text-text">Open full details, edit caption or regenerate</Link>
            </>
          )}
        </Loaded>
      </div>
    </div>
  );
}
