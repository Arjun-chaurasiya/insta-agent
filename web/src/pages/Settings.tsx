import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { channel } from '../lib/format';
import { Button, Field, inputCls, Loaded, PageHeader, Panel, Skeleton, Status, useToast } from '../components/ui';

type Def = { key: string; label: string; hint?: string; type?: 'number' | 'text' };

const AUTOPILOT: Def[] = [
  { key: 'TREND_DISCOVERY_INTERVAL_MINUTES', label: 'Discovery every (minutes)', type: 'number' },
  { key: 'TREND_ANALYSIS_INTERVAL_MINUTES', label: 'Trend analysis every (minutes)', type: 'number' },
  { key: 'PERFORMANCE_COLLECTION_INTERVAL_MINUTES', label: 'Metrics sync every (minutes)', type: 'number' },
  { key: 'AUTOPILOT_DAILY_REPORT_HOUR', label: 'Daily report hour (IST, 0–23)', type: 'number' },
  { key: 'MAX_TRENDS_PER_ANALYSIS_CYCLE', label: 'Trends analysed per cycle', type: 'number' },
  { key: 'TREND_MINIMUM_SCORE', label: 'Minimum trend score to produce', type: 'number' },
  { key: 'TREND_MINIMUM_CONFIDENCE', label: 'Minimum confidence (%)', type: 'number' },
  { key: 'MIN_POST_INTERVAL_MINUTES', label: 'Minimum minutes between posts', type: 'number' },
  { key: 'TREND_SCORE_WEIGHTS', label: 'Score weights', hint: 'velocity=25,engagement=20,relevance=25,quality=15,feasibility=10,freshness=5' },
];
const BUDGET: Def[] = [
  { key: 'DAILY_BUDGET_USD_TECH', label: 'Daily budget, tech (USD)', type: 'number' },
  { key: 'DAILY_BUDGET_USD_STORY', label: 'Daily budget, stories (USD)', type: 'number' },
  { key: 'MONTHLY_BUDGET_USD', label: 'Monthly budget, all channels (USD)', hint: '0 means no monthly cap', type: 'number' },
  { key: 'COST_PER_VIDEO_USD', label: 'Cost charged per video (USD)', hint: 'Used to enforce budgets before rendering', type: 'number' },
  { key: 'COST_PER_ANALYSIS_USD', label: 'Cost charged per AI analysis (USD)', type: 'number' },
  { key: 'MAX_CONCURRENT_PRODUCTIONS', label: 'Videos rendering at once', type: 'number' },
  { key: 'MAX_VIDEO_GENERATION_ATTEMPTS', label: 'Attempts per video', type: 'number' },
];

function Section({ title, defs, values, description }: { title: string; defs: Def[]; values: Record<string, any>; description?: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const initial = Object.fromEntries(defs.map(d => [d.key, String(values[d.key] ?? '')]));
  const [v, setV] = useState(initial);
  const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== initial[k]));
  const m = useMutation({
    mutationFn: () => api.put('/settings', changed),
    onSuccess: () => {
      toast('Settings saved');
      qc.invalidateQueries();
    },
    onError: (e: any) => toast(e.message, 'bad'),
  });
  return (
    <Panel title={title}>
      {description && <p className="mb-4 text-sm text-muted">{description}</p>}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          {defs.map(d => (
            <Field key={d.key} label={d.label} hint={d.hint}>
              <input className={inputCls} type={d.type === 'number' ? 'number' : 'text'} step="any" value={v[d.key]} onChange={e => setV({ ...v, [d.key]: e.target.value })} />
            </Field>
          ))}
        </div>
        <Button kind="primary" type="submit" className="mt-4" busy={m.isPending} disabled={!Object.keys(changed).length}>Save</Button>
      </form>
    </Panel>
  );
}

export function Settings() {
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get('/settings') });
  return (
    <>
      <PageHeader title="Settings" description="Changes apply on the next scheduler tick across every server instance. API keys and tokens are set on the server and are never shown here." />
      <Loaded q={q} skeleton={<Skeleton className="h-96" />}>
        {s => (
          <div className="space-y-6">
            {!s.storage.privateDrafts && (
              <div role="alert" className="rounded-lg border border-warn/50 bg-warn/5 p-4 text-sm">
                <Status tone="warn">Draft videos are stored on this server’s disk</Status>
                <p className="mt-1 text-muted">Set VIDEO_BUCKET to a private Google Cloud Storage bucket so drafts survive restarts. Until then a redeploy loses unpublished videos.</p>
              </div>
            )}
            <div className="grid gap-6 lg:grid-cols-2">
              {s.channels.map((c: any) => {
                const short = c.id === 'TECH_MEME_CHANNEL' ? 'TECH' : 'STORY';
                return (
                  <ChannelSection key={c.id} c={c} short={short} />
                );
              })}
            </div>
            <Section key={`a-${s.overridden.join()}`} title="Autopilot" defs={AUTOPILOT} values={s.autopilot} description={`Timezone ${s.autopilot.timezone}. Autopilot on/off is a server setting (currently ${s.autopilot.enabled ? 'on' : 'off'}); dry run and approval are on the Autopilot page.`} />
            <Section key={`b-${s.overridden.join()}`} title="Budget and limits" defs={BUDGET} values={s.budget} description="When a channel’s daily budget or the monthly budget is used up, production waits until the next day and you get a notification." />
            <Panel title="AI providers">
              <dl className="grid gap-3 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-muted">Trend analysis and scripts</dt><dd>{s.ai.analysisModel} {s.ai.gemini ? '' : '(key missing)'}</dd></div>
                <div><dt className="text-xs text-muted">Video generation, in fallback order</dt><dd>{s.ai.videoProviders.length ? s.ai.videoProviders.join(', ') : <span className="text-bad">None configured</span>}</dd></div>
              </dl>
              <p className="mt-3 text-xs text-faint">Providers are chosen by which credentials the server has. Changing them is a deployment change, not a dashboard setting.</p>
            </Panel>
          </div>
        )}
      </Loaded>
    </>
  );
}

function ChannelSection({ c, short }: { c: any; short: string }) {
  return (
    <Panel title={<span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: channel(c.id).color }} />{c.name} ({c.handle})</span>}>
      <dl className="mb-4 grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-xs text-muted">Niche</dt><dd>{c.niche}</dd></div>
        <div><dt className="text-xs text-muted">Language</dt><dd>{c.language}</dd></div>
        <div><dt className="text-xs text-muted">Approval</dt><dd>{c.approvalRequired ? 'Required' : 'Not required'}</dd></div>
        <div>
          <dt className="text-xs text-muted">Connections</dt>
          <dd className="flex flex-wrap gap-x-3">
            {(['instagram', 'facebook', 'youtube'] as const).map(p => <Status key={p} tone={c.connections[p] ? 'good' : 'neutral'}>{p}</Status>)}
          </dd>
        </div>
      </dl>
      <Section
        title="Limits and discovery"
        values={c}
        defs={[
          { key: `MAX_DAILY_POSTS_${short}`, label: 'Posts per day', type: 'number' },
          { key: `MAX_DAILY_PRODUCTIONS_${short}`, label: 'Videos produced per day', type: 'number' },
          { key: `TREND_HASHTAGS_${short}`, label: 'Hashtags to watch', hint: 'Comma-separated, without #. Instagram allows 30 unique per week.' },
          { key: `REFERENCE_ACCOUNTS_${short}`, label: 'Creator accounts to monitor', hint: 'Comma-separated Business or Creator usernames' },
        ]}
      />
    </Panel>
  );
}
