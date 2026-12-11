import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { channel, CHANNEL_IDS, TZ } from '../lib/format';
import { Button, Confirm, Dialog, Field, inputCls, useToast } from './ui';

/** IST has no daylight saving, so a wall-clock time converts with a fixed offset regardless of the viewer's timezone. */
export const istToDate = (local: string) => new Date(`${local}:00+05:30`);
export function dateToIstInput(d: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function ScheduleDialog({ job, open, onClose }: { job: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [at, setAt] = useState(() => dateToIstInput(job.scheduled_at ? new Date(job.scheduled_at) : new Date(Date.now() + 3 * 3600_000)));
  const check = useQuery({
    queryKey: ['schedule-check', job.id, job.channel, at],
    queryFn: () => api.get<{ conflict: string | null }>(`/schedule/check${qs({ at: istToDate(at).toISOString(), channel: job.channel, jobId: job.id })}`),
    enabled: open && !!at,
  });
  const m = useMutation({
    mutationFn: (value: string | null) => api.post(`/drafts/${job.id}/schedule`, { at: value === null ? null : istToDate(value).toISOString() }),
    onSuccess: (_r, value) => {
      toast(value === null ? 'Schedule cancelled; draft is back in review' : 'Scheduled');
      qc.invalidateQueries();
      onClose();
    },
    onError: (e: any) => toast(e.message, 'bad'),
  });
  return (
    <Dialog open={open} onClose={onClose} title="Schedule publishing">
      <Field label="Date and time (India Standard Time, Asia/Kolkata)" hint={`Posts to ${channel(job.channel).handle}. Scheduling approves the draft.`}>
        <input type="datetime-local" className={inputCls} value={at} onChange={e => setAt(e.target.value)} />
      </Field>
      <p className={`mt-3 text-sm ${check.data?.conflict ? 'text-warn' : 'text-muted'}`}>
        {check.isFetching ? 'Checking publishing rules…' : check.data?.conflict ? `Conflict: ${check.data.conflict}` : check.data ? 'No conflict with the publishing rules.' : ''}
      </p>
      <div className="mt-5 flex justify-between gap-2">
        {job.scheduled_at ? <Button kind="ghost" busy={m.isPending} onClick={() => m.mutate(null)}>Cancel schedule</Button> : <span />}
        <div className="flex gap-2">
          <Button kind="ghost" onClick={onClose}>Close</Button>
          <Button kind="primary" busy={m.isPending} disabled={!!check.data?.conflict} onClick={() => m.mutate(at)}>Schedule</Button>
        </div>
      </div>
    </Dialog>
  );
}

export function RegenerateDialog({ job, open, onClose }: { job: any; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState<string>(job.channel);
  const caps = job.regeneration || {};
  const m = useMutation({
    mutationFn: () => api.post(`/drafts/${job.id}/regenerate`, { mode: 'full', channel: target }),
    onSuccess: () => {
      toast('Sent back to production');
      qc.invalidateQueries();
      onClose();
    },
    onError: (e: any) => toast(e.message, 'bad'),
  });
  const option = (label: string, available: boolean) => (
    <li className="flex items-center justify-between gap-3 py-1.5 text-sm">
      <span className={available ? '' : 'text-faint'}>{label}</span>
      <span className="text-xs text-faint">{available ? 'Available' : 'Not supported yet'}</span>
    </li>
  );
  return (
    <Dialog open={open} onClose={onClose} title="Regenerate video">
      <ul className="divide-y divide-line/60">
        {option('Complete video', true)}
        {option('A single scene', !!caps.scene)}
        {option('Voiceover only', !!caps.voiceover)}
        {option('Subtitles only', !!caps.subtitles)}
      </ul>
      {caps.reason && <p className="mt-2 text-xs text-faint">{caps.reason}</p>}
      <div className="mt-4">
        <Field label="Target channel" hint="Changing channel re-renders with that channel's voice and style.">
          <select className={inputCls} value={target} onChange={e => setTarget(e.target.value)}>
            {CHANNEL_IDS.map(c => <option key={c} value={c}>{channel(c).name} ({channel(c).handle})</option>)}
          </select>
        </Field>
      </div>
      <p className="mt-4 text-sm text-muted">A full regeneration renders a new video from scratch and costs the same as the first one. The current video is replaced.</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
        <Button kind="primary" busy={m.isPending} onClick={() => m.mutate()}>Regenerate complete video</Button>
      </div>
    </Dialog>
  );
}

/** The draft actions allowed in the job's current state. The server enforces the same rules. */
export function DraftActions({ job, compact }: { job: any; compact?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const nav = useNavigate();
  const [dialog, setDialog] = useState<'schedule' | 'regen' | 'publish' | 'delete' | 'reject' | null>(null);
  const run = useMutation({
    mutationFn: ({ path, method = 'post', body }: { path: string; method?: 'post' | 'del'; body?: unknown }) => (method === 'del' ? api.del(path) : api.post(path, body)),
    onError: (e: any) => toast(e.message, 'bad'),
    onSettled: () => qc.invalidateQueries(),
  });
  const s = job.status;
  const reviewable = s === 'awaiting_approval';
  const publishable = s === 'awaiting_approval' || s === 'ready';
  const regenerable = !['producing', 'publishing', 'published', 'deleted'].includes(s);
  const deletable = !['producing', 'publishing', 'published', 'deleted'].includes(s);

  return (
    <div className="flex flex-wrap gap-2">
      {reviewable && (
        <Button kind="primary" busy={run.isPending} onClick={() => run.mutate({ path: `/drafts/${job.id}/approve` }, { onSuccess: () => toast('Approved: queued for the next publishing slot') })}>Approve</Button>
      )}
      {publishable && <Button onClick={() => setDialog('schedule')}>{job.scheduled_at ? 'Reschedule' : 'Schedule'}</Button>}
      {publishable && <Button onClick={() => setDialog('publish')}>Publish now</Button>}
      {(reviewable || s === 'ready' || s === 'failed') && <Button onClick={() => setDialog('reject')}>Reject</Button>}
      {!compact && regenerable && <Button kind="ghost" onClick={() => setDialog('regen')}>Regenerate</Button>}
      {!compact && deletable && <Button kind="ghost" onClick={() => setDialog('delete')}>Delete</Button>}

      {dialog === 'schedule' && <ScheduleDialog job={job} open onClose={() => setDialog(null)} />}
      {dialog === 'regen' && <RegenerateDialog job={job} open onClose={() => setDialog(null)} />}
      <Confirm
        open={dialog === 'publish'}
        title="Publish now?"
        body={`Posts to ${channel(job.channel).handle} at the next worker run (within about a minute), unless dry run is on. Daily limits and the minimum gap between posts still apply.`}
        confirmLabel="Publish now"
        danger
        busy={run.isPending}
        onConfirm={() => run.mutate({ path: `/drafts/${job.id}/publish` }, { onSuccess: (r: any) => { toast(r.dryRun ? 'Queued as a dry-run simulation' : 'Queued for publishing'); setDialog(null); } })}
        onClose={() => setDialog(null)}
      />
      <Confirm
        open={dialog === 'reject'}
        title="Reject this draft?"
        body="It won’t be published. You can still regenerate it later."
        confirmLabel="Reject"
        busy={run.isPending}
        onConfirm={() => run.mutate({ path: `/drafts/${job.id}/reject` }, { onSuccess: () => { toast('Rejected'); setDialog(null); } })}
        onClose={() => setDialog(null)}
      />
      <Confirm
        open={dialog === 'delete'}
        title="Delete this draft?"
        body="It disappears from drafts. Its record and cost stay in reports."
        confirmLabel="Delete draft"
        danger
        busy={run.isPending}
        onConfirm={() => run.mutate({ path: `/drafts/${job.id}`, method: 'del' }, { onSuccess: () => { toast('Draft deleted'); setDialog(null); nav('/drafts'); } })}
        onClose={() => setDialog(null)}
      />
    </div>
  );
}
