import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function AppShell() {
  const { user } = useAuth();

  return (
    <div className="app-shell">
      <aside className="app-shell-sidebar">
        <div className="app-shell-brand">FlowForge</div>
        <nav className="app-shell-nav">
          <NavLink to="/dashboard" end className={({ isActive }) => (isActive ? 'active' : '')}>
            Workflows
          </NavLink>
          <NavLink to="/dashboard/credentials" className={({ isActive }) => (isActive ? 'active' : '')}>
            Credentials
          </NavLink>
          <NavLink to="/profile" className={({ isActive }) => (isActive ? 'active' : '')}>
            Profile
          </NavLink>
        </nav>
        <div className="app-shell-user">
          <span className="app-shell-user-name">{user?.displayName ?? user?.email}</span>
          <span className="app-shell-user-email muted">{user?.email}</span>
        </div>
      </aside>
      <main className="app-shell-main">
        <Outlet />
      </main>
    </div>
  );
}
