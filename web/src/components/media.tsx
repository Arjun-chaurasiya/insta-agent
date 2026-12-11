import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { videoUrl } from '../lib/api';
import { channel, jobState, STAGES } from '../lib/format';
import { cx, Status } from './ui';

interface Word { word: string; startMs: number; endMs: number }

/** Builds WebVTT cues (3 words each) from the Whisper timings, so subtitles also work in native fullscreen. */
function toVtt(words: Word[]): string {
  const t = (ms: number) => {
    const d = new Date(Math.max(0, ms));
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}.${String(d.getUTCMilliseconds()).padStart(3, '0')}`;
  };
  const cues: string[] = ['WEBVTT', ''];
  for (let i = 0; i < words.length; i += 3) {
    const chunk = words.slice(i, i + 3);
    cues.push(`${t(chunk[0].startMs)} --> ${t(chunk[chunk.length - 1].endMs)}`, chunk.map(w => w.word.trim()).join(' '), '');
  }
  return cues.join('\n');
}

/** The actual MP4 from private storage, with native play/scrub/fullscreen/audio and the voiceover's word timings as captions. */
export function ReelPlayer({ jobId, words, autoPlay }: { jobId: string | number; words?: Word[] | null; autoPlay?: boolean }) {
  const [failed, setFailed] = useState(false);
  const vtt = useMemo(() => (words?.length ? URL.createObjectURL(new Blob([toVtt(words)], { type: 'text/vtt' })) : null), [words]);
  useEffect(() => () => {
    if (vtt) URL.revokeObjectURL(vtt);
  }, [vtt]);
  if (failed) {
    return (
      <div className="flex aspect-[9/16] w-full items-center justify-center rounded-lg border border-line bg-raised p-6 text-center text-sm text-muted">
        The video file couldn’t be loaded from storage. If this draft was made before private storage was configured, it may only exist on the machine that rendered it.
      </div>
    );
  }
  return (
    <video
      key={String(jobId)}
      className="aspect-[9/16] w-full rounded-lg bg-black object-contain"
      src={videoUrl(jobId)}
      controls
      playsInline
      autoPlay={autoPlay}
      preload="metadata"
      onError={() => setFailed(true)}
    >
      {vtt && <track kind="subtitles" src={vtt} srcLang="hi" label="Voiceover" default />}
    </video>
  );
}

/** A 9:16 frame: the real first frame of the rendered reel, or the job's current stage while it is being made. */
export function ReelFrame({ job, className }: { job: any; className?: string }) {
  const s = jobState(job);
  const c = channel(job.channel);
  return (
    <div className={cx('relative aspect-[9/16] overflow-hidden rounded-lg border bg-raised', className)} style={{ borderColor: `color-mix(in srgb, ${c.color} 35%, transparent)` }}>
      {job.has_video ? (
        // #t=1 makes the browser fetch just enough to show a real frame as the thumbnail
        <video className="h-full w-full object-cover" src={`${videoUrl(job.id)}#t=1`} preload="metadata" muted playsInline aria-label={`Preview of ${job.headline || job.concept}`} />
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center">
          <Status tone={s.tone}>{s.label}</Status>
          {job.status === 'producing' && <StageMeter stage={job.stage} />}
        </div>
      )}
      {job.duration_sec ? <span className="absolute bottom-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[11px]">{Math.round(job.duration_sec)}s</span> : null}
    </div>
  );
}

/** Which real stage a job is in, out of the recorded pipeline stages. Not a percentage. */
export function StageMeter({ stage }: { stage: string | null }) {
  const idx = STAGES.findIndex(s => s.id === stage);
  return (
    <div className="flex gap-0.5" aria-label={`Stage ${idx + 1} of ${STAGES.length}`}>
      {STAGES.map((s, i) => (
        <span key={s.id} className={cx('h-1 w-2.5 rounded-full', i < idx ? 'bg-tech/70' : i === idx ? 'live-dot bg-tech' : 'bg-line-strong')} title={s.label} />
      ))}
    </div>
  );
}

/**
 * The live production line: every active job sits in the column of the stage it is actually in.
 * This is the one place the interface moves on its own.
 */
export function PipelineLane({ jobs }: { jobs: any[] }) {
  const columns = [
    ...STAGES.filter(s => s.id !== 'draft_ready').map(s => ({ id: s.id, label: s.label, match: (j: any) => (s.id === 'queued' ? j.status === 'queued' : j.status === 'producing' && j.stage === s.id) })),
    { id: 'review', label: 'Ready for review', match: (j: any) => j.status === 'awaiting_approval' },
    { id: 'approved', label: 'Approved / scheduled', match: (j: any) => j.status === 'ready' || j.status === 'publishing' },
  ];
  return (
    <div className="overflow-x-auto">
      <ol className="grid min-w-[980px] grid-cols-10 gap-px overflow-hidden rounded-lg border border-line bg-line">
        {columns.map(col => {
          const here = jobs.filter(col.match);
          return (
            <li key={col.id} className="flex min-h-[132px] flex-col bg-surface p-2">
              <div className="mb-2 flex items-baseline justify-between gap-1">
                <span className="text-[11px] font-medium leading-tight text-muted">{col.label}</span>
                <span className="text-[11px] text-faint">{here.length || ''}</span>
              </div>
              <div className="flex flex-col gap-1.5">
                {here.slice(0, 4).map(j => {
                  const c = channel(j.channel);
                  const live = j.status === 'producing' || j.status === 'publishing';
                  return (
                    <Link key={j.id} to={`/studio/jobs/${j.id}`} className="group block rounded-md border border-line bg-raised px-2 py-1.5 hover:border-line-strong" title={j.headline || j.concept}>
                      <span className="flex items-center gap-1.5">
                        <span className={cx('h-2 w-2 shrink-0 rounded-full', live && 'live-dot')} style={{ background: c.color, color: c.color }} aria-hidden />
                        <span className="text-[11px] text-faint">#{j.id}</span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-xs leading-snug text-text/90 devanagari">{j.headline || j.concept}</span>
                    </Link>
                  );
                })}
                {here.length > 4 && <Link to="/studio" className="text-[11px] text-muted hover:text-text">+{here.length - 4} more</Link>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
