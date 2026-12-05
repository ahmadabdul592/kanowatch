import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="container narrow section">
      <div className="panel empty-state">
        <span className="eyebrow">404</span>
        <h1>Page not found</h1>
        <p className="muted">The page you are looking for does not exist or has moved.</p>
        <Link to="/" className="btn btn-primary">
          Return to the live map
        </Link>
      </div>
    </div>
  );
}
