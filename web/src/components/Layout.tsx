import { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { ChannelId } from '../lib/format';
import { cx, Segmented, Status } from './ui';
import { Login } from '../pages/Login';

// ---- Channel filter shared by every page ----
type ChannelFilter = ChannelId | 'all';
const ChannelCtx = createContext<{ channel: ChannelFilter; setChannel: (c: ChannelFilter) => void }>({ channel: 'all', setChannel: () => undefined });
export const useChannel = () => useContext(ChannelCtx);
/** The channel to send to the API (undefined = both). */
export const useChannelParam = () => {
  const { channel } = useChannel();
  return channel === 'all' ? undefined : channel;
};

function readStoredChannel(): ChannelFilter {
  try {
    const v = localStorage.getItem('rs.channel');
    return v === 'TECH_MEME_CHANNEL' || v === 'STORY_CHANNEL' ? v : 'all';
  } catch {
    return 'all';
  }
}

const NAV: { to: string; label: string }[] = [
  { to: '/dashboard', label: 'Overview' },
  { to: '/trends', label: 'Trends' },
  { to: '/studio', label: 'Content Studio' },
  { to: '/drafts', label: 'Draft Reels' },
  { to: '/published', label: 'Published Reels' },
  { to: '/calendar', label: 'Calendar' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/reports', label: 'Reports' },
  { to: '/autopilot', label: 'Autopilot' },
  { to: '/activity', label: 'Activity' },
  { to: '/settings', label: 'Settings' },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      {/* Two stacked reel frames in the channel colours */}
      <svg width="22" height="28" viewBox="0 0 22 28" aria-hidden>
        <rect x="1" y="1" width="12" height="20" rx="2.5" fill="none" stroke="var(--color-tech)" strokeWidth="2" />
        <rect x="9" y="7" width="12" height="20" rx="2.5" fill="var(--color-ink)" stroke="var(--color-story)" strokeWidth="2" />
      </svg>
      <div className="leading-tight">
        <div className="text-[15px] font-semibold">Reelsmith</div>
        <div className="text-[11px] text-faint">Command Center</div>
      </div>
    </div>
  );
}

function AutopilotPill() {
  const q = useQuery({ queryKey: ['autopilot-status'], queryFn: () => api.get('/autopilot/status'), refetchInterval: 20_000 });
  if (!q.data) return null;
  const s = q.data;
  const [tone, label] = s.emergencyStop ? (['bad', 'Emergency stop'] as const)
    : !s.enabled ? (['neutral', 'Autopilot off'] as const)
    : s.paused ? (['warn', 'Paused'] as const)
    : (['good', 'Running'] as const);
  return (
    <NavLink to="/autopilot" className="block rounded-md border border-line px-3 py-2 hover:bg-raised">
      <Status tone={tone}>{label}</Status>
      <div className="mt-0.5 text-[11px] text-faint">{s.dryRun ? 'Dry run: nothing gets posted' : 'Live publishing'}</div>
    </NavLink>
  );
}

export function Layout({ user }: { user: string }) {
  const [channelSel, setChannelSel] = useState<ChannelFilter>(readStoredChannel);
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const qc = useQueryClient();
  useEffect(() => setMenuOpen(false), [location.pathname]);
  const setChannel = (c: ChannelFilter) => {
    setChannelSel(c);
    try {
      localStorage.setItem('rs.channel', c);
    } catch {
      /* per-viewer convenience only */
    }
  };
  const logout = async () => {
    await api.post('/auth/logout').catch(() => undefined);
    qc.clear();
    window.dispatchEvent(new Event('rs:signed-out'));
  };

  const nav = (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV.map(n => (
        <NavLink
          key={n.to}
          to={n.to}
          className={({ isActive }) => cx('rounded-md px-3 py-1.5 text-sm', isActive ? 'bg-raised font-medium text-text' : 'text-muted hover:bg-raised/60 hover:text-text')}
        >
          {n.label}
        </NavLink>
      ))}
    </nav>
  );

  return (
    <ChannelCtx.Provider value={{ channel: channelSel, setChannel }}>
      <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
        <aside className={cx('no-print border-line bg-surface lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:border-r', menuOpen ? 'fixed inset-0 z-40 flex flex-col overflow-y-auto' : 'hidden')}>
          <div className="flex items-center justify-between px-4 py-4">
            <Logo />
            <button className="rounded p-1 text-muted lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">✕</button>
          </div>
          <div className="px-2">{nav}</div>
          <div className="mt-auto space-y-3 p-3">
            <AutopilotPill />
            <div className="flex items-center justify-between px-1 text-xs text-muted">
              <span>Signed in as {user}</span>
              <button onClick={logout} className="hover:text-text">Sign out</button>
            </div>
          </div>
        </aside>

        <div className="min-w-0">
          <div className="no-print sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-ink/90 px-4 py-2.5 backdrop-blur sm:px-6">
            <button className="rounded-md border border-line-strong px-2.5 py-1 text-sm lg:hidden" onClick={() => setMenuOpen(true)}>Menu</button>
            <div className="ml-auto">
              <Segmented
                label="Channel"
                value={channelSel}
                onChange={setChannel}
                options={[
                  { value: 'all', label: 'Both channels' },
                  { value: 'TECH_MEME_CHANNEL', label: 'Tech' },
                  { value: 'STORY_CHANNEL', label: 'Stories' },
                ]}
              />
            </div>
          </div>
          <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
            <Outlet />
          </main>
        </div>
      </div>
    </ChannelCtx.Provider>
  );
}

export function RequireAuth({ children }: { children: (user: string) => ReactNode }) {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api.get<{ user: string }>('/auth/me'), retry: false, staleTime: Infinity });
  const qc = useQueryClient();
  useEffect(() => {
    const onOut = () => qc.setQueryData(['me'], null);
    window.addEventListener('rs:signed-out', onOut);
    return () => window.removeEventListener('rs:signed-out', onOut);
  }, [qc]);
  if (q.isPending) return <div className="p-10 text-sm text-muted">Loading…</div>;
  if (!q.data) return <Login onSignedIn={() => q.refetch()} />;
  return <>{children(q.data.user)}</>;
}
