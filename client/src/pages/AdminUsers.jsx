import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Spinner } from '../components/Badges.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { formatDate, formatDateTime, timeAgo } from '../lib/format.js';

const TABS = [
  { key: 'users', label: 'Users' },
  { key: 'categories', label: 'Categories' },
  { key: 'audit', label: 'Audit log' },
];

export default function AdminUsers() {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activity, setActivity] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [newCategory, setNewCategory] = useState({
    name: '',
    description: '',
    color: '#f5a524',
    is_sensitive: false,
  });
  const [creating, setCreating] = useState(false);

  const loadUsers = useCallback(async () => {
    const params = search ? `?q=${encodeURIComponent(search)}` : '';
    const data = await api(`/api/admin/users${params}`);
    setUsers(data.users);
  }, [search]);

  const loadCategories = useCallback(async () => {
    const data = await api('/api/admin/categories');
    setCategories(data.categories);
  }, []);

  const loadActivity = useCallback(async () => {
    const data = await api('/api/admin/activity');
    setActivity(data.activity);
  }, []);

  useEffect(() => {
    setLoading(true);
    Promise.all([loadUsers(), loadCategories(), loadActivity()])
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [loadUsers, loadCategories, loadActivity]);

  async function updateUser(userId, payload) {
    setError('');
    try {
      await api(`/api/admin/users/${userId}`, { method: 'PATCH', body: payload });
      setNotice('User account updated.');
      loadUsers().catch(() => {});
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function toggleCategory(category, payload) {
    setError('');
    try {
      await api(`/api/admin/categories/${category.id}`, { method: 'PATCH', body: payload });
      setNotice('Category updated.');
      loadCategories().catch(() => {});
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function createCategory(event) {
    event.preventDefault();
    setError('');
    setCreating(true);
    try {
      await api('/api/admin/categories', {
        method: 'POST',
        body: {
          name: newCategory.name,
          description: newCategory.description || undefined,
          color: newCategory.color,
          is_sensitive: newCategory.is_sensitive,
        },
      });
      setNewCategory({ name: '', description: '', color: '#f5a524', is_sensitive: false });
      setNotice('Category added.');
      loadCategories().catch(() => {});
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setCreating(false);
    }
  }

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div className="section">
      <div className="container">
        <div className="page-head">
          <div>
            <span className="eyebrow">Administration</span>
            <h1>Users, categories &amp; audit</h1>
            <p className="muted">
              Manage who can access the dashboard, keep incident categories current, and review the
              status-change audit trail.
            </p>
          </div>
          <Link to="/admin" className="btn btn-ghost">
            Back to dashboard
          </Link>
        </div>

        <div className="tabs">
          {TABS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`tab ${tab === item.key ? 'active' : ''}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? <Alert tone="success">{notice}</Alert> : null}

        {loading ? <Spinner label="Loading management data…" /> : null}

        {!loading && tab === 'users' ? (
          <section className="panel">
            <div className="panel-head">
              <h2>User accounts</h2>
              <input
                type="search"
                className="compact-search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name or email"
                aria-label="Search users"
              />
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Phone</th>
                    <th>Role</th>
                    <th>Registered</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((account) => {
                    const isSelf = account.id === currentUser.id;
                    return (
                      <tr key={account.id} className={account.isActive ? '' : 'inactive-row'}>
                        <td>
                          {account.fullName}
                          {isSelf ? <span className="muted tiny"> (you)</span> : null}
                        </td>
                        <td className="mono small">{account.email}</td>
                        <td>{account.phone || '—'}</td>
                        <td>
                          <select
                            value={account.role}
                            disabled={isSelf}
                            onChange={(event) => updateUser(account.id, { role: event.target.value })}
                            aria-label={`Role for ${account.fullName}`}
                          >
                            <option value="citizen">Citizen</option>
                            <option value="admin">Administrator</option>
                          </select>
                        </td>
                        <td className="muted small">{formatDate(account.createdAt)}</td>
                        <td>
                          <button
                            type="button"
                            className={`toggle-pill ${account.isActive ? 'on' : 'off'}`}
                            disabled={isSelf}
                            onClick={() => updateUser(account.id, { is_active: !account.isActive })}
                          >
                            {account.isActive ? 'Active' : 'Deactivated'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="muted small">
              You cannot change your own role or deactivate your own account. Deactivated users are
              signed out on their next request.
            </p>
          </section>
        ) : null}

        {!loading && tab === 'categories' ? (
          <div className="dashboard-split categories-layout">
            <section className="panel">
              <div className="panel-head">
                <h2>Incident categories</h2>
                <span className="muted small">{categories.length} total</span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Incidents</th>
                      <th>Sensitive</th>
                      <th>Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {categories.map((category) => (
                      <tr key={category.id}>
                        <td>
                          <span className="legend-item">
                            <span className="category-dot" style={{ background: category.color }} />
                            {category.name}
                          </span>
                          <span className="muted tiny block">{category.slug}</span>
                        </td>
                        <td>{category.incidentCount}</td>
                        <td>
                          <button
                            type="button"
                            className={`toggle-pill ${category.sensitive ? 'on' : 'off'}`}
                            onClick={() =>
                              toggleCategory(category, { is_sensitive: !category.sensitive })
                            }
                          >
                            {category.sensitive ? 'Aggregate only' : 'Point on map'}
                          </button>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`toggle-pill ${category.active ? 'on' : 'off'}`}
                            onClick={() => toggleCategory(category, { is_active: !category.active })}
                          >
                            {category.active ? 'Active' : 'Hidden'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <aside className="panel">
              <div className="panel-head">
                <h2>Add a category</h2>
              </div>
              <form onSubmit={createCategory}>
                <label className="field">
                  <span>Name</span>
                  <input
                    type="text"
                    value={newCategory.name}
                    onChange={(event) => setNewCategory({ ...newCategory, name: event.target.value })}
                    minLength={3}
                    maxLength={60}
                    required
                  />
                </label>
                <label className="field">
                  <span>Description</span>
                  <input
                    type="text"
                    value={newCategory.description}
                    onChange={(event) =>
                      setNewCategory({ ...newCategory, description: event.target.value })
                    }
                    maxLength={255}
                    placeholder="Short description for the report form"
                  />
                </label>
                <label className="field">
                  <span>Marker colour</span>
                  <input
                    type="color"
                    value={newCategory.color}
                    onChange={(event) => setNewCategory({ ...newCategory, color: event.target.value })}
                  />
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={newCategory.is_sensitive}
                    onChange={(event) =>
                      setNewCategory({ ...newCategory, is_sensitive: event.target.checked })
                    }
                  />
                  <span>
                    Sensitive category — show only aggregate counts on the public map
                  </span>
                </label>
                <button type="submit" className="btn btn-primary btn-block" disabled={creating}>
                  {creating ? 'Adding…' : 'Add category'}
                </button>
              </form>
              <p className="muted tiny">
                Categories can be hidden without deleting historical incidents; deactivated
                categories no longer appear in the report form.
              </p>
            </aside>
          </div>
        ) : null}

        {!loading && tab === 'audit' ? (
          <section className="panel">
            <div className="panel-head">
              <h2>Status change audit log</h2>
              <span className="muted small">Most recent 40 entries</span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Report</th>
                    <th>Transition</th>
                    <th>Officer</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {activity.map((entry) => (
                    <tr key={entry.log_id}>
                      <td>
                        {formatDateTime(entry.created_at)}
                        <span className="muted tiny block">{timeAgo(entry.created_at)}</span>
                      </td>
                      <td>
                        <span className="mono small">{entry.tracking_code}</span>
                        <span className="muted tiny block">{entry.title}</span>
                      </td>
                      <td>
                        <span className="muted small">{entry.old_status || '—'}</span> →{' '}
                        <strong>{entry.new_status}</strong>
                      </td>
                      <td>{entry.actor || 'System'}</td>
                      <td className="muted small">{entry.note || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
