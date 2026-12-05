import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Alert } from '../components/Badges.jsx';
import { useAuth } from '../lib/auth.jsx';

const DEMO = [
  { label: 'Administrator', email: 'admin@kanowatch.ng', password: 'Admin@1234' },
  { label: 'Security officer', email: 'officer@kanowatch.ng', password: 'Officer@1234' },
  { label: 'Citizen', email: 'citizen@kanowatch.ng', password: 'Citizen@1234' },
];

export default function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await login(email, password);
      const target = location.state?.from || (user.role === 'admin' ? '/admin' : '/my');
      navigate(target, { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <div className="auth-brand">
        <span className="eyebrow">KanoWatch</span>
        <h1>Welcome back</h1>
        <p>
          Sign in to track your reports, receive status notifications, or review incidents in the
          monitoring dashboard.
        </p>
        <ul className="auth-points">
          <li>Role-based access for citizens and security personnel</li>
          <li>Evidence and exact locations restricted to administrators</li>
          <li>Every status change recorded in an audit trail</li>
        </ul>
        <p className="auth-note">
          Not registered yet?{' '}
          <Link to="/register">Create a citizen account</Link>. You can also{' '}
          <Link to="/report">report an incident without an account</Link>.
        </p>
      </div>

      <div className="auth-card panel">
        <h2>Sign in</h2>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <form onSubmit={handleSubmit}>
          <label className="field">
            <span>Email address</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <div className="demo-accounts">
          <span className="muted small">Demo accounts for evaluation</span>
          {DEMO.map((account) => (
            <button
              key={account.email}
              type="button"
              className="demo-account"
              onClick={() => {
                setEmail(account.email);
                setPassword(account.password);
                setError('');
              }}
            >
              <span>{account.label}</span>
              <small>{account.email}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
