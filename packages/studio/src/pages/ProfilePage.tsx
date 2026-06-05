import { FormEvent, useState } from 'react';
import { useAuth } from '../context/AuthContext';

export function ProfilePage() {
  const { user, updateProfile, logout } = useAuth();
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onSave = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      await updateProfile(displayName);
      setMessage('Profile updated');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!user) return null;

  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <h1>Profile</h1>
        <p className="muted">Manage your account settings</p>
      </header>

      <div className="profile-card">
        <dl className="profile-meta">
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Role</dt>
          <dd>{user.role}</dd>
          {(user.oauthProviders?.length ?? 0) > 0 && (
            <>
              <dt>Connected accounts</dt>
              <dd>{user.oauthProviders?.join(', ')}</dd>
            </>
          )}
        </dl>

        <form onSubmit={(e) => void onSave(e)} className="auth-form">
          <label className="form-field">
            Display name
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
          </label>
          {message && <p className="profile-message">{message}</p>}
          <button type="submit" className="btn-execute" disabled={busy}>
            {busy ? 'Saving…' : 'Save profile'}
          </button>
        </form>

        <button type="button" className="btn-danger profile-logout" onClick={() => void logout()}>
          Sign out
        </button>
      </div>
    </div>
  );
}
