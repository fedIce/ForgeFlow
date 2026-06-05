import { WorkflowsPanel } from '../components/dashboard/WorkflowsPanel';

export function WorkflowsDashboardPage() {
  return (
    <div className="dashboard-page">
      <header className="dashboard-header">
        <h1>Dashboard</h1>
        <p className="muted">Create, open, and manage your automation workflows</p>
      </header>
      <WorkflowsPanel />
    </div>
  );
}
