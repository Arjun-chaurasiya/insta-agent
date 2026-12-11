import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { UseQueryResult } from '@tanstack/react-query';
import { channel, Tone } from '../lib/format';

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

// ---- Buttons ----
type ButtonKind = 'primary' | 'secondary' | 'ghost' | 'danger';
const BUTTON: Record<ButtonKind, string> = {
  primary: 'bg-text text-ink hover:bg-white',
  secondary: 'border border-line-strong text-text hover:bg-raised',
  ghost: 'text-muted hover:text-text hover:bg-raised',
  danger: 'border border-bad/60 text-bad hover:bg-bad/10',
};

export function Button({ kind = 'secondary', busy, className, children, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { kind?: ButtonKind; busy?: boolean }) {
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={cx('inline-flex items-center justify-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50', BUTTON[kind], className)}
    >
      {busy && <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />}
      {children}
    </button>
  );
}

// ---- Surfaces ----
export function Panel({ title, actions, children, className, pad = true }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; pad?: boolean }) {
  return (
    <section className={cx('rounded-lg border border-line bg-surface print-plain', className)}>
      {(title || actions) && (
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <h2 className="text-sm font-semibold text-text">{title}</h2>
          {actions && <div className="flex items-center gap-2 no-print">{actions}</div>}
        </header>
      )}
      <div className={pad ? 'p-4' : ''}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 max-w-[70ch] text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

// ---- Status ----
const TONE: Record<Tone, string> = {
  good: 'text-good',
  warn: 'text-warn',
  bad: 'text-bad',
  info: 'text-info',
  neutral: 'text-muted',
  live: 'text-tech',
};
const TONE_ICON: Record<Tone, string> = { good: '●', warn: '▲', bad: '■', info: '◆', neutral: '○', live: '●' };

/** State is never colour alone: each tone has its own glyph next to the text label. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 text-xs font-medium', TONE[tone])}>
      <span aria-hidden className={cx('inline-block text-[9px] leading-none', tone === 'live' && 'live-dot rounded-full')}>{TONE_ICON[tone]}</span>
      <span className="text-text/90">{children}</span>
    </span>
  );
}

export function ChannelTag({ id, compact }: { id: string; compact?: boolean }) {
  const c = channel(id);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className="h-2 w-2 rounded-sm" style={{ background: c.color }} aria-hidden />
      {compact ? c.short : c.handle}
    </span>
  );
}

export function ScoreBadge({ score, verified }: { score: number | null | undefined; verified?: boolean }) {
  if (score === null || score === undefined) return <span className="text-xs text-faint">Not scored</span>;
  return (
    <span className="inline-flex items-baseline gap-1" title={verified ? 'Based on platform-reported metrics' : 'Platform metrics unavailable: score leans on AI judgement'}>
      <span className="text-lg font-semibold leading-none">{Math.round(score)}</span>
      <span className="text-[11px] text-faint">{verified ? '/100' : '/100 est.'}</span>
    </span>
  );
}

// ---- States ----
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-line px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-[60ch] text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : 'Something went wrong.';
  return (
    <div role="alert" className="rounded-lg border border-bad/40 bg-bad/5 px-5 py-4">
      <p className="text-sm font-medium text-text">Couldn’t load this</p>
      <p className="mt-1 text-sm text-muted">{msg}</p>
      {onRetry && <Button className="mt-3" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** Renders loading / error / content for a query so no page is ever blank. */
export function Loaded<T>({ q, skeleton, children }: { q: UseQueryResult<T>; skeleton?: ReactNode; children: (data: T) => ReactNode }) {
  if (q.isPending) return <>{skeleton ?? <Skeleton className="h-40 w-full" />}</>;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <>{children(q.data as T)}</>;
}

// ---- Stat ----
export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted">{label}</div>
      <div className={cx('mt-1 text-2xl font-semibold leading-tight', tone && TONE[tone])}>{value}</div>
      {hint && <div className="mt-0.5 truncate text-xs text-faint">{hint}</div>}
    </div>
  );
}

// ---- Toasts ----
interface Toast { id: number; text: string; tone: 'good' | 'bad' }
const ToastCtx = createContext<(text: string, tone?: 'good' | 'bad') => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: 'good' | 'bad' = 'good') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, text, tone }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), tone === 'bad' ? 8000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-50 flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={cx('rounded-md border bg-raised px-4 py-3 text-sm shadow-lg', t.tone === 'bad' ? 'border-bad/50' : 'border-good/40')}>
            <Status tone={t.tone}>{t.text}</Status>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---- Dialog ----
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={e => e.target === ref.current && onClose()}
      className={cx('m-auto w-[calc(100vw-2rem)] rounded-lg border border-line bg-surface p-0 text-text', wide ? 'max-w-5xl' : 'max-w-md')}
    >
      {open && (
        <div>
          <header className="flex items-center justify-between border-b border-line px-5 py-3">
            <h2 className="font-semibold">{title}</h2>
            <button onClick={onClose} className="rounded p-1 text-muted hover:text-text" aria-label="Close">✕</button>
          </header>
          <div className="p-5">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/** Confirmation for anything that costs money, posts publicly or stops the system. */
export function Confirm({ open, title, body, confirmLabel, danger, busy, onConfirm, onClose }: {
  open: boolean; title: string; body: ReactNode; confirmLabel: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div className="text-sm text-muted">{body}</div>
      <div className="mt-5 flex justify-end gap-2">
        <Button kind="ghost" onClick={onClose}>Cancel</Button>
        <Button kind={danger ? 'danger' : 'primary'} busy={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </Dialog>
  );
}

// ---- Form controls ----
export const inputCls = 'w-full rounded-md border border-line-strong bg-ink px-3 py-1.5 text-sm text-text placeholder:text-faint focus:border-tech focus:outline-none';

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-line-strong p-0.5">
      {options.map(o => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx('rounded px-2.5 py-1 text-xs font-medium', value === o.value ? 'bg-raised text-text' : 'text-muted hover:text-text')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Pager({ offset, limit, total, onChange }: { offset: number; limit: number; total: number; onChange: (o: number) => void }) {
  if (total <= limit) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-muted">
      <span>{offset + 1}–{Math.min(offset + limit, total)} of {total}</span>
      <div className="flex gap-2">
        <Button kind="ghost" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</Button>
        <Button kind="ghost" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>Next</Button>
      </div>
    </div>
  );
}
