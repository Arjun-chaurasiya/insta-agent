import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { ago, channel, num, SOURCE_LABEL, when } from '../lib/format';
import { AutopilotControls } from '../components/controls';
import { Loaded, PageHeader, Panel, Skeleton, Stat, Status } from '../components/ui';

function Engine({ title, running, last, next, children }: { title: string; running: boolean; last: string | null; next?: string | null; children: React.ReactNode }) {
  return (
    <Panel title={title} actions={<Status tone={running ? 'good' : 'warn'}>{running ? 'Running' : 'Stopped'}</Status>}>
      <p className="mb-4 text-xs text-muted">Last run {ago(last)}{next ? `, next ${when(next)}` : ''}</p>
      {children}
    </Panel>
  );
}

const yes = (b: boolean) => <Status tone={b ? 'good' : 'neutral'}>{b ? 'Connected' : 'Not configured'}</Status>;

export function Autopilot() {
  const q = useQuery({ queryKey: ['autopilot-status'], queryFn: () => api.get('/autopilot/status'), refetchInterval: 10_000 });
  return (
    <>
      <PageHeader title="Autopilot" description="The five engines, what they did in the last 24 hours, and the switches that control them. Every change is logged in Activity." />
      <Loaded q={q} skeleton={<Skeleton className="h-96" />}>
        {s => {
          const e = s.engines;
          const on = s.enabled && !s.emergencyStop;
          const working = on && !s.paused;
          return (
            <>
              <Panel className="mb-6">
                <div className="flex flex-wrap items-start justify-between gap-6">
                  <div>
                    <Status tone={s.emergencyStop ? 'bad' : !s.enabled ? 'neutral' : s.paused ? 'warn' : 'good'}>
                      {s.emergencyStop ? 'Emergency stop: nothing runs' : !s.enabled ? 'Disabled on the server (AUTOPILOT_ENABLED)' : s.paused ? 'Paused: discovery only' : 'Running'}
                    </Status>
                    <p className="mt-2 text-sm text-muted">{s.dryRun ? 'Dry run: videos are produced, publishing is simulated.' : 'Live: approved videos are posted automatically within the limits.'}</p>
                  </div>
                  <div className="max-w-xl"><AutopilotControls /></div>
                </div>
              </Panel>

              <div className="grid gap-4 lg:grid-cols-2">
                <Engine title="Trend scout" running={on} last={e.scout.lastRun} next={s.nextDiscoveryAt}>
                  <div className="grid grid-cols-3 gap-4">
                    <Stat label="New trends (24h)" value={num(e.scout.last24h.new_items)} />
                    <Stat label="Successful runs" value={e.scout.last24h.ok_runs} />
                    <Stat label="Failed runs" value={e.scout.last24h.failed_runs} tone={e.scout.last24h.failed_runs ? 'bad' : undefined} />
                  </div>
                  <ul className="mt-4 grid grid-cols-2 gap-1 text-sm">
                    {Object.entries(e.scout.configuredSources).map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span className="text-muted">{SOURCE_LABEL[k] || k}</span>{yes(v as boolean)}</li>)}
                  </ul>
                  {e.scout.last24h.recent_errors?.length > 0 && (
                    <ul className="mt-4 space-y-1 text-xs text-bad/90">{e.scout.last24h.recent_errors.map((x: string) => <li key={x}>{x}</li>)}</ul>
                  )}
                </Engine>

                <Engine title="Trend intelligence" running={working} last={e.intelligence.lastRun} next={s.nextAnalysisAt}>
                  <div className="grid grid-cols-3 gap-4">
                    <Stat label="Analysed (24h)" value={e.intelligence.last24h.analyzed} />
                    <Stat label="Opportunities selected" value={e.intelligence.last24h.selected} />
                    <Stat label="Analysis failures" value={e.intelligence.last24h.failures} tone={e.intelligence.last24h.failures ? 'bad' : undefined} />
                  </div>
                  <p className="mt-4 text-sm text-muted">Model: {e.intelligence.model}</p>
                </Engine>

                <Engine title="Content studio" running={working} last={null}>
                  <div className="grid grid-cols-4 gap-4">
                    <Stat label="Producing" value={e.studio.producing} tone={e.studio.producing ? 'live' : undefined} />
                    <Stat label="Queued" value={e.studio.queue} />
                    <Stat label="Made (24h)" value={e.studio.last24h.generated} />
                    <Stat label="Failed (24h)" value={e.studio.last24h.failed} tone={e.studio.last24h.failed ? 'bad' : undefined} />
                  </div>
                  <p className="mt-4 text-sm text-muted">Video providers configured, in fallback order: {e.studio.configuredProviders.length ? e.studio.configuredProviders.join(', ') : 'none'}</p>
                  {e.studio.providers.length > 0 && <p className="mt-1 text-xs text-faint">Used so far: {e.studio.providers.map((p: any) => `${p.provider} (${p.n})`).join(', ')}</p>}
                </Engine>

                <Engine title="Publishing" running={working} last={null}>
                  <div className="grid grid-cols-4 gap-4">
                    <Stat label="Scheduled" value={e.publishing.scheduled} />
                    <Stat label="In queue" value={e.publishing.queue} />
                    <Stat label="Published (24h)" value={e.publishing.last24h.published} />
                    <Stat label="Failed (24h)" value={e.publishing.last24h.failed} tone={e.publishing.last24h.failed ? 'bad' : undefined} />
                  </div>
                  <table className="mt-4 w-full text-sm">
                    <thead><tr className="text-left text-xs text-muted"><th className="font-medium">Account</th><th className="font-medium">Instagram</th><th className="font-medium">Facebook</th><th className="font-medium">YouTube</th></tr></thead>
                    <tbody>
                      {e.publishing.connections.map((c: any) => (
                        <tr key={c.channel}><td className="py-1">{channel(c.channel).handle}</td><td>{yes(c.instagram)}</td><td>{yes(c.facebook)}</td><td>{yes(c.youtube)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </Engine>

                <Engine title="Learning" running={on} last={e.learning.lastRun}>
                  <div className="grid grid-cols-3 gap-4">
                    <Stat label="Last metrics sync" value={<span className="text-base">{ago(e.learning.lastSync)}</span>} />
                    <Stat label="Posts measured (7d)" value={e.learning.postsMeasured7d} />
                    <Stat label="Daily report" value={<span className="text-base">{ago(e.learning.dailyAuditLastRun)}</span>} />
                  </div>
                  <p className="mt-4 text-xs text-faint">Learnings change content strategy only. Code is never changed from engagement data.</p>
                </Engine>
              </div>
            </>
          );
        }}
      </Loaded>
    </>
  );
}
