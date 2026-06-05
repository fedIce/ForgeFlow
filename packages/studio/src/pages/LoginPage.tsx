import { FormEvent, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function LoginPage() {
  const { login, oauthUrl } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const redirect = params.get('redirect') ?? '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(email, password);
      navigate(redirect);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1>Sign in</h1>
        <p className="muted">Welcome back to FlowForge Studio</p>
        {params.get('error') && <p className="auth-error">OAuth sign-in failed. Try again.</p>}
        {error && <p className="auth-error">{error}</p>}
        <form onSubmit={(e) => void onSubmit(e)} className="auth-form">
          <label className="form-field">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="form-field">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </label>
          <button type="submit" className="btn-execute btn-execute-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="auth-oauth">
          <a className="btn-secondary btn-execute-block" href={oauthUrl('google')}>
            Continue with Google
          </a>
          <a className="btn-secondary btn-execute-block" href={oauthUrl('github')}>
            Continue with GitHub
          </a>
        </div>
        <p className="auth-footer muted">
          No account? <Link to="/signup">Create one</Link>
        </p>
      </div>
    </div>
  );
}
