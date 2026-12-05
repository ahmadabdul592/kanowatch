import { statusInfo } from '../lib/format.js';

export function StatusBadge({ status, className = '' }) {
  const info = statusInfo(status);
  return (
    <span className={`status-badge status-${status} ${className}`.trim()}>
      <span className="status-dot" aria-hidden="true" />
      {info.label}
    </span>
  );
}

export function CategoryChip({ category }) {
  if (!category) return null;
  return (
    <span className="category-chip">
      <span className="category-dot" style={{ background: category.color || '#64748b' }} />
      {category.name}
    </span>
  );
}

export function Spinner({ label = 'Loading…', small = false }) {
  return (
    <span className={`spinner-wrap ${small ? 'small' : ''}`} role="status">
      <span className="spinner" aria-hidden="true" />
      {label ? <span>{label}</span> : null}
    </span>
  );
}

export function EmptyState({ title, children }) {
  return (
    <div className="empty-state compact">
      <span className="empty-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M12 8v5" strokeLinecap="round" />
          <circle cx="12" cy="16.5" r="0.9" fill="currentColor" stroke="none" />
          <path d="M10.3 3.8 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.8a2 2 0 0 0-3.4 0Z" />
        </svg>
      </span>
      <h3>{title}</h3>
      {children ? <p className="muted">{children}</p> : null}
    </div>
  );
}

export function Alert({ tone = 'error', title, children }) {
  return (
    <div className={`alert alert-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {title ? <strong>{title}</strong> : null}
      {children ? <div>{children}</div> : null}
    </div>
  );
}
