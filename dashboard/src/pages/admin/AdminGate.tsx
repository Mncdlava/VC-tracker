import { useState, type FormEvent } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../lib/auth.tsx';
import { useLang } from '../../lib/i18n.tsx';
import { ErrorBox, Field } from '../../components/bits.tsx';

/**
 * Wraps every /admin page: shows the sign-in card when logged out, the
 * "no access" card for a non-admin account, and the page otherwise.
 * This only hides screens: the database itself refuses admin data to
 * anyone who is not the admin.
 */
export default function AdminGate() {
  const { ready, session, isAdmin } = useAuth();
  if (!ready) return <main className="center-page" />;
  if (!session) return <Login />;
  if (!isAdmin) return <NoAccess />;
  return <Outlet />;
}

function Login() {
  const { L } = useLang();
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(await signIn(email, password));
    setBusy(false);
  };

  return (
    <main className="center-page">
      <form className="card login-card" onSubmit={submit}>
        <div>
          <h1>{L.loginTitle}</h1>
          <p>{L.loginSub}</p>
        </div>
        <Field label={L.email}>
          <input className="input" type="email" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} autoComplete="username" required />
        </Field>
        <Field label={L.password}>
          <input className="input" type="password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} autoComplete="current-password" required />
        </Field>
        <ErrorBox error={error} style={{ fontSize: 12, padding: '9px 12px' }} />
        <button type="submit" className="btn btn-primary" style={{ fontSize: 13, padding: 12 }} disabled={busy}>
          {busy ? L.signingIn : L.signIn}
        </button>
      </form>
    </main>
  );
}

function NoAccess() {
  const { L } = useLang();
  const { session, signOut } = useAuth();
  return (
    <main className="center-page">
      <div className="card" style={{ width: '100%', maxWidth: 400, padding: 32, display: 'flex', flexDirection: 'column', gap: 14, textAlign: 'center' }}>
        <h1 style={{ font: '600 24px var(--sans)' }}>{L.noAccessTitle}</h1>
        <p style={{ font: '400 13px/1.55 var(--sans)', color: 'var(--muted)' }}>
          {L.noAccessSub} <span style={{ color: 'var(--text-2)' }}>{session?.user.email}</span>
        </p>
        <button className="btn btn-outline" style={{ alignSelf: 'center', marginTop: 6, color: 'var(--accent)' }} onClick={() => signOut()}>{L.logout}</button>
      </div>
    </main>
  );
}
