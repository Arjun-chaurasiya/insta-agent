import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import { Layout, RequireAuth } from './components/Layout';
import { ToastProvider } from './components/ui';
import { Overview } from './pages/Overview';
import { Trends, TrendDetail } from './pages/Trends';
import { Studio, JobDetail } from './pages/Studio';
import { Drafts } from './pages/Drafts';
import { Published } from './pages/Published';
import { Calendar } from './pages/Calendar';
import { Reports } from './pages/Reports';
import { Autopilot } from './pages/Autopilot';
import { Activity } from './pages/Activity';
import { Settings } from './pages/Settings';

// Charts library is the bulk of the bundle; only the analytics page needs it
const Analytics = lazy(() => import('./pages/Analytics').then(m => ({ default: m.Analytics })));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      refetchOnWindowFocus: true,
      retry: (count, err: any) => err?.status !== 401 && err?.status !== 404 && count < 2,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <RequireAuth>
            {user => (
              <Routes>
                <Route element={<Layout user={user} />}>
                  <Route path="/" element={<Navigate to="/dashboard" replace />} />
                  <Route path="/dashboard" element={<Overview />} />
                  <Route path="/trends" element={<Trends />} />
                  <Route path="/trends/:id" element={<TrendDetail />} />
                  <Route path="/studio" element={<Studio />} />
                  <Route path="/studio/jobs/:id" element={<JobDetail />} />
                  <Route path="/drafts" element={<Drafts />} />
                  <Route path="/drafts/:id" element={<JobDetail />} />
                  <Route path="/published" element={<Published />} />
                  <Route path="/published/:id" element={<JobDetail />} />
                  <Route path="/calendar" element={<Calendar />} />
                  <Route path="/analytics" element={<Suspense fallback={<p className="text-sm text-muted">Loading charts…</p>}><Analytics /></Suspense>} />
                  <Route path="/reports" element={<Reports />} />
                  <Route path="/autopilot" element={<Autopilot />} />
                  <Route path="/activity" element={<Activity />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="*" element={<p className="text-muted">That page doesn’t exist.</p>} />
                </Route>
              </Routes>
            )}
          </RequireAuth>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>
);
