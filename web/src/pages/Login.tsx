import { FormEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Button, Field, inputCls } from '../components/ui';

export function Login({ onSignedIn }: { onSignedIn: () => void }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const qc = useQueryClient();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api.post<{ user: string }>('/auth/login', { username, password });
      qc.setQueryData(['me'], r);
      onSignedIn();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-lg border border-line bg-surface p-6">
        <h1 className="text-xl font-semibold">Sign in to Reelsmith</h1>
        <p className="mt-1 text-sm text-muted">Command Center for @officeseghartak97 and @kahanikiduniya58.</p>
        <div className="mt-6 space-y-4">
          <Field label="Username">
            <input className={inputCls} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required />
          </Field>
          <Field label="Password">
            <input className={inputCls} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required autoFocus />
          </Field>
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-bad">{error}</p>}
        <Button kind="primary" type="submit" busy={busy} className="mt-6 w-full">Sign in</Button>
      </form>
    </div>
  );
}
