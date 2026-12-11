import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { CHANNEL_IDS, channel } from '../lib/format';
import { Button, Confirm, useToast } from './ui';

type Action = { key: string; title: string; body: string; label: string; danger?: boolean; run: () => Promise<unknown>; done: string };

/** Pause/resume, dry run vs live, approval mode and emergency stop. Every change is confirmed and audited server-side. */
export function AutopilotControls() {
  const q = useQuery({ queryKey: ['autopilot-status'], queryFn: () => api.get('/autopilot/status'), refetchInterval: 20_000 });
  const qc = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState<Action | null>(null);
  const m = useMutation({
    mutationFn: (a: Action) => a.run(),
    onSuccess: (_d, a) => {
      toast(a.done);
      qc.invalidateQueries();
      setPending(null);
    },
    onError: (e: any) => toast(e.message, 'bad'),
  });

  if (!q.data) return null;
  const status = q.data;
  const approval: string[] = status.approvalChannels || [];
  const actions: Action[] = [];
  if (status.emergencyStop || status.paused) {
    actions.push({ key: 'resume', title: 'Resume autopilot?', body: 'Discovery, analysis, production and publishing start again on their normal schedule.', label: 'Resume', run: () => api.post('/autopilot/resume'), done: 'Autopilot resumed' });
  } else {
    actions.push({ key: 'pause', title: 'Pause autopilot?', body: 'No new analysis, production or publishing starts. Discovery keeps collecting trends. A video already rendering finishes.', label: 'Pause', run: () => api.post('/autopilot/pause'), done: 'Autopilot paused' });
  }
  if (status.dryRun) {
    actions.push({ key: 'live', title: 'Turn on automatic publishing?', body: 'Approved videos will be posted to Instagram (and Facebook/YouTube where connected) within the daily limits. Dry run stops this again at any time.', label: 'Turn on publishing', danger: true, run: () => api.post('/autopilot/mode', { dryRun: false }), done: 'Automatic publishing is on' });
  } else {
    actions.push({ key: 'dry', title: 'Switch to dry run?', body: 'Videos keep being produced, but nothing is posted. Publishing is recorded as a simulation.', label: 'Switch to dry run', run: () => api.post('/autopilot/mode', { dryRun: true }), done: 'Dry run on: nothing will be posted' });
  }
  const allApproval = CHANNEL_IDS.every(c => approval.includes(c));
  actions.push(
    allApproval
      ? { key: 'approval-off', title: 'Stop requiring approval?', body: 'Videos that pass the quality check go straight to the publishing queue for both channels.', label: 'Stop requiring approval', run: () => api.post('/autopilot/mode', { approvalChannels: [] }), done: 'Approval no longer required' }
      : { key: 'approval-on', title: 'Require approval for both channels?', body: 'Every finished video waits in Draft Reels until you approve or schedule it.', label: 'Require approval', run: () => api.post('/autopilot/mode', { approvalChannels: CHANNEL_IDS }), done: 'Approval required for both channels' }
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {actions.map(a => (
        <Button key={a.key} kind={a.key === 'live' ? 'primary' : 'secondary'} onClick={() => setPending(a)}>{a.label}</Button>
      ))}
      {!status.emergencyStop && (
        <Button
          kind="danger"
          onClick={() => setPending({ key: 'stop', title: 'Emergency stop?', body: 'Every scheduled task halts, including discovery. Stored trends, drafts and jobs are kept. Resume restarts everything.', label: 'Stop everything', danger: true, run: () => api.post('/autopilot/emergency-stop'), done: 'Emergency stop: all scheduled work halted' })}
        >
          Emergency stop
        </Button>
      )}
      <p className="w-full text-xs text-faint">
        Approval: {approval.length ? approval.map(c => channel(c).short).join(' and ') : 'not required'}
      </p>
      <Confirm
        open={!!pending}
        title={pending?.title || ''}
        body={pending?.body}
        confirmLabel={pending?.label || ''}
        danger={pending?.danger}
        busy={m.isPending}
        onConfirm={() => pending && m.mutate(pending)}
        onClose={() => setPending(null)}
      />
    </div>
  );
}
