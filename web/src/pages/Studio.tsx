import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs, videoUrl } from '../lib/api';
import { ago, channel, duration, jobState, num, STAGES, usd, when } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { PipelineLane, ReelFrame, ReelPlayer } from '../components/media';
import { DraftActions } from '../components/draft-actions';
import { Button, ChannelTag, Empty, Field, inputCls, Loaded, PageHeader, Panel, Segmented, Skeleton, Status, useToast } from '../components/ui';

export function Studio() {
  const ch = useChannelParam();
  const [view, setView] = useState<'active' | 'all'>('active');
  const q = useQuery({
    queryKey: ['studio-jobs', ch, view],
    queryFn: () => api.get<any[]>(`/studio/jobs${qs({ channel: ch, status: view === 'active' ? 'queued,producing,awaiting_approval,ready,publishing' : undefined, limit: 100 })}`),
    refetchInterval: 8_000,
  });
  return (
    <>
      <PageHeader
        title="Content Studio"
        description="Every video Reelsmith is making. Stages are recorded by the production worker as they happen; providers don’t report a percentage, so none is shown."
        actions={<Segmented label="Jobs" value={view} onChange={setView} options={[{ value: 'active', label: 'In progress' }, { value: 'all', label: 'All jobs' }]} />}
      />
      <Loaded q={q} skeleton={<Skeleton className="h-36" />}>
        {jobs => (
          <>
            {view === 'active' && <div className="mb-6"><PipelineLane jobs={jobs} /></div>}
            {jobs.length === 0 ? (
              <Empty title="No production jobs">The strategist creates jobs after the hourly analysis, or you can start one from any trend.</Empty>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="bg-surface text-left text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Job</th>
                      <th className="px-4 py-2 font-medium">Content</th>
                      <th className="px-4 py-2 font-medium">Channel</th>
                      <th className="px-4 py-2 font-medium">State</th>
                      <th className="px-4 py-2 font-medium">Source trend</th>
                      <th className="px-4 py-2 font-medium">Updated</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map(j => {
                      const st = jobState(j);
                      return (
                        <tr key={j.id} className="border-t border-line/60 hover:bg-surface">
                          <td className="px-4 py-2.5 text-muted"><Link to={`/studio/jobs/${j.id}`} className="hover:text-text">#{j.id}</Link></td>
                          <td className="max-w-[360px] px-4 py-2.5"><Link to={`/studio/jobs/${j.id}`} className="line-clamp-2 hover:underline devanagari">{j.headline || j.concept}</Link></td>
                          <td className="px-4 py-2.5"><ChannelTag id={j.channel} compact /></td>
                          <td className="px-4 py-2.5">
                            <Status tone={st.tone}>{st.label}</Status>
                            {j.error && j.status !== 'producing' && <p className="mt-0.5 line-clamp-1 max-w-[220px] text-xs text-bad/90" title={j.error}>{j.error}</p>}
                          </td>
                          <td className="px-4 py-2.5">{j.source_trend_id ? <Link to={`/trends/${encodeURIComponent(j.source_trend_id)}`} className="text-xs text-muted hover:text-text">View trend</Link> : '—'}</td>
                          <td className="px-4 py-2.5 text-xs text-muted">{ago(j.updated_at)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

function CaptionEditor({ job }: { job: any }) {
  const qc = useQueryClient();
  const toast = useToast();
  const plan = job.payload?.plan;
  const [v, setV] = useState({ headline: plan?.headline || '', caption: plan?.caption || '', engagementQuestion: plan?.engagementQuestion || '', hashtags: plan?.hashtags || '' });
  const locked = ['publishing', 'published', 'published_dry_run', 'deleted'].includes(job.status);
  const m = useMutation({
    mutationFn: () => api.patch(`/drafts/${job.id}`, v),
    onSuccess: () => {
      toast('Caption saved');
      qc.invalidateQueries({ queryKey: ['job', String(job.id)] });
    },
    onError: (e: any) => toast(e.message, 'bad'),
  });
  if (!plan) return <p className="text-sm text-muted">The caption is written together with the script.</p>;
  const full = [v.headline, v.caption, v.engagementQuestion, v.hashtags].join('\n\n');
  const tags = (v.hashtags.match(/#\S+/g) || []).length;
  return (
    <form onSubmit={e => { e.preventDefault(); m.mutate(); }} className="space-y-3">
      <Field label="Headline"><input className={inputCls + ' devanagari'} value={v.headline} disabled={locked} onChange={e => setV({ ...v, headline: e.target.value })} /></Field>
      <Field label="Caption"><textarea className={inputCls + ' devanagari'} rows={5} value={v.caption} disabled={locked} onChange={e => setV({ ...v, caption: e.target.value })} /></Field>
      <Field label="Question for comments"><input className={inputCls + ' devanagari'} value={v.engagementQuestion} disabled={locked} onChange={e => setV({ ...v, engagementQuestion: e.target.value })} /></Field>
      <Field label="Hashtags" hint={`${tags} of 30 hashtags · ${full.length} of 2,200 characters in the full caption`}>
        <input className={inputCls} value={v.hashtags} disabled={locked} onChange={e => setV({ ...v, hashtags: e.target.value })} />
      </Field>
      {!locked && <Button kind="primary" type="submit" busy={m.isPending} disabled={full.length > 2200 || tags > 30}>Save caption</Button>}
    </form>
  );
}

/** One page for a production job, a draft and a published reel: the same record at different points in its life. */
export function JobDetail() {
  const { id = '' } = useParams();
  const isPublished = useLocation().pathname.startsWith('/published');
  const [tab, setTab] = useState<'script' | 'caption' | 'quality' | 'timeline' | 'publishing' | 'log'>('script');
  const q = useQuery({
    queryKey: ['job', id, isPublished],
    queryFn: () => api.get(isPublished ? `/published/${id}` : `/studio/jobs/${id}`),
    refetchInterval: query => (['queued', 'producing', 'publishing'].includes(query.state.data?.status) ? 5_000 : 30_000),
  });

  return (
    <Loaded q={q} skeleton={<div className="grid gap-6 lg:grid-cols-[360px_1fr]"><Skeleton className="aspect-[9/16]" /><Skeleton className="h-96" /></div>}>
      {j => {
        const st = jobState(j);
        const plan = j.payload?.plan;
        const scenes: any[] = plan?.scenes || [];
        const quality = j.quality;
        return (
          <>
            <PageHeader
              title={j.headline || j.concept || `Job #${j.id}`}
              description={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span>Job #{j.id}</span><ChannelTag id={j.channel} /><Status tone={st.tone}>{st.label}</Status>{j.scheduled_at && <span>Posts {when(j.scheduled_at)} IST</span>}</span>}
              actions={<DraftActions job={j} />}
            />
            <div className="grid gap-6 lg:grid-cols-[minmax(280px,380px)_1fr]">
              <div className="space-y-4">
                {j.has_video ? <ReelPlayer jobId={j.id} words={j.payload?.words} /> : <ReelFrame job={j} />}
                <Panel>
                  <dl className="grid grid-cols-2 gap-3 text-sm">
                    <div><dt className="text-xs text-muted">Duration</dt><dd>{duration(quality?.videoDurationSec ?? j.duration_sec)}</dd></div>
                    <div><dt className="text-xs text-muted">Resolution</dt><dd>{quality?.resolution?.width ? `${quality.resolution.width}×${quality.resolution.height}` : '—'}</dd></div>
                    <div><dt className="text-xs text-muted">Video provider</dt><dd className="text-xs">{j.payload?.videoProvider || '—'}</dd></div>
                    <div><dt className="text-xs text-muted">Cost so far</dt><dd>{usd(j.costUsd)}</dd></div>
                    <div><dt className="text-xs text-muted">Created</dt><dd>{when(j.created_at)}</dd></div>
                    <div><dt className="text-xs text-muted">Regenerations</dt><dd>{j.regenerations}</dd></div>
                    {j.approved_by && <div className="col-span-2"><dt className="text-xs text-muted">Approved</dt><dd>{j.approved_by}, {when(j.approved_at)}</dd></div>}
                  </dl>
                  {j.has_video && <a href={videoUrl(j.id)} download={`reelsmith-${j.id}.mp4`} className="mt-3 inline-block text-xs text-muted hover:text-text">Download MP4</a>}
                  {j.source_trend_id && <Link to={`/trends/${encodeURIComponent(j.source_trend_id)}`} className="mt-3 ml-4 inline-block text-xs text-muted hover:text-text">Source trend</Link>}
                </Panel>
                {j.error && j.status !== 'producing' && (
                  <div role="alert" className="rounded-lg border border-bad/40 bg-bad/5 p-3 text-sm"><span className="font-medium">Last error: </span><span className="text-muted">{j.error}</span></div>
                )}
              </div>

              <div className="min-w-0">
                <div className="mb-4 overflow-x-auto">
                  <Segmented
                    label="Section"
                    value={tab}
                    onChange={setTab}
                    options={[
                      { value: 'script', label: 'Script & scenes' },
                      { value: 'caption', label: 'Caption' },
                      { value: 'quality', label: 'Quality check' },
                      { value: 'timeline', label: 'Pipeline' },
                      { value: 'publishing', label: isPublished ? 'Performance' : 'Publishing' },
                      { value: 'log', label: 'Log' },
                    ]}
                  />
                </div>

                {tab === 'script' && (
                  <div className="space-y-4">
                    <Panel title="Idea">
                      <p className="text-sm devanagari">{j.payload?.concept}</p>
                      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                        <div><dt className="text-xs text-muted">Hook</dt><dd className="devanagari">{j.payload?.hook}</dd></div>
                        <div><dt className="text-xs text-muted">Approach</dt><dd>{j.payload?.approach}</dd></div>
                        <div><dt className="text-xs text-muted">Format</dt><dd>{j.payload?.style?.toLowerCase().replace(/_/g, ' ')}</dd></div>
                        <div><dt className="text-xs text-muted">Must not copy</dt><dd>{(j.payload?.avoidCopying || []).join('; ') || '—'}</dd></div>
                      </dl>
                    </Panel>
                    {plan ? (
                      <>
                        <Panel title="Voiceover script"><p className="whitespace-pre-line text-[15px] devanagari" lang="hi">{plan.voiceoverScript}</p></Panel>
                        <Panel title={`Scenes (${scenes.length})`}>
                          <p className="mb-3 text-xs text-faint">The renderer doesn’t record scene start times, so scenes are listed in order rather than linked to the timeline.</p>
                          <ol className="space-y-4">
                            {scenes.map((sc, i) => (
                              <li key={i} className="grid gap-1 border-l-2 pl-3" style={{ borderColor: channel(j.channel).color }}>
                                <div className="text-sm font-medium devanagari">Scene {i + 1}{sc.title ? `: ${sc.title}` : ''} {sc.badge && <span className="text-muted">{sc.badge}</span>}</div>
                                {sc.description && <p className="text-sm text-muted devanagari">{sc.description}</p>}
                                {sc.visualPrompt && <p className="text-xs text-faint">{sc.visualPrompt}</p>}
                              </li>
                            ))}
                          </ol>
                        </Panel>
                      </>
                    ) : (
                      <Empty title="No script yet">The script is written in the first production stage.</Empty>
                    )}
                  </div>
                )}

                {tab === 'caption' && <Panel title="Caption and hashtags"><CaptionEditor key={j.updated_at} job={j} /></Panel>}

                {tab === 'quality' && (
                  <Panel title="Quality gate">
                    {!quality ? <p className="text-sm text-muted">The quality check runs after rendering.</p> : (
                      <>
                        <Status tone={quality.isValid ? 'good' : 'bad'}>{quality.isValid ? 'Passed' : 'Rejected'}</Status>
                        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
                          <div><dt className="text-xs text-muted">Real animation</dt><dd>{quality.isRealAnimation ? 'Yes' : 'No'}</dd></div>
                          <div><dt className="text-xs text-muted">Motion score</dt><dd>{quality.motionScore?.toFixed?.(2) ?? '—'}</dd></div>
                          <div><dt className="text-xs text-muted">Video / audio length</dt><dd>{duration(quality.videoDurationSec)} / {duration(quality.audioDurationSec)}</dd></div>
                          <div><dt className="text-xs text-muted">Resolution</dt><dd>{quality.resolution?.width}×{quality.resolution?.height}</dd></div>
                          <div><dt className="text-xs text-muted">Characters expected / found</dt><dd>{quality.expectedCharacterCount} / {quality.detectedCharacterRegions}</dd></div>
                        </dl>
                        {quality.failureReasons?.length > 0 && <ul className="mt-4 list-disc pl-5 text-sm text-bad">{quality.failureReasons.map((r: string) => <li key={r}>{r}</li>)}</ul>}
                      </>
                    )}
                  </Panel>
                )}

                {tab === 'timeline' && (
                  <Panel title="Recorded stages">
                    {(j.stage_history || []).length === 0 ? <p className="text-sm text-muted">No stages recorded yet.</p> : (
                      <ol className="space-y-2">
                        {(j.stage_history as any[]).map((s, i, arr) => {
                          const next = arr[i + 1];
                          const secs = next ? (new Date(next.at).getTime() - new Date(s.at).getTime()) / 1000 : null;
                          return (
                            <li key={i} className="grid grid-cols-[140px_1fr_80px] text-sm">
                              <span className="text-muted">{STAGES.find(x => x.id === s.stage)?.label || s.stage}</span>
                              <span className="text-xs text-faint">{when(s.at)}</span>
                              <span className="text-right text-xs text-muted">{secs !== null ? duration(secs) : ''}</span>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                    {(j.queue || []).length > 0 && (
                      <div className="mt-5 border-t border-line pt-4">
                        <h3 className="mb-2 text-xs font-medium text-muted">Queue</h3>
                        {(j.queue as any[]).map((qj, i) => (
                          <p key={i} className="text-sm">{qj.kind}: {qj.status}, attempt {qj.attempts}/{qj.max_attempts}{qj.status === 'queued' ? `, runs ${when(qj.run_after)}` : ''}{qj.last_error ? <span className="text-xs text-faint"> ({qj.last_error})</span> : null}</p>
                        ))}
                      </div>
                    )}
                  </Panel>
                )}

                {tab === 'publishing' && (
                  <div className="space-y-4">
                    <Panel title="Platforms">
                      {(j.published || []).length === 0 ? <p className="text-sm text-muted">Not published yet.</p> : (
                        <ul className="space-y-2 text-sm">
                          {(j.published as any[]).map(p => (
                            <li key={p.platform + p.dry_run} className="flex flex-wrap items-center gap-3">
                              <span className="w-24 capitalize">{p.platform}</span>
                              <Status tone={p.dry_run ? 'neutral' : 'good'}>{p.dry_run ? 'Simulated' : 'Confirmed by platform'}</Status>
                              <span className="text-xs text-muted">{when(p.published_at)}</span>
                              {p.url && <a href={p.url} target="_blank" rel="noopener noreferrer" className="text-xs hover:underline">Open</a>}
                              {p.url && <button className="text-xs text-muted hover:text-text" onClick={() => navigator.clipboard.writeText(p.url)}>Copy link</button>}
                            </li>
                          ))}
                        </ul>
                      )}
                    </Panel>
                    {isPublished && (
                      <Panel title="Instagram metrics">
                        {j.media?.metrics ? (
                          <dl className="grid grid-cols-3 gap-3 text-sm sm:grid-cols-6">
                            {['views', 'reach', 'likes', 'comments', 'shares', 'saved'].map(k => (
                              <div key={k}><dt className="text-xs capitalize text-muted">{k}</dt><dd className="font-semibold">{num(j.media.metrics[k])}</dd></div>
                            ))}
                          </dl>
                        ) : <p className="text-sm text-muted">Metrics are collected every few hours after publishing.</p>}
                        {j.metricsHistory?.length > 0 && <p className="mt-3 text-xs text-faint">{j.metricsHistory.length} snapshots, last {when(j.metricsHistory[j.metricsHistory.length - 1].collected_at)}</p>}
                      </Panel>
                    )}
                  </div>
                )}

                {tab === 'log' && (
                  <Panel title="Publishing and production log">
                    {(j.activity || []).length === 0 ? <p className="text-sm text-muted">No events yet.</p> : (
                      <ol className="divide-y divide-line/60">
                        {(j.activity as any[]).map(e => (
                          <li key={e.id} className="grid grid-cols-[110px_1fr] gap-3 py-2 text-sm">
                            <time className="text-xs text-faint">{when(e.created_at)}</time>
                            <span className="whitespace-pre-line devanagari">{e.message}</span>
                          </li>
                        ))}
                      </ol>
                    )}
                  </Panel>
                )}
              </div>
            </div>
          </>
        );
      }}
    </Loaded>
  );
}
