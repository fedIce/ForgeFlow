import { CredentialsPanel } from '../components/dashboard/CredentialsPanel';

export function CredentialsPage() {
  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <h1>Credentials</h1>
        <p className="muted">
          Store OAuth and API credentials once, then reuse them on workflow nodes.
        </p>
      </header>
      <CredentialsPanel />
    </div>
  );
}
