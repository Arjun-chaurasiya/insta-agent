import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, qs } from '../lib/api';
import { channel, TZ } from '../lib/format';
import { useChannelParam } from '../components/Layout';
import { Button, cx, Loaded, PageHeader, Segmented, Skeleton } from '../components/ui';

type View = 'month' | 'week' | 'day';
const DAY = 24 * 3600_000;
const IST_OFFSET = 5.5 * 3600_000;

/** Calendar maths happen in IST wall-clock time (fixed offset, no DST): a date key is the IST calendar day. */
const istKey = (d: Date) => new Date(d.getTime() + IST_OFFSET).toISOString().slice(0, 10);
const istMidnight = (key: string) => new Date(`${key}T00:00:00+05:30`);
const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const titleFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, month: 'long', year: 'numeric' });
const dayFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });

const KIND: Record<string, string> = {
  scheduled: 'Scheduled',
  approved: 'Approved',
  published: 'Published',
  simulated: 'Simulated',
  draft: 'Awaiting review',
  failed: 'Failed',
};

function range(view: View, anchor: string): { from: Date; to: Date; days: string[] } {
  const a = istMidnight(anchor);
  let start: Date;
  let n: number;
  if (view === 'day') {
    start = a;
    n = 1;
  } else if (view === 'week') {
    const dow = (new Date(a.getTime() + IST_OFFSET).getUTCDay() + 6) % 7; // Monday first
    start = new Date(a.getTime() - dow * DAY);
    n = 7;
  } else {
    const first = istMidnight(`${anchor.slice(0, 7)}-01`);
    const dow = (new Date(first.getTime() + IST_OFFSET).getUTCDay() + 6) % 7;
    start = new Date(first.getTime() - dow * DAY);
    n = 42;
  }
  const days = Array.from({ length: n }, (_, i) => istKey(new Date(start.getTime() + i * DAY + 3600_000)));
  return { from: start, to: new Date(start.getTime() + n * DAY), days };
}

function shift(view: View, anchor: string, dir: number): string {
  if (view === 'month') {
    const [y, m] = anchor.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 + dir, 1));
    return d.toISOString().slice(0, 10);
  }
  return istKey(new Date(istMidnight(anchor).getTime() + dir * (view === 'week' ? 7 : 1) * DAY + 3600_000));
}

export function Calendar() {
  const ch = useChannelParam();
  const [view, setView] = useState<View>('month');
  const [anchor, setAnchor] = useState(() => istKey(new Date()));
  const r = useMemo(() => range(view, anchor), [view, anchor]);
  const q = useQuery({
    queryKey: ['calendar', ch, r.from.toISOString(), r.to.toISOString()],
    queryFn: () => api.get(`/calendar${qs({ from: r.from.toISOString(), to: r.to.toISOString(), channel: ch })}`),
    refetchInterval: 60_000,
  });
  const today = istKey(new Date());
  const month = anchor.slice(0, 7);

  return (
    <>
      <PageHeader
        title="Calendar"
        description="Times are India Standard Time (Asia/Kolkata). Schedule or reschedule a reel from its draft page; conflicts with the posting limits are blocked there."
        actions={
          <>
            <Segmented label="View" value={view} onChange={setView} options={[{ value: 'month', label: 'Month' }, { value: 'week', label: 'Week' }, { value: 'day', label: 'Day' }]} />
            <Button kind="ghost" onClick={() => setAnchor(shift(view, anchor, -1))} aria-label="Previous">‹</Button>
            <Button onClick={() => setAnchor(today)}>Today</Button>
            <Button kind="ghost" onClick={() => setAnchor(shift(view, anchor, 1))} aria-label="Next">›</Button>
          </>
        }
      />
      <h2 className="mb-3 text-lg font-semibold">{view === 'day' ? dayFmt.format(istMidnight(anchor)) : titleFmt.format(new Date(istMidnight(anchor).getTime() + DAY))}</h2>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-tech" />Tech</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-story" />Stories</span>
        <span>Solid = scheduled or published, outlined = awaiting review, struck through = failed</span>
      </div>
      <Loaded q={q} skeleton={<Skeleton className="h-[520px]" />}>
        {d => {
          const byDay = new Map<string, any[]>();
          for (const it of d.items) {
            const k = istKey(new Date(it.at));
            byDay.set(k, [...(byDay.get(k) || []), it]);
          }
          return (
            <div className="overflow-x-auto">
              <div className={cx('grid min-w-[720px] gap-px overflow-hidden rounded-lg border border-line bg-line', view === 'day' ? 'grid-cols-1' : 'grid-cols-7')}>
                {view !== 'day' && ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => <div key={w} className="bg-surface px-2 py-1.5 text-xs text-muted">{w}</div>)}
                {r.days.map(k => {
                  const items = byDay.get(k) || [];
                  const outside = view === 'month' && k.slice(0, 7) !== month;
                  return (
                    <div key={k} className={cx('bg-surface p-1.5', view === 'month' ? 'min-h-[104px]' : 'min-h-[320px]', outside && 'bg-ink/60')}>
                      <div className={cx('mb-1 text-xs', k === today ? 'font-semibold text-text' : outside ? 'text-faint' : 'text-muted')}>
                        {view === 'month' ? Number(k.slice(8)) : dayFmt.format(istMidnight(k))}
                      </div>
                      <ul className="space-y-1">
                        {items.map(it => {
                          const c = channel(it.channel);
                          const solid = ['scheduled', 'published', 'approved', 'simulated'].includes(it.kind);
                          return (
                            <li key={`${it.kind}-${it.id}`}>
                              <Link
                                to={it.kind === 'published' ? `/published/${it.id}` : `/drafts/${it.id}`}
                                title={`${KIND[it.kind]}: ${it.title || ''}`}
                                className={cx('block truncate rounded px-1.5 py-0.5 text-[11px] leading-tight', it.kind === 'failed' && 'line-through opacity-70')}
                                style={solid ? { background: `color-mix(in srgb, ${c.color} 22%, transparent)`, borderLeft: `3px solid ${c.color}` } : { border: `1px dashed ${c.color}` }}
                              >
                                <span className="text-muted">{timeFmt.format(new Date(it.at))} </span>
                                <span className="devanagari">{KIND[it.kind]}: {it.title || `#${it.id}`}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        }}
      </Loaded>
    </>
  );
}
