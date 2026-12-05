import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import MapView from '../components/MapView.jsx';
import { Alert, EmptyState, Spinner, StatusBadge } from '../components/Badges.jsx';
import { api, getToken } from '../lib/api.js';
import { connectSocket, disconnectSocket } from '../lib/socket.js';
import { formatDate, timeAgo } from '../lib/format.js';

const EMPTY_FILTERS = { category: '', status: '', from: '', to: '' };

function Stat({ label, value, note }) {
  return (
    <div className="stat">
      <span className="stat-value">{value ?? '—'}</span>
      <span className="stat-label">{label}</span>
      {note ? <span className="stat-note">{note}</span> : null}
    </div>
  );
}

export default function Home() {
  const [incidents, setIncidents] = useState([]);
  const [categories, setCategories] = useState([]);
  const [stats, setStats] = useState(null);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (filters.category) params.set('category', filters.category);
    if (filters.status) params.set('status', filters.status);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    const value = params.toString();
    return value ? `?${value}` : '';
  }, [filters]);

  const loadIncidents = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api(`/api/incidents${query}`, { auth: false });
      setIncidents(data.incidents);
      setError('');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [query]);

  const loadStats = useCallback(async () => {
    try {
      const data = await api('/api/stats', { auth: false });
      setStats(data);
    } catch {
      /* summary statistics are non-critical */
    }
  }, []);

  useEffect(() => {
    loadIncidents();
  }, [loadIncidents]);

  useEffect(() => {
    api('/api/categories', { auth: false })
      .then((data) => setCategories(data.categories))
      .catch(() => setCategories([]));
    loadStats();
  }, [loadStats]);

  const refreshRef = useRef(() => {});
  refreshRef.current = () => {
    loadIncidents();
    loadStats();
  };

  useEffect(() => {
    const socket = connectSocket(getToken());
    socket.on('connect', () => setLive(true));
    socket.on('disconnect', () => setLive(false));
    socket.on('incident:verified', () => refreshRef.current());
    socket.on('incident:updated', () => refreshRef.current());
    return () => {
      socket.off('incident:verified');
      socket.off('incident:updated');
      disconnectSocket();
    };
  }, []);

  const topCategory = stats?.byCategory?.[0];
  const usedCategories = useMemo(() => {
    const map = new Map();
    for (const incident of incidents) {
      if (incident.category && !map.has(incident.category.slug)) map.set(incident.category.slug, incident.category);
    }
    return [...map.values()];
  }, [incidents]);

  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <>
      <section className="hero">
        <div className="hero-glow" aria-hidden="true" />
        <div className="container hero-inner">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className={`pulse-dot ${live ? 'live' : ''}`} />
              Live incident intelligence for Kano
            </span>
            <h1>
              A safer Kano starts with <span className="accent-text">one report.</span>
            </h1>
            <p>
              Report an incident in minutes, attach evidence, and follow it through verification.
              Verified incidents appear on a live map that residents and security teams can act on.
            </p>
            <div className="hero-actions">
              <Link to="/report" className="btn btn-primary btn-lg">
                Report an incident
              </Link>
              <a href="#map" className="btn btn-ghost btn-lg">
                View the live map
              </a>
            </div>
            <ul className="hero-trust">
              <li>Anonymous reporting</li>
              <li>Secure accounts</li>
              <li>Updates in seconds</li>
            </ul>
          </div>

          <div className="hero-visual" aria-hidden="true">
            <div className="pulse-card">
              <div className="pulse-grid" />
              <span className="map-dot dot-a" />
              <span className="map-dot dot-b" />
              <span className="map-dot dot-c" />
              <span className="map-dot dot-d" />
              <div className="pulse-card-head">
                <span className="live-chip">
                  <span className="pulse-dot live" /> Live map
                </span>
                <span>Kano Metro</span>
              </div>
              <div className="pulse-card-foot">
                <div>
                  <strong>{stats?.total ?? '—'}</strong>
                  <small>Published incidents</small>
                </div>
                <div>
                  <strong>{stats?.last7Days ?? '—'}</strong>
                  <small>Reported this week</small>
                </div>
                <div>
                  <strong>{stats?.resolved ?? '—'}</strong>
                  <small>Resolved</small>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="container">
          <div className="stat-strip">
            <Stat label="Published incidents" value={stats?.total} note="Verified and on the map" />
            <Stat label="Last 7 days" value={stats?.last7Days} note="Newly verified reports" />
            <Stat label="Resolved" value={stats?.resolved} note="Closed after follow-up" />
            <Stat
              label="Most reported"
              value={topCategory?.name || '—'}
              note={topCategory ? `${topCategory.count} incidents` : 'Awaiting data'}
            />
          </div>
        </div>
      </section>

      <section className="section" id="map">
        <div className="container">
          <div className="section-head">
            <div>
              <span className="eyebrow">Public map</span>
              <h2>Verified incidents, mapped live</h2>
              <p>
                Only verified reports are plotted, and locations are generalised to roughly 100
                metres so reporters are not identified.
              </p>
            </div>
            <span className={`live-chip ${live ? 'on' : ''}`}>
              <span className={`pulse-dot ${live ? 'live' : ''}`} />
              {live ? 'Receiving live updates' : 'Connecting…'}
            </span>
          </div>

          <div className="filter-bar">
            <label className="filter-field">
              <span>Category</span>
              <select
                value={filters.category}
                onChange={(event) => setFilters({ ...filters, category: event.target.value })}
              >
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category.slug} value={category.slug}>
                    {category.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="filter-field">
              <span>Status</span>
              <select
                value={filters.status}
                onChange={(event) => setFilters({ ...filters, status: event.target.value })}
              >
                <option value="">All statuses</option>
                <option value="verified">Verified</option>
                <option value="investigating">Investigating</option>
                <option value="resolved">Resolved</option>
              </select>
            </label>
            <label className="filter-field">
              <span>From</span>
              <input
                type="date"
                value={filters.from}
                onChange={(event) => setFilters({ ...filters, from: event.target.value })}
              />
            </label>
            <label className="filter-field">
              <span>To</span>
              <input
                type="date"
                value={filters.to}
                onChange={(event) => setFilters({ ...filters, to: event.target.value })}
              />
            </label>
            <div className="filter-actions">
              <span className="filter-count">{incidents.length} shown</span>
              {hasFilters ? (
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setFilters(EMPTY_FILTERS)}>
                  Reset
                </button>
              ) : null}
            </div>
          </div>

          <div className="map-layout">
            <div className="panel map-panel">
              {error ? (
                <div className="map-fallback">
                  <Alert tone="error" title="The map could not be loaded">
                    {error}
                  </Alert>
                  <button type="button" className="btn btn-ghost" onClick={loadIncidents}>
                    Try again
                  </button>
                </div>
              ) : (
                <MapView incidents={incidents} height={520} />
              )}
              {usedCategories.length > 0 && (
                <div className="map-legend">
                  {usedCategories.map((category) => (
                    <span key={category.slug} className="legend-item">
                      <span className="category-dot" style={{ background: category.color }} />
                      {category.name}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <aside className="panel recent-panel">
              <div className="panel-head">
                <h3>Recent incidents</h3>
                <span className="muted small">{formatDate(new Date())}</span>
              </div>
              {loading ? (
                <Spinner label="Loading incidents…" />
              ) : incidents.length === 0 ? (
                <EmptyState title="No incidents match these filters">
                  Try widening the date range, or report an incident you have witnessed.
                </EmptyState>
              ) : (
                <ul className="incident-list">
                  {incidents.slice(0, 8).map((incident) => (
                    <li key={incident.id}>
                      <span className="category-dot" style={{ background: incident.category.color }} />
                      <div className="incident-list-body">
                        <strong>{incident.title}</strong>
                        <span className="muted small">
                          {incident.category.name} · {incident.area}
                        </span>
                        <span className="muted tiny">
                          {timeAgo(incident.occurredAt)} · {formatDate(incident.occurredAt)}
                        </span>
                      </div>
                      <StatusBadge status={incident.status} />
                    </li>
                  ))}
                </ul>
              )}
              <Link to="/report" className="panel-foot-link">
                Witnessed something? Report it now →
              </Link>
            </aside>
          </div>
        </div>
      </section>

      <section className="section section-alt">
        <div className="container">
          <div className="section-head center">
            <div>
              <span className="eyebrow">How it works</span>
              <h2>From report to response</h2>
            </div>
          </div>
          <div className="steps-grid">
            <article className="step-card">
              <span className="step-number">01</span>
              <h3>Report in minutes</h3>
              <p>
                Choose a category, describe what happened, drop a pin on the map and attach photos
                or a short video. Report anonymously if you prefer.
              </p>
            </article>
            <article className="step-card">
              <span className="step-number">02</span>
              <h3>Verified by the security team</h3>
              <p>
                Every report enters a moderation queue. An administrator reviews the details and
                evidence before anything is published.
              </p>
            </article>
            <article className="step-card">
              <span className="step-number">03</span>
              <h3>Track it on the live map</h3>
              <p>
                Verified incidents appear immediately on the public map and update in real time as
                they move to investigating or resolved.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="container">
        <div className="cta-band">
          <div>
            <span className="eyebrow">Community safety</span>
            <h2>Your report helps protect your neighbourhood</h2>
            <p>
              Crime clusters in small places. Every verified report sharpens the picture and helps
              security teams put resources where they are needed most.
            </p>
          </div>
          <div className="cta-actions">
            <Link to="/report" className="btn btn-primary btn-lg">
              Report an incident
            </Link>
            <Link to="/track" className="btn btn-ghost btn-lg">
              Track a report
            </Link>
          </div>
        </div>
        <p className="emergency-note">
          <strong>Emergency?</strong> Call 112 immediately. KanoWatch is a reporting and monitoring
          platform and does not dispatch emergency responders.
        </p>
      </section>
    </>
  );
}
