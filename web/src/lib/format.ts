export const TZ = 'Asia/Kolkata';

export type ChannelId = 'TECH_MEME_CHANNEL' | 'STORY_CHANNEL';

export const CHANNELS: Record<ChannelId, { name: string; handle: string; short: string; color: string; chart: string }> = {
  TECH_MEME_CHANNEL: { name: 'Office Se Ghar Tak', handle: '@officeseghartak97', short: 'Tech', color: 'var(--color-tech)', chart: 'var(--color-tech-chart)' },
  STORY_CHANNEL: { name: 'Kahani Ki Duniya', handle: '@kahanikiduniya58', short: 'Stories', color: 'var(--color-story)', chart: 'var(--color-story-chart)' },
};
export const CHANNEL_IDS = Object.keys(CHANNELS) as ChannelId[];

export function channel(id: string | null | undefined) {
  return CHANNELS[id as ChannelId] || { name: id || 'Unknown', handle: '', short: id || '?', color: 'var(--color-faint)', chart: 'var(--color-faint)' };
}

const dt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dOnly = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' });

export function when(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  return isNaN(d.getTime()) ? '—' : dt.format(d);
}

export function day(v: string | Date | null | undefined): string {
  return v ? dOnly.format(new Date(v)) : '—';
}

export function ago(v: string | Date | null | undefined): string {
  if (!v) return 'never';
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  const fut = s < 0;
  const a = Math.abs(s);
  const t = a < 60 ? `${Math.round(a)}s` : a < 3600 ? `${Math.round(a / 60)}m` : a < 86400 ? `${Math.round(a / 3600)}h` : `${Math.round(a / 86400)}d`;
  return fut ? `in ${t}` : `${t} ago`;
}

/** Null stays visibly "not reported" instead of becoming 0. */
export function num(v: number | string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!isFinite(n)) return '—';
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (Math.abs(n) >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString('en-IN');
}

export function usd(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : `$${v.toFixed(2)}`;
}

export function duration(sec: number | null | undefined): string {
  if (!sec && sec !== 0) return '—';
  return sec < 60 ? `${Math.round(sec)}s` : `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s`;
}

/** Real pipeline order, as recorded by the production worker. */
export const STAGES: { id: string; label: string }[] = [
  { id: 'queued', label: 'Queued' },
  { id: 'script', label: 'Script' },
  { id: 'voiceover', label: 'Voiceover' },
  { id: 'audio_sync', label: 'Audio sync' },
  { id: 'video_generation', label: 'Video generation' },
  { id: 'rendering', label: 'Rendering' },
  { id: 'quality_check', label: 'Quality check' },
  { id: 'saving', label: 'Saving' },
  { id: 'draft_ready', label: 'Draft ready' },
];

export type Tone = 'good' | 'warn' | 'bad' | 'info' | 'neutral' | 'live';

/** One vocabulary for job state everywhere in the app. */
export function jobState(j: { status: string; stage?: string | null; scheduled_at?: string | null }): { label: string; tone: Tone } {
  switch (j.status) {
    case 'queued': return { label: 'Queued', tone: 'neutral' };
    case 'producing': {
      const st = STAGES.find(s => s.id === j.stage);
      return { label: st ? st.label : 'Generating', tone: 'live' };
    }
    case 'awaiting_approval': return { label: 'Ready for review', tone: 'info' };
    case 'ready': return j.scheduled_at ? { label: 'Scheduled', tone: 'good' } : { label: 'Approved', tone: 'good' };
    case 'publishing': return { label: 'Publishing', tone: 'live' };
    case 'published': return { label: 'Published', tone: 'good' };
    case 'published_dry_run': return { label: 'Simulated (dry run)', tone: 'neutral' };
    case 'failed': return { label: 'Failed', tone: 'bad' };
    case 'publish_failed': return { label: 'Publish failed', tone: 'bad' };
    case 'rejected': return { label: 'Rejected', tone: 'warn' };
    default: return { label: j.status, tone: 'neutral' };
  }
}

export function tierLabel(tier: string | null | undefined): { label: string; tone: Tone } {
  switch (tier) {
    case 'EXCEPTIONAL': return { label: 'Exceptional', tone: 'good' };
    case 'HIGH': return { label: 'High opportunity', tone: 'good' };
    case 'CONSIDER': return { label: 'Medium opportunity', tone: 'info' };
    case 'LOW': return { label: 'Low opportunity', tone: 'neutral' };
    case 'IGNORE': return { label: 'Not relevant', tone: 'neutral' };
    default: return { label: 'Not analysed', tone: 'neutral' };
  }
}

export const SOURCE_LABEL: Record<string, string> = {
  instagram: 'Instagram',
  youtube: 'YouTube',
  hackernews: 'Hacker News',
  google_trends: 'Google Trends',
  reddit: 'Reddit',
};
