import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, qs } from '../lib/api';
import { channel, CHANNEL_IDS, ChannelId, day, num, when } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { Empty, Loaded, PageHeader, Panel, Segmented, Skeleton, Stat, Status } from '../components/ui';

const METRICS: { key: string; label: string }[] = [
  { key: 'views', label: 'Views' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'shares', label: 'Shares' },
  { key: 'saved', label: 'Saves' },
  { key: 'engagement', label: 'Engagement rate (%)' },
];

const axis = { stroke: 'var(--color-line-strong)', tick: { fill: 'var(--color-faint)', fontSize: 11 }, tickLine: false };
const tooltipStyle = { contentStyle: { background: 'var(--color-raised)', border: '1px solid var(--color-line-strong)', borderRadius: 6, fontSize: 12 }, labelStyle: { color: 'var(--color-muted)' } };

/** Merges per-channel daily series into rows keyed by date, one column per channel. Days without posts stay absent. */
function merge(perChannel: any[], metric: string, channels: ChannelId[]) {
  const rows = new Map<string, any>();
  for (const pc of perChannel) {
    if (!channels.includes(pc.channel)) continue;
    for (const s of pc.series) {
      const v = metric === 'engagement'
        ? s.reach > 0 ? Math.round((((s.likes || 0) + (s.comments || 0) + (s.shares || 0) + (s.saved || 0)) / s.reach) * 1000) / 10 : undefined
        : s[metric];
      if (v === undefined) continue;
      const row = rows.get(s.date) || { date: s.date };
      row[pc.channel] = v;
      rows.set(s.date, row);
    }
  }
  return [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function SeriesChart({ data, channels, height = 200 }: { data: any[]; channels: ChannelId[]; height?: number }) {
  if (!data.length) return <p className="py-10 text-center text-sm text-faint">No data reported for this period.</p>;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
        <CartesianGrid stroke="var(--color-line)" vertical={false} />
        <XAxis dataKey="date" {...axis} tickFormatter={d => d.slice(5)} minTickGap={24} />
        <YAxis {...axis} width={48} tickFormatter={v => num(v)} />
        <Tooltip {...tooltipStyle} formatter={(v: number, k: string) => [num(v), channel(k).short]} />
        {channels.length > 1 && <Legend formatter={k => <span style={{ color: 'var(--color-muted)', fontSize: 12 }}>{channel(k).short}</span>} />}
        {channels.map(c => (
          <Line key={c} type="monotone" dataKey={c} stroke={channel(c).chart} strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: channel(c).chart }} activeDot={{ r: 5, stroke: 'var(--color-surface)', strokeWidth: 2 }} connectNulls />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

export function Analytics() {
  const ch = useChannelParam();
  const channels: ChannelId[] = ch ? [ch] : CHANNEL_IDS;
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const ov = useQuery({ queryKey: ['analytics', days], queryFn: () => api.get(`/analytics/overview${qs({ days })}`), refetchInterval: 5 * 60_000 });
  const content = useQuery({ queryKey: ['analytics-content', ch], queryFn: () => api.get(`/analytics/content${qs({ channel: ch })}`), refetchInterval: 5 * 60_000 });
  const [top, setTop] = useState<'views' | 'engagement' | 'shares' | 'saves'>('views');

  return (
    <>
      <PageHeader
        title="Analytics"
        description="All numbers are reported by the Instagram Graph API for each channel’s latest 50 posts. A dash means Instagram didn’t report that metric; nothing is estimated."
        actions={<Segmented label="Period" value={days} onChange={setDays} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }]} />}
      />
      <Loaded q={ov} skeleton={<Skeleton className="h-64" />}>
        {d => {
          const pcs = d.perChannel.filter((p: any) => channels.includes(p.channel));
          const total = (k: string) => {
            const vals = pcs.map((p: any) => p.totals[k]).filter((v: any) => v !== null);
            return vals.length ? vals.reduce((a: number, b: number) => a + b, 0) : null;
          };
          const followerRows = new Map<string, any>();
          for (const f of d.followers) {
            if (!channels.includes(f.channel)) continue;
            followerRows.set(f.date, { ...(followerRows.get(f.date) || { date: f.date }), [f.channel]: f.followers });
          }
          if (!pcs.some((p: any) => p.posts > 0)) {
            return <Empty title="No synced posts yet">Instagram posts and insights are synced every few hours by the learning engine{d.lastSyncedAt ? `; last sync ${when(d.lastSyncedAt)}` : ''}.</Empty>;
          }
          const errs = channels.filter(c => d.insightsErrors?.[c]);
          return (
            <>
              {errs.length > 0 && (
                <div role="alert" className="mb-6 rounded-lg border border-warn/50 bg-warn/5 p-4 text-sm">
                  <Status tone="warn">Instagram insights are not available for {errs.map(c => channel(c).handle).join(' and ')}</Status>
                  <p className="mt-1 text-muted">Instagram answered: “{d.insightsErrors[errs[0]]}”. Only likes and comments can be shown. Views, reach, shares and saves need the <code>instagram_manage_insights</code> permission on the account’s access token.</p>
                </div>
              )}
              <Panel className="mb-6">
                <div className="grid grid-cols-2 gap-6 sm:grid-cols-4 lg:grid-cols-8">
                  <Stat label="Posts" value={pcs.reduce((a: number, p: any) => a + p.posts, 0)} hint={`${pcs.reduce((a: number, p: any) => a + p.reels, 0)} reels`} />
                  <Stat label="Views" value={num(total('views'))} />
                  <Stat label="Reach" value={num(total('reach'))} />
                  <Stat label="Likes" value={num(total('likes'))} />
                  <Stat label="Comments" value={num(total('comments'))} />
                  <Stat label="Shares" value={num(total('shares'))} />
                  <Stat label="Saves" value={num(total('saved'))} />
                  <Stat label="Avg. engagement" value={pcs.length === 1 && pcs[0].avgEngagementRatePct !== null ? `${pcs[0].avgEngagementRatePct}%` : pcs.map((p: any) => (p.avgEngagementRatePct === null ? '—' : `${p.avgEngagementRatePct}%`)).join(' / ')} hint="per post, of reach" />
                </div>
                <p className="mt-3 text-xs text-faint">Last synced {when(d.lastSyncedAt)}. Grouped by the day each post went out (IST).</p>
              </Panel>

              <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {METRICS.map(m => (
                  <Panel key={m.key} title={`${m.label} by posting day`}>
                    <SeriesChart data={merge(d.perChannel, m.key, channels)} channels={channels} />
                  </Panel>
                ))}
                <Panel title="Followers">
                  <SeriesChart data={[...followerRows.values()].sort((a, b) => a.date.localeCompare(b.date))} channels={channels} />
                </Panel>
              </div>
            </>
          );
        }}
      </Loaded>

      <Loaded q={content} skeleton={<Skeleton className="h-64" />}>
        {c => (
          <div className="grid gap-6 xl:grid-cols-[1fr_420px]">
            <Panel title="Top 10 reels" actions={<Segmented label="Rank by" value={top} onChange={setTop} options={[{ value: 'views', label: 'Views' }, { value: 'engagement', label: 'Engagement' }, { value: 'shares', label: 'Shares' }, { value: 'saves', label: 'Saves' }]} />} pad={false}>
              {c.top[top].length === 0 ? <p className="p-4 text-sm text-muted">Instagram hasn’t reported this metric for any post yet.</p> : (
                <table className="w-full text-sm">
                  <tbody>
                    {c.top[top].map((m: any, i: number) => (
                      <tr key={m.media_id} className="border-b border-line/60 last:border-0">
                        <td className="w-8 px-4 py-2 text-faint">{i + 1}</td>
                        <td className="px-2 py-2">
                          <a href={m.permalink} target="_blank" rel="noopener noreferrer" className="line-clamp-1 hover:underline devanagari">{(m.caption || 'Untitled').split('\n')[0]}</a>
                          <span className="text-xs text-faint">{channel(m.channel).short}, {day(m.published_at)}{m.production_job_id ? ', made by autopilot' : ''}</span>
                        </td>
                        <td className="px-4 py-2 text-right text-xs text-muted whitespace-nowrap">
                          {num(m.metrics.views)} views, {num(m.metrics.shares)} shares, {num(m.metrics.saved)} saves
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Panel>
            <Panel title="What works (autopilot posts)">
              {c.insights.filter((i: any) => channels.includes(i.channel)).map((i: any) => (
                <div key={i.channel} className="mb-5 last:mb-0">
                  <h3 className="mb-2 flex items-center gap-1.5 text-sm font-medium"><span className="h-2 w-2 rounded-sm" style={{ background: channel(i.channel).color }} />{channel(i.channel).handle}</h3>
                  {i.postsMeasured < 3 ? (
                    <p className="text-sm text-muted">{i.postsMeasured} autopilot posts measured; patterns show after 3.</p>
                  ) : (
                    <>
                      <InsightBars title="By format" groups={i.byStyle} color={channel(i.channel).chart} />
                      <InsightBars title="By hook" groups={i.byHookCategory} color={channel(i.channel).chart} />
                      <InsightBars title="By length" groups={i.byDuration} color={channel(i.channel).chart} />
                      <InsightBars title="By posting hour (IST)" groups={i.byPostingHour} color={channel(i.channel).chart} />
                    </>
                  )}
                </div>
              ))}
              <p className="text-xs text-faint">Score = interactions per 100 accounts reached, with shares and saves counted three times. <Link to="/reports" className="underline">Weekly report</Link> lists declining formats.</p>
            </Panel>
          </div>
        )}
      </Loaded>
    </>
  );
}

function InsightBars({ title, groups, color }: { title: string; groups: { group: string; posts: number; avgScore: number }[]; color: string }) {
  const data = groups.filter(g => g.group !== 'unknown').slice(0, 5);
  if (!data.length) return null;
  return (
    <div className="mb-3">
      <div className="text-xs text-muted">{title}</div>
      <ResponsiveContainer width="100%" height={data.length * 26 + 8}>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 36, bottom: 0, left: 0 }} barCategoryGap={4}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="group" width={120} {...axis} tickFormatter={g => g.toLowerCase().replace(/_/g, ' ')} />
          <Tooltip {...tooltipStyle} formatter={(v: number, _k, p: any) => [`${v} (${p.payload.posts} posts)`, 'Score']} cursor={{ fill: 'var(--color-raised)' }} />
          <Bar dataKey="avgScore" fill={color} radius={[0, 4, 4, 0]} label={{ position: 'right', fill: 'var(--color-muted)', fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
