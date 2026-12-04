import { useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { ADMIN_ROLES, type AdminRole } from '@jcc/shared';
import { useAuth } from './auth/AuthContext';
import { parseInvitationToken } from './auth/config';
import type { CreatedInvitation } from './auth/types';
import { useT } from './i18n';

function ErrorText({ error }: { error: string | null }) {
  const t = useT();
  return error ? <p role="alert" className="error">{t('common.error')} {error}</p> : null;
}

export function LoginPage() {
  const t = useT();
  const { adapter, session, refresh } = useAuth();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  if (session) return <Navigate to={from} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await adapter.signIn(email, password);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="card narrow">
      <h1>{t('login.title')}</h1>
      <form onSubmit={submit}>
        <label>
          {t('login.email')}
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t('login.password')}
          <input type="password" autoComplete="current-password" required={adapter.mode === 'supabase'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>{t('login.submit')}</button>
      </form>
      <ErrorText error={error} />
      <p className="muted">{t('login.noSignup')}</p>
    </main>
  );
}

export function InvitationPage() {
  const t = useT();
  const { adapter, session, refresh } = useAuth();
  const [token] = useState(() => parseInvitationToken(window.location.hash));
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function accept() {
    if (!token) return;
    setError(null);
    try {
      await adapter.acceptInvitation(token);
      // Le jeton ne doit pas rester dans l'historique du navigateur.
      history.replaceState(null, '', window.location.pathname);
      setDone(true);
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="card narrow">
      <h1>{t('invite.title')}</h1>
      {!token && <p role="alert">{t('invite.invalid')}</p>}
      {token && !session && <p>{t('invite.signInFirst')}</p>}
      {token && session && !done && <button onClick={accept}>{t('invite.accept')}</button>}
      {done && <p role="status">{t('invite.done')}</p>}
      <ErrorText error={error} />
    </main>
  );
}

export function DashboardPage() {
  const t = useT();
  const { session } = useAuth();
  return (
    <main className="card">
      <h1>{t('dashboard.title')}</h1>
      <p>
        {t('dashboard.role')} : <strong>{session?.role ? t(`role.${session.role}`) : '—'}</strong>
      </p>
      <p className="muted">{t('dashboard.body')}</p>
    </main>
  );
}

export function AdminsPage() {
  const t = useT();
  const { adapter } = useAuth();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AdminRole>('moderator');
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreated(null);
    try {
      setCreated(await adapter.createInvitation(email, role));
      setEmail('');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const link = created ? `${window.location.origin}/invitation#token=${created.token}` : '';

  return (
    <main className="card">
      <h1>{t('admins.title')}</h1>
      <h2>{t('admins.invite')}</h2>
      <form onSubmit={submit} className="row">
        <label>
          {t('login.email')}
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          {t('admins.role')}
          <select value={role} onChange={(e) => setRole(e.target.value as AdminRole)}>
            {ADMIN_ROLES.map((r) => (
              <option key={r} value={r}>{t(`role.${r}`)}</option>
            ))}
          </select>
        </label>
        <button type="submit">{t('admins.send')}</button>
      </form>
      <ErrorText error={error} />
      {created && (
        <div role="status" className="notice">
          <p>{t('admins.created')}</p>
          <code className="token">{link}</code>
          <p className="muted">{t('admins.expires')} {new Date(created.expiresAt).toLocaleString()}</p>
        </div>
      )}
    </main>
  );
}

export function ModerationPage() {
  const t = useT();
  return (
    <main className="card">
      <h1>{t('moderation.title')}</h1>
      <p className="muted">{t('moderation.body')}</p>
    </main>
  );
}

export function ForbiddenPage() {
  const t = useT();
  return (
    <main className="card narrow">
      <h1>{t('forbidden.title')}</h1>
      <p>{t('forbidden.body')}</p>
    </main>
  );
}

export function ConfigErrorPage({ reason }: { reason: string }) {
  const t = useT();
  return (
    <main className="card narrow">
      <h1>{t('config.title')}</h1>
      <p>{t('config.body')}</p>
      <p className="error">{reason}</p>
    </main>
  );
}
