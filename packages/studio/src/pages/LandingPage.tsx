import { Link } from 'react-router-dom';

export function LandingPage() {
  return (
    <div className="landing">
      <header className="landing-header">
        <div className="landing-brand">FlowForge</div>
        <nav className="landing-nav">
          <Link to="/login">Sign in</Link>
          <Link to="/signup" className="btn-execute landing-cta-sm">
            Get started
          </Link>
        </nav>
      </header>

      <section className="landing-hero">
        <h1>Build and run workflows visually</h1>
        <p className="landing-subtitle">
          Design automation flows with triggers, transforms, and actions. Execute node-by-node
          with live feedback in FlowForge Studio.
        </p>
        <div className="landing-actions">
          <Link to="/signup" className="btn-execute">
            Start building
          </Link>
          <Link to="/login" className="btn-secondary">
            Sign in
          </Link>
        </div>
      </section>

      <section className="landing-features">
        <article className="landing-feature">
          <h3>Visual canvas</h3>
          <p>Drag plugins onto a canvas, connect nodes left-to-right, and auto-layout your flow.</p>
        </article>
        <article className="landing-feature">
          <h3>Execute with confidence</h3>
          <p>Run the full flow or single nodes, inspect outputs, and stop execution anytime.</p>
        </article>
        <article className="landing-feature">
          <h3>Save and publish</h3>
          <p>Draft workflows, publish versions, and manage all your flows from one dashboard.</p>
        </article>
      </section>
    </div>
  );
}
