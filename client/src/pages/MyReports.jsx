import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, EmptyState, Spinner, StatusBadge } from '../components/Badges.jsx';
import { api, getToken } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { connectSocket, disconnectSocket } from '../lib/socket.js';
import { formatDateTime, timeAgo } from '../lib/format.js';

export default function MyReports() {
  const { user } = useAuth();
  const [reports, setReports] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReports = useCallback(async () => {
    const data = await api('/api/incidents/mine');
    setReports(data.incidents);
  }, []);

  const loadNotifications = useCallback(async () => {
    const data = await api('/api/notifications');
    setNotifications(data.notifications);
    setUnread(data.unread);
  }, []);

  useEffect(() => {
    Promise.all([loadReports(), loadNotifications()])
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [loadReports, loadNotifications]);

  useEffect(() => {
    const socket = connectSocket(getToken());
    const refresh = () => {
      loadReports().catch(() => {});
      loadNotifications().catch(() => {});
    };
    socket.on('notification', refresh);
    socket.on('incident:updated', refresh);
    return () => {
      socket.off('notification', refresh);
      socket.off('incident:updated', refresh);
      disconnectSocket();
    };
  }, [loadReports, loadNotifications]);

  async function markAllRead() {
    await api('/api/notifications/read-all', { method: 'POST' });
    loadNotifications().catch(() => {});
  }

  async function markRead(id) {
    await api(`/api/notifications/${id}/read`, { method: 'PATCH' });
    loadNotifications().catch(() => {});
  }

  return (
    <div className="container section">
      <div className="page-head">
        <div>
          <span className="eyebrow">Citizen area</span>
          <h1>My reports</h1>
          <p className="muted">
            Welcome back, {user.fullName.split(' ')[0]}. Every report you submitted while signed in
            appears here with its current status.
          </p>
        </div>
        <Link to="/report" className="btn btn-primary">
          Report an incident
        </Link>
      </div>

      {error ? <Alert tone="error">{error}</Alert> : null}

      <div className="dashboard-split">
        <section className="panel">
          <div className="panel-head">
            <h2>Submitted reports</h2>
            <span className="muted small">{reports.length} total</span>
          </div>

          {loading ? (
            <Spinner label="Loading your reports…" />
          ) : reports.length === 0 ? (
            <EmptyState title="You have not submitted any reports yet">
              Reports submitted while signed in will appear here. Anonymous reports cannot be linked
              to your account, but you can still track them with their code.
            </EmptyState>
          ) : (
            <ul className="report-list">
              {reports.map((report) => (
                <li key={report.id}>
                  <div className="report-list-head">
                    <div>
                      <strong>{report.title}</strong>
                      <span className="muted small">
                        {report.category.name} · {report.area} · {formatDateTime(report.occurredAt)}
                      </span>
                    </div>
                    <StatusBadge status={report.status} />
                  </div>
                  <div className="report-list-foot">
                    <code>{report.trackingCode}</code>
                    <Link to={`/track?code=${report.trackingCode}`} className="text-link">
                      View timeline →
                    </Link>
                  </div>
                  {report.rejectionReason ? (
                    <p className="muted small">Reason: {report.rejectionReason}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="panel">
          <div className="panel-head">
            <h2>
              Notifications{' '}
              {unread > 0 ? <span className="count-pill">{unread} new</span> : null}
            </h2>
            {unread > 0 ? (
              <button type="button" className="btn btn-ghost btn-sm" onClick={markAllRead}>
                Mark all read
              </button>
            ) : null}
          </div>

          {notifications.length === 0 ? (
            <EmptyState title="No notifications yet">
              You will be notified here whenever a report you submitted changes status.
            </EmptyState>
          ) : (
            <ul className="notification-list">
              {notifications.map((notification) => (
                <li key={notification.id} className={notification.isRead ? '' : 'unread'}>
                  <div>
                    <strong>{notification.message}</strong>
                    <span className="muted tiny">
                      {timeAgo(notification.createdAt)}
                      {notification.trackingCode ? ` · ${notification.trackingCode}` : ''}
                    </span>
                  </div>
                  {!notification.isRead ? (
                    <button
                      type="button"
                      className="icon-button"
                      title="Mark as read"
                      onClick={() => markRead(notification.id)}
                    >
                      ✓
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
