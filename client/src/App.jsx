import { useEffect, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import Home from './pages/Home.jsx';
import Report from './pages/Report.jsx';
import Track from './pages/Track.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import MyReports from './pages/MyReports.jsx';
import AdminDashboard from './pages/AdminDashboard.jsx';
import AdminUsers from './pages/AdminUsers.jsx';
import NotFound from './pages/NotFound.jsx';
import { Spinner } from './components/Badges.jsx';

function Logo() {
  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#111b2e" />
      <path d="M32 10 50 17v14c0 11-7.6 19.4-18 23-10.4-3.6-18-12-18-23V17l18-7Z" fill="#f5a524" />
      <path d="M32 17.5 44 22v9c0 7.6-5 13.6-12 16.6-7-3-12-9-12-16.6v-9l12-4.5Z" fill="#0b1220" />
      <circle cx="32" cy="30" r="4" fill="#f5a524" />
      <path d="M32 34v8" stroke="#f5a524" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      const timer = window.setTimeout(() => {
        const target = document.querySelector(hash);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    return undefined;
  }, [pathname, hash]);
  return null;
}

function Header() {
  const { user, loading, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link to="/" className="brand" aria-label="KanoWatch home">
          <Logo />
          <span className="brand-text">
            <strong>KanoWatch</strong>
            <small>Crime reporting &amp; monitoring</small>
          </span>
        </Link>

        <button
          type="button"
          className={`nav-toggle ${open ? 'open' : ''}`}
          aria-label="Toggle navigation"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <span />
          <span />
          <span />
        </button>

        <div className={`header-collapse ${open ? 'open' : ''}`}>
          <nav className="nav-links" aria-label="Primary">
            <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
              Home
            </NavLink>
            <a href="/#map">Live map</a>
            <NavLink to="/report" className={({ isActive }) => (isActive ? 'active' : '')}>
              Report
            </NavLink>
            <NavLink to="/track" className={({ isActive }) => (isActive ? 'active' : '')}>
              Track a report
            </NavLink>
            {user && (
              <NavLink to="/my" className={({ isActive }) => (isActive ? 'active' : '')}>
                My reports
              </NavLink>
            )}
            {user?.role === 'admin' && (
              <>
                <NavLink to="/admin" className={({ isActive }) => (isActive ? 'active' : '')}>
                  Dashboard
                </NavLink>
                <NavLink to="/admin/users" className={({ isActive }) => (isActive ? 'active' : '')}>
                  Manage
                </NavLink>
              </>
            )}
          </nav>

          <div className="nav-account">
            {loading ? (
              <Spinner label="" small />
            ) : user ? (
              <>
                <span className="avatar" title={user.email}>
                  {user.fullName
                    .split(' ')
                    .map((part) => part[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()}
                </span>
                <span className="account-name">{user.fullName.split(' ')[0]}</span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm">
                  Sign in
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div>
          <Link to="/" className="brand footer-brand">
            <Logo />
            <span className="brand-text">
              <strong>KanoWatch</strong>
              <small>Crime reporting &amp; monitoring</small>
            </span>
          </Link>
          <p className="muted">
            A web-based crime reporting and monitoring platform with real-time incident mapping,
            built for the Kano Metropolitan Area.
          </p>
        </div>
        <div>
          <h4>Citizens</h4>
          <Link to="/report">Report an incident</Link>
          <Link to="/track">Track a report</Link>
          <Link to="/#map">Live incident map</Link>
          <Link to="/register">Create an account</Link>
        </div>
        <div>
          <h4>Security personnel</h4>
          <Link to="/login">Administrator sign in</Link>
          <Link to="/admin">Monitoring dashboard</Link>
          <Link to="/admin/users">Users &amp; categories</Link>
        </div>
        <div>
          <h4>Emergency</h4>
          <p className="emergency-number">112</p>
          <p className="muted small">
            For incidents that need an immediate response, call the emergency services. KanoWatch
            complements, and does not replace, emergency dispatch.
          </p>
        </div>
      </div>
      <div className="container footer-bottom">
        <span>© {new Date().getFullYear()} KanoWatch · Prototype for academic evaluation</span>
        <span>Incident locations on the public map are generalised to protect reporters.</span>
      </div>
    </footer>
  );
}

function RequireAuth({ admin = false, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="page-loader">
        <Spinner label="Checking your session…" />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  if (admin && user.role !== 'admin') {
    return (
      <div className="container narrow section">
        <div className="panel empty-state">
          <h2>Administrator access required</h2>
          <p className="muted">
            This area is restricted to security personnel. Sign in with an administrator account to
            continue.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to the public site
          </Link>
        </div>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <div className="app-shell">
      <ScrollToTop />
      <Header />
      <main className="app-main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/report" element={<Report />} />
          <Route path="/track" element={<Track />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route
            path="/my"
            element={
              <RequireAuth>
                <MyReports />
              </RequireAuth>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireAuth admin>
                <AdminDashboard />
              </RequireAuth>
            }
          />
          <Route
            path="/admin/users"
            element={
              <RequireAuth admin>
                <AdminUsers />
              </RequireAuth>
            }
          />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
      <Footer />
    </div>
  );
}
