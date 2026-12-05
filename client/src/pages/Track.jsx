import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Alert, Spinner, StatusBadge } from '../components/Badges.jsx';
import { api } from '../lib/api.js';
import { formatDate, formatDateTime, statusInfo } from '../lib/format.js';

export default function Track() {
  const [searchParams] = useSearchParams();
  const [code, setCode] = useState(searchParams.get('code') || '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function lookup(value) {
    const trimmed = value.trim().toUpperCase();
    if (!trimmed) {
      setError('Enter the tracking code you received when you submitted the report.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await api(`/api/incidents/track/${encodeURIComponent(trimmed)}`, { auth: false });
      setResult(data);
      setCode(trimmed);
    } catch (requestError) {
      setResult(null);
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = searchParams.get('code');
    if (initial) lookup(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleSubmit(event) {
    event.preventDefault();
    lookup(code);
  }

  return (
    <div className="container narrow section">
      <div className="page-head">
        <div>
          <span className="eyebrow">Status tracking</span>
          <h1>Track a report</h1>
          <p className="muted">
            Enter the tracking code issued when the report was submitted. No account is needed.
          </p>
        </div>
      </div>

      <form className="panel track-form" onSubmit={handleSubmit}>
        <label className="field">
          <span>Tracking code</span>
          <div className="inline-input">
            <input
              type="text"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              placeholder="KN7F2M9QX"
              maxLength={12}
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? 'Checking…' : 'Check status'}
            </button>
          </div>
        </label>
        <p className="field-hint">
          Codes start with KN and contain 10 characters. They are case-insensitive.
        </p>
      </form>

      {loading ? <Spinner label="Looking up your report…" /> : null}

      {error ? (
        <Alert tone="error" title="Report not found">
          {error}{' '}
          <Link to="/report">Submit a new report</Link> if you have not received a code.
        </Alert>
      ) : null}

      {result ? (
        <div className="panel track-result">
          <div className="track-head">
            <div>
              <span className="eyebrow">{result.incident.trackingCode}</span>
              <h2>{result.incident.title}</h2>
              <p className="muted small">
                {result.incident.category.name} · {result.incident.area} ·{' '}
                {formatDate(result.incident.occurredAt)}
              </p>
            </div>
            <StatusBadge status={result.incident.status} />
          </div>

          <p className="track-summary">{statusInfo(result.incident.status).description}</p>

          {result.incident.rejectionReason ? (
            <Alert tone="warning" title="Reason for rejection">
              {result.incident.rejectionReason}
            </Alert>
          ) : null}

          <dl className="detail-grid">
            <div>
              <dt>Submitted</dt>
              <dd>{formatDateTime(result.incident.createdAt)}</dd>
            </div>
            <div>
              <dt>Last update</dt>
              <dd>{formatDateTime(result.incident.updatedAt)}</dd>
            </div>
            <div>
              <dt>Occurred</dt>
              <dd>{formatDateTime(result.incident.occurredAt)}</dd>
            </div>
            <div>
              <dt>Reported as</dt>
              <dd>{result.incident.anonymous ? 'Anonymous' : 'Named account'}</dd>
            </div>
          </dl>

          <h3 className="subheading">Status history</h3>
          <ol className="timeline">
            {result.history.map((entry, index) => (
              <li key={`${entry.created_at}-${index}`}>
                <span className={`timeline-dot status-${entry.new_status}`} aria-hidden="true" />
                <div>
                  <strong>{statusInfo(entry.new_status).label}</strong>
                  <span className="muted small">{formatDateTime(entry.created_at)}</span>
                  {entry.note ? <p className="small">{entry.note}</p> : null}
                  {entry.officer ? (
                    <span className="muted tiny">Recorded by {entry.officer}</span>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>

          <p className="muted small">
            Exact coordinates and evidence are visible only to administrators. Public map locations
            are generalised to protect reporters.
          </p>
        </div>
      ) : null}
    </div>
  );
}
