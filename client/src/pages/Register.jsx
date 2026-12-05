import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Alert } from '../components/Badges.jsx';
import { useAuth } from '../lib/auth.jsx';

export default function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (form.password !== form.confirm) {
      setError('The two passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      await register({
        full_name: form.full_name,
        email: form.email,
        phone: form.phone || undefined,
        password: form.password,
      });
      navigate(location.state?.from || '/my', { replace: true });
    } catch (requestError) {
      const details = requestError.details?.map((detail) => detail.message).join(' ');
      setError(details || requestError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-layout">
      <div className="auth-brand">
        <span className="eyebrow">Citizen account</span>
        <h1>Report faster, follow every update</h1>
        <p>
          An account lets you keep all your reports in one place and notifies you whenever an
          administrator verifies, rejects or resolves a report you submitted.
        </p>
        <ul className="auth-points">
          <li>Free and takes less than a minute</li>
          <li>Anonymous reporting is still available</li>
          <li>Your identity is never shown on the public map</li>
        </ul>
        <p className="auth-note">
          Already registered? <Link to="/login">Sign in</Link>. Prefer not to register?{' '}
          <Link to="/report">Submit an anonymous report</Link>.
        </p>
      </div>

      <div className="auth-card panel">
        <h2>Create your account</h2>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <form onSubmit={handleSubmit}>
          <label className="field">
            <span>Full name</span>
            <input
              type="text"
              value={form.full_name}
              onChange={(event) => update('full_name', event.target.value)}
              autoComplete="name"
              required
              minLength={2}
              maxLength={100}
            />
          </label>
          <label className="field">
            <span>Email address</span>
            <input
              type="email"
              value={form.email}
              onChange={(event) => update('email', event.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <label className="field">
            <span>Phone number (optional)</span>
            <input
              type="tel"
              value={form.phone}
              onChange={(event) => update('phone', event.target.value)}
              autoComplete="tel"
              maxLength={20}
              placeholder="+234…"
            />
          </label>
          <div className="field-grid">
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                value={form.password}
                onChange={(event) => update('password', event.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
              />
              <small className="field-hint">At least 8 characters, with a letter and a number.</small>
            </label>
            <label className="field">
              <span>Confirm password</span>
              <input
                type="password"
                value={form.confirm}
                onChange={(event) => update('confirm', event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>
          </div>
          <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="muted tiny">
          Your details are used only to authenticate you and to deliver status notifications, in
          line with the Nigeria Data Protection Act.
        </p>
      </div>
    </div>
  );
}
