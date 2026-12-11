import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { channel, duration, num, usd } from '../lib/format';
import { Button, Field, inputCls, Loaded, PageHeader, Panel, Segmented, Skeleton, Stat } from '../components/ui';

type Type = 'daily' | 'weekly' | 'monthly' | 'production';

export function Reports() {
  const [type, setType] = useState<Type>('daily');
  const [date, setDate] = useState('');
  const q = useQuery({ queryKey: ['report', type, date], queryFn: () => api.get(`/reports${qs({ type, date })}`) });
  const download = (format: 'csv' | 'json') => window.open(`/api/reports${qs({ type, date, format })}`, '_blank');

  return (
    <>
      <PageHeader
        title="Reports"
        description="Built from stored records each time you open them. Export as CSV or JSON, or use Print to save a PDF."
        actions={
          <>
            <Button onClick={() => download('csv')}>CSV</Button>
            <Button onClick={() => download('json')}>JSON</Button>
            <Button onClick={() => window.print()}>Print / PDF</Button>
          </>
        }
      />
      <div className="no-print mb-5 flex flex-wrap items-end gap-4">
        <Segmented label="Report" value={type} onChange={setType} options={[{ value: 'daily', label: 'Daily' }, { value: 'weekly', label: 'Weekly' }, { value: 'monthly', label: '30 days' }, { value: 'production', label: 'Production' }]} />
        <div className="w-48"><Field label="Ending on (IST)"><input type="date" className={inputCls} value={date} onChange={e => setDate(e.target.value)} /></Field></div>
      </div>
      <Loaded q={q} skeleton={<Skeleton className="h-96" />}>
        {r => (
          <div className="space-y-5">
            <h2 className="text-lg font-semibold">{r.type === 'production' ? 'Production' : r.type[0].toUpperCase() + r.type.slice(1)} report, {r.period}</h2>
            {r.summary && (
              <Panel>
                <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-7">
                  <Stat label="Trends discovered" value={num(r.summary.discovered)} />
                  <Stat label="Trends analysed" value={num(r.summary.analyzed)} />
                  <Stat label="Ideas selected" value={num(r.summary.ideas)} />
                  <Stat label="Videos created" value={num(r.summary.videosCreated)} />
                  <Stat label="Awaiting review now" value={num(r.summary.draftsAwaitingApproval)} />
                  <Stat label="Published" value={num(r.summary.published)} />
                  <Stat label="Failed jobs" value={num(r.summary.failedJobs)} tone={r.summary.failedJobs ? 'bad' : undefined} />
                </div>
              </Panel>
            )}
            {r.production && (
              <Panel title="Production">
                <div className="grid grid-cols-2 gap-6 sm:grid-cols-4">
                  <Stat label="Generation success" value={r.production.generationSuccessRatePct === null ? '—' : `${r.production.generationSuccessRatePct}%`} hint={`${r.production.generated} made, ${r.production.failed} failed`} />
                  <Stat label="Quality gate pass rate" value={r.production.qualityGatePassRatePct === null ? '—' : `${r.production.qualityGatePassRatePct}%`} />
                  <Stat label="Avg. generation time" value={duration(r.production.avgGenerationSec)} hint={`rendering ${duration(r.production.avgRenderSec)}`} />
                  <Stat label="Avg. cost per video" value={usd(r.production.avgCostPerVideoUsd)} hint={`total spend ${usd(r.production.spendUsd)}, ${r.production.regenerations} regenerations`} />
                </div>
                {r.production.topFailureReasons?.length > 0 && (
                  <ul className="mt-4 space-y-1 text-sm">{r.production.topFailureReasons.map((f: any) => <li key={f.error}><span className="text-muted">{f.n}×</span> {f.error}</li>)}</ul>
                )}
              </Panel>
            )}
            {r.bestOpportunities && (
              <Panel title="Best opportunities">
                {r.bestOpportunities.length === 0 ? <p className="text-sm text-muted">No trends scored in this period.</p> : (
                  <ol className="space-y-1.5 text-sm">
                    {r.bestOpportunities.map((o: any) => (
                      <li key={o.id} className="flex gap-3"><span className="w-8 font-semibold">{Math.round(o.total)}</span><Link to={`/trends/${encodeURIComponent(o.id)}`} className="line-clamp-1 hover:underline devanagari">{o.title}</Link><span className="shrink-0 text-xs text-muted">{channel(o.channel).short}{o.metrics_verified ? '' : ', unverified metrics'}</span></li>
                    ))}
                  </ol>
                )}
              </Panel>
            )}
            {(r.bestReel || r.worstReel) && (
              <div className="grid gap-4 md:grid-cols-2">
                {[['Best reel', r.bestReel], ['Weakest reel', r.worstReel]].map(([label, m]: any) => m && (
                  <Panel key={label} title={label}>
                    <a href={m.permalink} target="_blank" rel="noopener noreferrer" className="line-clamp-2 text-sm hover:underline devanagari">{m.caption}</a>
                    <p className="mt-1 text-xs text-muted">{channel(m.channel).short}, {num(m.views)} views, {m.engagement_pct ?? '—'}% engagement</p>
                  </Panel>
                ))}
              </div>
            )}
            {r.engagement && (
              <Panel title="Engagement (posts made in this period)">
                {r.engagement.length === 0 ? <p className="text-sm text-muted">No synced posts in this period.</p> : (
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-muted"><th className="py-1">Channel</th><th>Posts</th><th>Views</th><th>Reach</th><th>Likes</th><th>Comments</th><th>Shares</th><th>Saves</th></tr></thead>
                    <tbody>{r.engagement.map((e: any) => <tr key={e.channel} className="border-t border-line/60"><td className="py-1.5">{channel(e.channel).short}</td><td>{e.posts}</td><td>{num(e.views)}</td><td>{num(e.reach)}</td><td>{num(e.likes)}</td><td>{num(e.comments)}</td><td>{num(e.shares)}</td><td>{num(e.saves)}</td></tr>)}</tbody>
                  </table>
                )}
                {r.bestChannel && <p className="mt-2 text-sm text-muted">Strongest channel by reach: {channel(r.bestChannel).handle}</p>}
              </Panel>
            )}
            {r.recommendations && (
              <Panel title="Strategy learnings fed to the strategist">
                {r.recommendations.map((x: any) => (
                  <div key={x.channel} className="mb-3 last:mb-0">
                    <h3 className="text-sm font-medium">{channel(x.channel).handle}</h3>
                    <p className="whitespace-pre-line text-sm text-muted">{x.learnings || 'Not enough measured posts yet (needs 3).'}</p>
                  </div>
                ))}
              </Panel>
            )}
            {r.spend && (
              <Panel title="Spend">
                {r.spend.length === 0 ? <p className="text-sm text-muted">No recorded spend.</p> : (
                  <ul className="text-sm">{r.spend.map((s: any) => <li key={s.channel + s.kind}>{channel(s.channel).short}, {s.kind.replace('_', ' ')}: {usd(s.usd)}</li>)}</ul>
                )}
              </Panel>
            )}
            {r.failures?.length > 0 && (
              <Panel title="Failed jobs">
                <ul className="space-y-1 text-sm">{r.failures.map((f: any, i: number) => <li key={i}><span className="text-muted">{f.kind}, {f.attempts} attempts: </span>{f.error}</li>)}</ul>
              </Panel>
            )}
          </div>
        )}
      </Loaded>
    </>
  );
}
