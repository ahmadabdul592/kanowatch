import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import MapView, { KANO_CENTER } from '../components/MapView.jsx';
import { BarList, TrendChart } from '../components/Charts.jsx';
import AuthedMedia from '../components/AuthedMedia.jsx';
import { Alert, EmptyState, Spinner, StatusBadge } from '../components/Badges.jsx';
import { api, getToken } from '../lib/api.js';
import { connectSocket, disconnectSocket } from '../lib/socket.js';
import { formatDateTime, statusInfo, timeAgo } from '../lib/format.js';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'pending', label: 'Pending' },
  { key: 'verified', label: 'Verified' },
  { key: 'investigating', label: 'Investigating' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'rejected', label: 'Rejected' },
];

const NEXT_ACTIONS = {
  pending: [
    { status: 'verified', label: 'Verify & publish', tone: 'success' },
    { status: 'rejected', label: 'Reject report', tone: 'danger' },
  ],
  verified: [
    { status: 'investigating', label: 'Mark investigating', tone: 'primary' },
    { status: 'resolved', label: 'Mark resolved', tone: 'success' },
  ],
  investigating: [{ status: 'resolved', label: 'Mark resolved', tone: 'success' }],
  resolved: [],
  rejected: [],
};

function StatCard({ label, value, tone = '', note }) {
  return (
    <div className={`stat-card ${tone}`}>
      <span className="stat-label">{label}</span>
      <strong className="stat-value">{value ?? '—'}</strong>
      {note ? <span className="stat-note">{note}</span> : null}
    </div>
  );
}

function useDebounced(value, delay = 350) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function IncidentDetail({ incident, onClose, onStatusChange, busy, actionError, centerMap }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    function onKey(event) {
      if (event.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const actions = NEXT_ACTIONS[incident.status] || [];
  const publicVisible = ['verified', 'investigating', 'resolved'].includes(incident.status);

  async function submitAction(status) {
    if (status === 'rejected' && reason.trim().length < 5) return;
    await onStatusChange(status, {
      reason: status === 'rejected' ? reason.trim() : undefined,
      note: note.trim() || undefined,
    });
    setRejecting(false);
    setReason('');
    setNote('');
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Incident ${incident.trackingCode}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <header className="modal-head">
          <div>
            <span className="eyebrow">{incident.trackingCode}</span>
            <h2>{incident.title}</h2>
            <div className="detail-chips">
              <StatusBadge status={incident.status} />
              <span className="category-chip">
                <span className="category-dot" style={{ background: incident.category.color }} />
                {incident.category.name}
              </span>
              {publicVisible ? <span className="chip">On public map</span> : <span className="chip">Not published</span>}
            </div>
          </div>
          <button type="button" className="icon-button modal-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="modal-body">
          <div className="detail-main">
            <section>
              <h3 className="subheading">Description</h3>
              <p className="preserve-lines">{incident.description}</p>
            </section>

            <section>
              <h3 className="subheading">Evidence</h3>
              {incident.media.length === 0 ? (
                <p className="muted small">No media was attached to this report.</p>
              ) : (
                <div className="evidence-grid">
                  {incident.media.map((media) => (
                    <figure key={media.id}>
                      <AuthedMedia media={media} />
                      <figcaption title={media.name}>
                        {media.name} · {Math.round(media.size / 1024)} KB
                      </figcaption>
                    </figure>
                  ))}
                </div>
              )}
            </section>

            <section>
              <h3 className="subheading">Audit trail</h3>
              <ol className="timeline compact-timeline">
                {incident.history.map((entry, index) => (
                  <li key={`${entry.log_id || index}`}>
                    <span className={`timeline-dot status-${entry.new_status}`} aria-hidden="true" />
                    <div>
                      <strong>{statusInfo(entry.new_status).label}</strong>
                      <span className="muted small">{formatDateTime(entry.created_at)}</span>
                      {entry.actor ? <span className="muted tiny"> by {entry.actor}</span> : null}
                      {entry.note ? <p className="small">{entry.note}</p> : null}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <aside className="detail-side">
            <dl className="detail-grid single">
              <div>
                <dt>Status</dt>
                <dd>{statusInfo(incident.status).label}</dd>
              </div>
              <div>
                <dt>Occurred</dt>
                <dd>{formatDateTime(incident.occurredAt)}</dd>
              </div>
              <div>
                <dt>Submitted</dt>
                <dd>{formatDateTime(incident.createdAt)}</dd>
              </div>
              <div>
                <dt>Area</dt>
                <dd>{incident.area}</dd>
              </div>
              <div>
                <dt>Exact coordinates</dt>
                <dd className="mono">
                  {incident.latitude.toFixed(6)}, {incident.longitude.toFixed(6)}
                </dd>
              </div>
              <div>
                <dt>Reporter</dt>
                <dd>
                  {incident.isAnonymous ? (
                    'Anonymous'
                  ) : incident.reporter ? (
                    <>
                      {incident.reporter.fullName}
                      <span className="muted tiny block">{incident.reporter.email}</span>
                      {incident.reporter.phone ? (
                        <span className="muted tiny block">{incident.reporter.phone}</span>
                      ) : null}
                    </>
                  ) : (
                    'Not linked'
                  )}
                </dd>
              </div>
              {incident.rejectionReason ? (
                <div>
                  <dt>Rejection reason</dt>
                  <dd>{incident.rejectionReason}</dd>
                </div>
              ) : null}
            </dl>

            <button
              type="button"
              className="btn btn-ghost btn-sm btn-block"
              onClick={() => centerMap(incident)}
            >
              Show exact location on map
            </button>

            <div className="detail-actions">
              <h3 className="subheading">Moderation actions</h3>

              {actionError ? <Alert tone="error">{actionError}</Alert> : null}

              {actions.length === 0 ? (
                <p className="muted small">
                  This incident is {statusInfo(incident.status).label.toLowerCase()} and cannot be
                  changed further.
                </p>
              ) : (
                <>
                  <label className="field">
                    <span>Note (optional)</span>
                    <input
                      type="text"
                      value={note}
                      maxLength={500}
                      onChange={(event) => setNote(event.target.value)}
                      placeholder="Recorded in the audit log"
                    />
                  </label>

                  {actions.map((action) =>
                    action.status === 'rejected' ? (
                      <div key={action.status} className="reject-block">
                        {rejecting ? (
                          <>
                            <label className="field">
                              <span>Reason for rejection</span>
                              <textarea
                                rows={3}
                                value={reason}
                                maxLength={500}
                                onChange={(event) => setReason(event.target.value)}
                                placeholder="Explain why this report cannot be verified."
                              />
                            </label>
                            <div className="button-row">
                              <button
                                type="button"
                                className="btn btn-danger"
                                disabled={busy || reason.trim().length < 5}
                                onClick={() => submitAction('rejected')}
                              >
                                {busy ? 'Saving…' : 'Confirm rejection'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                onClick={() => setRejecting(false)}
                              >
                                Cancel
                              </button>
                            </div>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-danger btn-block"
                            onClick={() => setRejecting(true)}
                          >
                            Reject report
                          </button>
                        )}
                      </div>
                    ) : (
                      <button
                        key={action.status}
                        type="button"
                        className={`btn btn-${action.tone} btn-block`}
                        disabled={busy}
                        onClick={() => submitAction(action.status)}
                      >
                        {busy ? 'Saving…' : action.label}
                      </button>
                    ),
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [incidents, setIncidents] = useState([]);
  const [counts, setCounts] = useState({});
  const [activity, setActivity] = useState([]);
  const [categories, setCategories] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [center, setCenter] = useState(KANO_CENTER);
  const mapSection = useRef(null);
  const toastTimer = useRef(null);

  const notify = useCallback((message) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 4000);
  }, []);

  const loadQueue = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (categoryFilter) params.set('category', categoryFilter);
    if (debouncedSearch) params.set('q', debouncedSearch);
    const data = await api(`/api/admin/incidents?${params.toString()}`);
    setIncidents(data.incidents);
    setCounts(data.counts);
  }, [statusFilter, categoryFilter, debouncedSearch]);

  const loadStats = useCallback(async () => {
    const data = await api('/api/admin/stats');
    setStats(data);
  }, []);

  const loadActivity = useCallback(async () => {
    const data = await api('/api/admin/activity');
    setActivity(data.activity);
  }, []);

  useEffect(() => {
    setLoading(true);
    loadQueue()
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [loadQueue]);

  useEffect(() => {
    Promise.all([loadStats(), loadActivity()]).catch((requestError) => setError(requestError.message));
    api('/api/admin/categories')
      .then((data) => setCategories(data.categories))
      .catch(() => setCategories([]));
  }, [loadStats, loadActivity]);

  useEffect(() => {
    const socket = connectSocket(getToken());
    socket.on('incident:new', (payload) => {
      notify(`New report received: ${payload.title}`);
      loadQueue().catch(() => {});
      loadStats().catch(() => {});
    });
    socket.on('incident:updated', () => {
      loadQueue().catch(() => {});
    });
    socket.on('stats:changed', () => {
      loadStats().catch(() => {});
      loadActivity().catch(() => {});
    });
    return () => {
      socket.off('incident:new');
      socket.off('incident:updated');
      socket.off('stats:changed');
      disconnectSocket();
    };
  }, [loadQueue, loadStats, loadActivity, notify]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  async function openIncident(incident) {
    setSelected(incident);
    setDetailError('');
    try {
      const data = await api(`/api/admin/incidents/${incident.id}`);
      setSelected(data.incident);
    } catch (requestError) {
      setDetailError(requestError.message);
    }
  }

  async function changeStatus(status, extra) {
    setActionBusy(true);
    setDetailError('');
    try {
      const data = await api(`/api/admin/incidents/${selected.id}/status`, {
        method: 'PATCH',
        body: { status, ...extra },
      });
      setSelected(data.incident);
      notify(`Incident ${data.incident.trackingCode} changed to ${statusInfo(status).label.toLowerCase()}.`);
      await Promise.all([loadQueue(), loadStats(), loadActivity()]);
    } catch (requestError) {
      setDetailError(requestError.message);
    } finally {
      setActionBusy(false);
    }
  }

  function centerMap(incident) {
    setCenter([incident.latitude, incident.longitude]);
    setSelected(null);
    mapSection.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  const totals = stats?.totals;

  return (
    <div className="admin-page section">
      <div className="container">
        <div className="admin-head">
          <div>
            <span className="eyebrow">Security operations</span>
            <h1>Incident monitoring</h1>
            <p className="muted">
              Review incoming reports, verify incidents, and watch the live map update as you work.
            </p>
          </div>
          <div className="admin-head-actions">
            <span className="live-chip on">
              <span className="pulse-dot live" /> Realtime connected
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                loadQueue().catch(() => {});
                loadStats().catch(() => {});
                loadActivity().catch(() => {});
                notify('Dashboard refreshed.');
              }}
            >
              Refresh
            </button>
            <Link to="/admin/users" className="btn btn-ghost btn-sm">
              Manage users
            </Link>
          </div>
        </div>

        {error ? <Alert tone="error">{error}</Alert> : null}

        <div className="admin-stats">
          <StatCard label="Pending review" value={totals?.pending} tone="pending" note="Awaiting verification" />
          <StatCard label="Verified" value={totals?.verified} tone="verified" note="On the public map" />
          <StatCard label="Investigating" value={totals?.investigating} tone="investigating" note="Active follow-up" />
          <StatCard label="Resolved" value={totals?.resolved} tone="resolved" note="Closed" />
          <StatCard label="Rejected" value={totals?.rejected} tone="rejected" note="Not published" />
          <StatCard label="Total reports" value={totals?.total} note={`${totals?.last30Days ?? 0} in last 30 days`} />
        </div>

        <div className="admin-grid">
          <section className="panel queue-panel">
            <div className="panel-head">
              <h2>Moderation queue</h2>
              <span className="muted small">{incidents.length} shown</span>
            </div>

            <div className="status-tabs" role="tablist" aria-label="Filter by status">
              {TABS.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.key}
                  className={`status-tab ${statusFilter === tab.key ? 'active' : ''}`}
                  onClick={() => setStatusFilter(tab.key)}
                >
                  {tab.label}
                  <span className="tab-count">{counts[tab.key] ?? 0}</span>
                </button>
              ))}
            </div>

            <div className="queue-filters">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search title or tracking code"
                aria-label="Search incidents"
              />
              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                aria-label="Filter by category"
              >
                <option value="">All categories</option>
                {categories.map((category) => (
                  <option key={category.id} value={category.slug}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>

            {loading ? (
              <Spinner label="Loading the queue…" />
            ) : incidents.length === 0 ? (
              <EmptyState title="Nothing in this queue">
                Reports that match this filter will appear here.
              </EmptyState>
            ) : (
              <ul className="queue-list">
                {incidents.map((incident) => (
                  <li key={incident.id}>
                    <button type="button" className="queue-item" onClick={() => openIncident(incident)}>
                      <span
                        className="category-dot"
                        style={{ background: incident.category.color }}
                        aria-hidden="true"
                      />
                      <span className="queue-body">
                        <span className="queue-title">{incident.title}</span>
                        <span className="muted tiny">
                          {incident.category.name} · {incident.area} · {timeAgo(incident.createdAt)}
                        </span>
                        <span className="muted tiny">
                          {incident.isAnonymous ? 'Anonymous' : incident.reporter?.fullName || 'Unlinked'} ·{' '}
                          {incident.mediaCount} file{incident.mediaCount === 1 ? '' : 's'}
                        </span>
                      </span>
                      <StatusBadge status={incident.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="panel admin-map-panel" ref={mapSection}>
            <div className="panel-head">
              <h2>Live incident map</h2>
              <span className="muted small">Exact locations · all statuses</span>
            </div>
            <MapView
              incidents={incidents}
              hotspots={stats?.hotspots?.slice(0, 4) || []}
              center={center}
              height={540}
              onSelect={openIncident}
            />
            <div className="map-legend">
              {categories.slice(0, 8).map((category) => (
                <span key={category.id} className="legend-item">
                  <span className="category-dot" style={{ background: category.color }} />
                  {category.name}
                </span>
              ))}
              <span className="legend-item">
                <span className="hotspot-dot" /> Hot spot
              </span>
            </div>
          </section>
        </div>

        <div className="admin-charts">
          <section className="panel">
            <div className="panel-head">
              <h2>Reports over 14 days</h2>
              <span className="muted small">All statuses</span>
            </div>
            <TrendChart data={stats?.daily || []} />
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>Incidents by category</h2>
              <span className="muted small">{totals?.total ?? 0} total</span>
            </div>
            <BarList items={(stats?.byCategory || []).filter((item) => item.count > 0).slice(0, 8)} />
          </section>
        </div>

        <div className="admin-bottom">
          <section className="panel">
            <div className="panel-head">
              <h2>Crime hot spots</h2>
              <span className="muted small">Clustered to ~100 m</span>
            </div>
            {stats?.hotspots?.length ? (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Area</th>
                      <th>Incidents</th>
                      <th>Top category</th>
                      <th>Open</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {stats.hotspots.map((spot) => (
                      <tr key={`${spot.latitude},${spot.longitude}`}>
                        <td>
                          {spot.area}
                          <span className="muted tiny block mono">
                            {spot.latitude.toFixed(3)}, {spot.longitude.toFixed(3)}
                          </span>
                        </td>
                        <td>{spot.count}</td>
                        <td>{spot.topCategory}</td>
                        <td>{spot.open}</td>
                        <td>
                          <button
                            type="button"
                            className="text-link"
                            onClick={() => {
                              setCenter([spot.latitude, spot.longitude]);
                              mapSection.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            }}
                          >
                            View
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted small">Hot spots will appear once verified incidents accumulate.</p>
            )}
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Recent audit activity</h2>
              <Link to="/admin/users" className="text-link">
                Full log →
              </Link>
            </div>
            <ul className="activity-list">
              {activity.slice(0, 8).map((entry) => (
                <li key={entry.log_id}>
                  <span className={`timeline-dot status-${entry.new_status}`} aria-hidden="true" />
                  <div>
                    <strong>
                      {entry.tracking_code} · {entry.new_status.replace(/^\w/, (char) => char.toUpperCase())}
                    </strong>
                    <span className="muted tiny">
                      {entry.actor || 'System'} · {timeAgo(entry.created_at)}
                    </span>
                    <p className="muted small">{entry.title}</p>
                  </div>
                </li>
              ))}
              {activity.length === 0 ? <li className="muted small">No activity recorded yet.</li> : null}
            </ul>
          </section>
        </div>
      </div>

      {selected ? (
        <IncidentDetail
          incident={selected}
          onClose={() => setSelected(null)}
          onStatusChange={changeStatus}
          busy={actionBusy}
          actionError={detailError}
          centerMap={centerMap}
        />
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  );
}
