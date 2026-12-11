import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { channel, CHANNEL_IDS, day, jobState, num, SOURCE_LABEL, tierLabel, when } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { Button, ChannelTag, Confirm, Empty, Field, inputCls, Loaded, PageHeader, Pager, Panel, ScoreBadge, Skeleton, Status, useToast } from '../components/ui';

const LIMIT = 24;

export function Trends() {
  const ch = useChannelParam();
  const [f, setF] = useState({ source: '', status: '', minScore: '', search: '', creator: '', production: '', sort: 'discovered', since: '' });
  const [offset, setOffset] = useState(0);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setF({ ...f, [k]: e.target.value });
    setOffset(0);
  };
  const q = useQuery({
    queryKey: ['trends', ch, f, offset],
    queryFn: () => api.get(`/trends${qs({ ...f, channel: ch, limit: LIMIT, offset })}`),
    refetchInterval: 30_000,
    placeholderData: prev => prev,
  });

  return (
    <>
      <PageHeader title="Trends" description="Everything the scouts found on Instagram, YouTube, Hacker News, Google Trends and Reddit. Metrics a platform doesn’t report are shown as —." />
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-8">
        <div className="sm:col-span-3 lg:col-span-2"><Field label="Search"><input className={inputCls} placeholder="Caption or title" value={f.search} onChange={set('search')} /></Field></div>
        <Field label="Platform">
          <select className={inputCls} value={f.source} onChange={set('source')}>
            <option value="">All</option>
            {Object.entries(SOURCE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label="Analysis">
          <select className={inputCls} value={f.status} onChange={set('status')}>
            <option value="">Any</option>
            <option value="new">Waiting</option>
            <option value="analyzed">Qualified</option>
            <option value="skipped">Below threshold</option>
            <option value="failed">Failed</option>
            <option value="expired">Expired</option>
          </select>
        </Field>
        <Field label="Min. score"><input className={inputCls} type="number" min={0} max={100} value={f.minScore} onChange={set('minScore')} /></Field>
        <Field label="Creator"><input className={inputCls} value={f.creator} onChange={set('creator')} /></Field>
        <Field label="In production">
          <select className={inputCls} value={f.production} onChange={set('production')}>
            <option value="">Either</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </Field>
        <Field label="Sort">
          <select className={inputCls} value={f.sort} onChange={set('sort')}>
            <option value="discovered">Newest found</option>
            <option value="score">Highest score</option>
            <option value="likes">Most likes</option>
            <option value="published">Newest posted</option>
          </select>
        </Field>
      </div>
      <Loaded q={q} skeleton={<div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-40" />)}</div>}>
        {d =>
          d.items.length === 0 ? (
            <Empty title="No trends match">Discovery runs every few minutes; widen the filters or check the Autopilot page for source errors.</Empty>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{d.items.map((t: any) => <TrendCard key={t.id} t={t} />)}</div>
              <Pager offset={offset} limit={LIMIT} total={d.total} onChange={setOffset} />
            </>
          )
        }
      </Loaded>
    </>
  );
}

function analysisStatus(t: any) {
  switch (t.status) {
    case 'analyzed': return <Status tone="good">Qualified</Status>;
    case 'skipped': return <Status tone="neutral">Below threshold</Status>;
    case 'analyzing': return <Status tone="live">Analysing</Status>;
    case 'failed': return <Status tone="bad">Analysis failed</Status>;
    case 'expired': return <Status tone="neutral">Expired</Status>;
    default: return <Status tone="neutral">Waiting for analysis</Status>;
  }
}

function TrendCard({ t }: { t: any }) {
  const text = (t.title || t.caption || '').replace(/\s+/g, ' ');
  const rel = t.relevance && t.channel ? Math.round(t.relevance[t.channel]) : null;
  return (
    <article className="flex gap-3 rounded-lg border border-line bg-surface p-3">
      {t.thumbnail_url ? (
        <img src={t.thumbnail_url} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[9/16] w-16 shrink-0 rounded object-cover" />
      ) : (
        <div className="flex aspect-[9/16] w-16 shrink-0 items-center justify-center rounded bg-raised text-center text-[10px] leading-tight text-faint">{SOURCE_LABEL[t.source] || t.source}</div>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link to={`/trends/${encodeURIComponent(t.id)}`} className="line-clamp-2 text-sm font-medium leading-snug hover:underline devanagari">{text || 'Untitled'}</Link>
          <ScoreBadge score={t.total} verified={t.metrics_verified} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
          <span>{SOURCE_LABEL[t.source] || t.source}</span>
          {t.creator_username && <span>@{t.creator_username}</span>}
          <ChannelTag id={t.channel || t.discovered_for} compact />
          {rel !== null && <span>Relevance {rel}</span>}
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 text-xs text-muted">
          <span>Views {num(t.view_count)}</span>
          <span>Likes {num(t.like_count)}</span>
          <span>Comments {num(t.comment_count)}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          {analysisStatus(t)}
          <span className="text-xs text-faint">Found {when(t.discovered_at)}</span>
        </div>
        {t.production_job_id && (
          <Link to={`/studio/jobs/${t.production_job_id}`} className="mt-1 block text-xs text-muted hover:text-text">
            In production: {jobState({ status: t.production_status }).label}
          </Link>
        )}
      </div>
    </article>
  );
}

const ANALYSIS_ROWS: [string, string][] = [
  ['openingHook', 'Opening hook'],
  ['firstThreeSeconds', 'First three seconds'],
  ['storyStructure', 'Story structure'],
  ['visualStorytellingStyle', 'Visual style'],
  ['editingPattern', 'Editing pattern'],
  ['cameraMovement', 'Camera movement'],
  ['sceneTransitions', 'Scene transitions'],
  ['subtitleStyle', 'Subtitles'],
  ['narrationStyle', 'Narration'],
  ['backgroundMusic', 'Audio and music'],
  ['endingStructure', 'Ending'],
  ['callToAction', 'Call to action'],
];

export function TrendDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['trend', id], queryFn: () => api.get(`/trends/${encodeURIComponent(id)}`) });
  const create = useMutation({
    mutationFn: (ch: string) => api.post(`/trends/${encodeURIComponent(id)}/create-content`, { channel: ch }),
    onSuccess: r => {
      qc.invalidateQueries();
      setConfirm(null);
      if (r.jobId) {
        toast(r.existing ? 'This trend already has a production job' : 'Content idea created and queued for production');
        nav(`/studio/jobs/${r.jobId}`);
      } else toast('The strategist could not create a job for this trend', 'bad');
    },
    onError: (e: any) => toast(e.message, 'bad'),
  });

  return (
    <Loaded q={q} skeleton={<Skeleton className="h-96" />}>
      {t => {
        const a = t.analysis;
        const tier = tierLabel(t.tier);
        return (
          <>
            <PageHeader
              title={(t.title || t.caption || 'Trend').replace(/\s+/g, ' ').slice(0, 90)}
              description={<>{SOURCE_LABEL[t.source] || t.source} · found {when(t.discovered_at)}{t.published_at ? ` · posted ${day(t.published_at)}` : ''}</>}
              actions={
                <>
                  <a href={t.url} target="_blank" rel="noopener noreferrer" className="rounded-md border border-line-strong px-3 py-1.5 text-sm hover:bg-raised">View original</a>
                  <Button kind="primary" onClick={() => setConfirm(t.channel || t.channel_discovered || 'TECH_MEME_CHANNEL')}>Generate original content</Button>
                </>
              }
            />
            <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
              <div className="space-y-4">
                {t.thumbnail_url ? (
                  <img src={t.thumbnail_url} alt="Original thumbnail" referrerPolicy="no-referrer" className="aspect-[9/16] w-full rounded-lg object-cover" />
                ) : (
                  <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg border border-line bg-raised p-6 text-center text-sm text-muted">
                    No preview available from {SOURCE_LABEL[t.source] || t.source}. Open the original to watch it.
                  </div>
                )}
                <Panel title="Metrics reported by the platform">
                  <dl className="grid grid-cols-3 gap-3 text-center">
                    <div><dt className="text-xs text-muted">Views</dt><dd className="font-semibold">{num(t.view_count)}</dd></div>
                    <div><dt className="text-xs text-muted">Likes</dt><dd className="font-semibold">{num(t.like_count)}</dd></div>
                    <div><dt className="text-xs text-muted">Comments</dt><dd className="font-semibold">{num(t.comment_count)}</dd></div>
                  </dl>
                  <p className="mt-3 text-xs text-faint">{(t.metrics_history || []).length} snapshots taken. — means the platform doesn’t expose that metric for this content.</p>
                </Panel>
                <Panel title="Creator and caption">
                  {t.creator_username ? (
                    t.creator_profile_url ? <a className="text-sm hover:underline" href={t.creator_profile_url} target="_blank" rel="noopener noreferrer">@{t.creator_username}</a> : <p className="text-sm">@{t.creator_username}</p>
                  ) : <p className="text-sm text-muted">Creator not shared by the platform (Instagram hides it for hashtag results).</p>}
                  {t.caption && <p className="mt-3 max-h-48 overflow-y-auto whitespace-pre-line text-sm text-muted devanagari">{t.caption}</p>}
                  {t.hashtags?.length > 0 && <p className="mt-2 text-xs text-faint">{t.hashtags.map((h: string) => `#${h}`).join(' ')}</p>}
                </Panel>
              </div>

              <div className="space-y-4">
                <Panel title="Recommendation">
                  <div className="flex flex-wrap items-center gap-6">
                    <ScoreBadge score={t.total} verified={t.metrics_verified} />
                    <Status tone={tier.tone}>{tier.label}</Status>
                    {t.channel && <ChannelTag id={t.channel} />}
                    {t.confidence !== null && t.confidence !== undefined && <span className="text-xs text-muted">Confidence {Math.round(t.confidence * 100)}%</span>}
                  </div>
                  {t.components && (
                    <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-6">
                      {['velocity', 'engagement', 'relevance', 'quality', 'feasibility', 'freshness'].map(k => (
                        <div key={k}>
                          <div className="text-xs capitalize text-muted">{k}</div>
                          <div className="font-medium">{t.components[k] === undefined ? <span className="text-faint">n/a</span> : Math.round(t.components[k])}</div>
                        </div>
                      ))}
                    </div>
                  )}
                  {t.components?.notes?.length > 0 && <ul className="mt-3 list-disc pl-5 text-xs text-faint">{t.components.notes.map((n: string) => <li key={n}>{n}</li>)}</ul>}
                </Panel>

                {!a ? (
                  <Empty title="Not analysed yet">The hourly cycle analyses the most promising trends first. Generating content from it analyses it now.</Empty>
                ) : (
                  <>
                    <Panel title={`AI analysis (${t.analysis_basis === 'video' ? 'watched the video' : 'from caption and metadata only'})`}>
                      <p className="text-sm devanagari"><span className="text-muted">Why it may be working: </span>{a.whyItPerforms}</p>
                      <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                        {ANALYSIS_ROWS.map(([k, label]) => (
                          <div key={k}>
                            <dt className="text-xs text-muted">{label}</dt>
                            <dd className="text-sm devanagari">{a[k] ?? <span className="text-faint">Not determinable</span>}</dd>
                          </div>
                        ))}
                      </dl>
                      {a.emotionalTriggers?.length > 0 && <p className="mt-4 text-sm"><span className="text-muted">Emotional triggers: </span>{a.emotionalTriggers.join(', ')}</p>}
                      {a.contentTypes?.length > 0 && <p className="mt-1 text-sm"><span className="text-muted">Type: </span>{a.contentTypes.map((c: string) => c.toLowerCase().replace('_', ' ')).join(', ')}</p>}
                    </Panel>
                    <div className="grid gap-4 md:grid-cols-2">
                      <Panel title="Adapt for our channels">
                        <ul className="list-disc space-y-1 pl-5 text-sm">{a.adaptableElements.map((x: string) => <li key={x}>{x}</li>)}</ul>
                        <p className="mt-3 text-sm text-muted">{a.betterOriginalVersion}</p>
                      </Panel>
                      <Panel title="Don’t copy">
                        <ul className="list-disc space-y-1 pl-5 text-sm">{a.avoidCopying.map((x: string) => <li key={x}>{x}</li>)}</ul>
                      </Panel>
                    </div>
                  </>
                )}

                {t.ideas?.length > 0 && (
                  <Panel title="Ideas from this trend">
                    <ul className="space-y-3">
                      {t.ideas.map((i: any) => (
                        <li key={i.id} className="text-sm">
                          <div className="flex items-center gap-3">
                            <ChannelTag id={i.channel} />
                            <Status tone={i.status === 'selected' ? 'good' : 'neutral'}>{i.status === 'selected' ? 'Selected' : 'Passed'}</Status>
                            {i.production_job_id && <Link className="text-xs text-muted hover:text-text" to={`/studio/jobs/${i.production_job_id}`}>Job #{i.production_job_id}</Link>}
                          </div>
                          <p className="mt-1 devanagari">{i.decision?.originalConcept}</p>
                          <p className="text-xs text-faint">{i.decision?.reason}</p>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
              </div>
            </div>

            <Confirm
              open={!!confirm}
              title="Generate original content?"
              body={
                <>
                  <p>The strategist writes an original concept inspired by this trend’s technique and queues a video for production. Video generation costs money and counts toward the channel’s daily budget.</p>
                  <div className="mt-4">
                    <Field label="Channel">
                      <select className={inputCls} value={confirm || ''} onChange={e => setConfirm(e.target.value)}>
                        {CHANNEL_IDS.map(c => <option key={c} value={c}>{channel(c).name} ({channel(c).handle})</option>)}
                      </select>
                    </Field>
                  </div>
                </>
              }
              confirmLabel="Generate content"
              busy={create.isPending}
              onConfirm={() => confirm && create.mutate(confirm)}
              onClose={() => setConfirm(null)}
            />
          </>
        );
      }}
    </Loaded>
  );
}
