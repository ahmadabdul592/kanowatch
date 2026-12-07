import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import LocationPicker from '../components/LocationPicker.jsx';
import { Alert, Spinner } from '../components/Badges.jsx';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { formatBytes, toDateTimeLocal } from '../lib/format.js';

const MAX_FILES = 5;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
const MAX_IMAGE = 5 * 1024 * 1024;
const MAX_VIDEO = 20 * 1024 * 1024;

function Attachment({ file, onRemove }) {
  const [preview, setPreview] = useState(null);

  useEffect(() => {
    if (!file.type.startsWith('image/')) return undefined;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <li className="attachment">
      {preview ? <img src={preview} alt="" /> : <span className="attachment-video">▶</span>}
      <span className="attachment-meta">
        <strong>{file.name}</strong>
        <small>{formatBytes(file.size)}</small>
      </span>
      <button type="button" className="icon-button" onClick={onRemove} aria-label={`Remove ${file.name}`}>
        ×
      </button>
    </li>
  );
}

export default function Report() {
  const { user } = useAuth();
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState({
    category_id: '',
    title: '',
    description: '',
    occurred_at: toDateTimeLocal(new Date(Date.now() - 60 * 60 * 1000)),
    is_anonymous: !user,
  });
  const [location, setLocation] = useState(null);
  const [files, setFiles] = useState([]);
  const [problems, setProblems] = useState([]);
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [locating, setLocating] = useState(false);
  const [geoMessage, setGeoMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const fileInput = useRef(null);
  const errorBox = useRef(null);

  useEffect(() => {
    setForm((current) => ({ ...current, is_anonymous: !user }));
  }, [user]);

  useEffect(() => {
    api('/api/categories', { auth: false })
      .then((data) => setCategories(data.categories))
      .catch(() => setCategories([]));
  }, []);

  const selectedCategory = categories.find(
    (category) => String(category.id) === String(form.category_id),
  );

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function addFiles(list) {
    const incoming = [...list];
    const accepted = [];
    const rejected = [];

    for (const file of incoming) {
      const isImage = IMAGE_TYPES.includes(file.type);
      const isVideo = VIDEO_TYPES.includes(file.type);
      if (!isImage && !isVideo) {
        rejected.push(`${file.name}: only JPEG, PNG, WebP, GIF, MP4, WebM or MOV files are accepted.`);
        continue;
      }
      if (isImage && file.size > MAX_IMAGE) {
        rejected.push(`${file.name}: images must be 5 MB or smaller.`);
        continue;
      }
      if (isVideo && file.size > MAX_VIDEO) {
        rejected.push(`${file.name}: videos must be 20 MB or smaller.`);
        continue;
      }
      accepted.push(file);
    }

    const merged = [...files, ...accepted].slice(0, MAX_FILES);
    if (files.length + accepted.length > MAX_FILES) {
      rejected.push(`You can attach at most ${MAX_FILES} files.`);
    }
    setFiles(merged);
    if (rejected.length) setProblems(rejected);
  }

  function useMyLocation() {
    if (!navigator.geolocation) {
      setGeoMessage('This browser does not support location capture. Drop a pin on the map instead.');
      return;
    }
    setLocating(true);
    setGeoMessage('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
        });
        setLocating(false);
        setGeoMessage('Current location captured. Adjust the pin on the map if needed.');
      },
      () => {
        setLocating(false);
        setGeoMessage(
          'We could not read your device location. Allow location access, or drop a pin on the map.',
        );
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  }

  function validate() {
    const found = [];
    if (!form.category_id) found.push('Choose an incident category.');
    if (form.title.trim().length < 5) found.push('Enter a title of at least 5 characters.');
    if (form.description.trim().length < 20) {
      found.push('Describe what happened in at least 20 characters.');
    }
    if (!form.occurred_at || Number.isNaN(new Date(form.occurred_at).getTime())) {
      found.push('Enter when the incident happened.');
    }
    if (!location) found.push('Place the incident on the map or use your current location.');
    return found;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setProblems([]);
    setFieldErrors({});
    setSubmitError('');

    const found = validate();
    if (found.length) {
      setProblems(found);
      errorBox.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const payload = new FormData();
    payload.append('category_id', form.category_id);
    payload.append('title', form.title.trim());
    payload.append('description', form.description.trim());
    payload.append('occurred_at', new Date(form.occurred_at).toISOString());
    payload.append('latitude', String(location.lat));
    payload.append('longitude', String(location.lng));
    payload.append('is_anonymous', form.is_anonymous ? 'true' : 'false');
    for (const file of files) payload.append('evidence', file);

    setSubmitting(true);
    try {
      const data = await api('/api/incidents', { method: 'POST', form: payload });
      setResult(data.incident);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (requestError) {
      setSubmitError(requestError.message);
      if (requestError.details?.length) {
        const map = {};
        for (const detail of requestError.details) map[detail.field] = detail.message;
        setFieldErrors(map);
      }
      errorBox.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } finally {
      setSubmitting(false);
    }
  }

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(result.trackingCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  if (result) {
    return (
      <div className="container narrow section">
        <div className="panel success-panel">
          <span className="success-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m5 12 4.5 4.5L19 7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <h1>Report received</h1>
          <p className="muted">
            Your report is queued for verification. Keep this tracking code — it is the only way to
            check progress without an account.
          </p>

          <div className="tracking-code-box">
            <span>Your tracking code</span>
            <strong>{result.trackingCode}</strong>
            <button type="button" className="btn btn-ghost btn-sm" onClick={copyCode}>
              {copied ? 'Copied' : 'Copy code'}
            </button>
          </div>

          <dl className="success-meta">
            <div>
              <dt>Status</dt>
              <dd>Pending verification</dd>
            </div>
            <div>
              <dt>Area</dt>
              <dd>{result.area}</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd>{new Date(result.createdAt).toLocaleString()}</dd>
            </div>
          </dl>

          <div className="success-actions">
            <Link to={`/track?code=${result.trackingCode}`} className="btn btn-primary">
              Track this report
            </Link>
            <Link to="/" className="btn btn-ghost">
              Back to the map
            </Link>
          </div>

          <p className="muted small">
            What happens next: an administrator reviews your report and any evidence. If it is
            verified it appears on the public map; if it is rejected, the reason is recorded and
            visible through your tracking code.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="container section">
      <div className="page-head">
        <div>
          <span className="eyebrow">Citizen reporting</span>
          <h1>Report an incident</h1>
          <p className="muted">
            Give as much detail as you can. Reports are reviewed before publication, and your
            identity is never shown on the public map.
          </p>
        </div>
        <Link to="/track" className="btn btn-ghost">
          Track an existing report
        </Link>
      </div>

      {problems.length > 0 || submitError ? (
        <div ref={errorBox} className="form-errors">
          <Alert tone="error" title={submitError || 'Please fix the following'}>
            {problems.length > 0 ? (
              <ul>
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            ) : null}
            {Object.keys(fieldErrors).length > 0 ? (
              <ul>
                {Object.entries(fieldErrors).map(([field, message]) => (
                  <li key={field}>{message}</li>
                ))}
              </ul>
            ) : null}
          </Alert>
        </div>
      ) : null}

      <form className="report-layout" onSubmit={handleSubmit} noValidate>
        <div className="report-main">
          <section className="panel form-panel">
            <div className="panel-head">
              <h2>
                <span className="step-badge">1</span> Incident details
              </h2>
            </div>

            <div className="field-grid">
              <label className="field">
                <span>Category</span>
                <select
                  value={form.category_id}
                  onChange={(event) => update('category_id', event.target.value)}
                  required
                >
                  <option value="">Choose a category</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
                {selectedCategory?.sensitive ? (
                  <small className="field-hint">
                    Sensitive category: individual reports are shown only in aggregate on the public
                    map.
                  </small>
                ) : null}
              </label>

              <label className="field">
                <span>When did it happen?</span>
                <input
                  type="datetime-local"
                  value={form.occurred_at}
                  max={toDateTimeLocal(new Date())}
                  onChange={(event) => update('occurred_at', event.target.value)}
                  required
                />
              </label>
            </div>

            <label className="field">
              <span>Title</span>
              <input
                type="text"
                value={form.title}
                maxLength={120}
                placeholder="e.g. Phone snatched at bus stop"
                onChange={(event) => update('title', event.target.value)}
                required
              />
              <small className="field-hint">{form.title.length}/120 characters</small>
            </label>

            <label className="field">
              <span>What happened?</span>
              <textarea
                rows={6}
                value={form.description}
                maxLength={5000}
                placeholder="Describe the incident, anyone involved, and anything unusual you noticed."
                onChange={(event) => update('description', event.target.value)}
                required
              />
              <small className="field-hint">
                {form.description.length}/5000 characters · do not include personal details of
                victims or suspects beyond what is necessary.
              </small>
            </label>
          </section>

          <section className="panel form-panel">
            <div className="panel-head">
              <h2>
                <span className="step-badge">2</span> Location
              </h2>
              <span className="muted small">Zoom in, tap the location, then drag the pin to refine it</span>
            </div>

            <LocationPicker value={location} onChange={setLocation} height={320} />

            <div className="location-controls">
              <button type="button" className="btn btn-ghost" onClick={useMyLocation} disabled={locating}>
                {locating ? <Spinner label="Locating…" small /> : 'Use my current location'}
              </button>
              <span className="coord-readout">
                {location
                  ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
                  : 'No location selected yet'}
              </span>
            </div>
            {geoMessage ? <p className="field-hint">{geoMessage}</p> : null}
          </section>

          <section className="panel form-panel">
            <div className="panel-head">
              <h2>
                <span className="step-badge">3</span> Evidence <span className="optional">optional</span>
              </h2>
              <span className="muted small">Up to 5 files</span>
            </div>

            <label className="upload-drop">
              <input
                ref={fileInput}
                type="file"
                accept={[...IMAGE_TYPES, ...VIDEO_TYPES].join(',')}
                multiple
                onChange={(event) => {
                  addFiles(event.target.files || []);
                  event.target.value = '';
                }}
              />
              <span className="upload-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="1.6">
                  <path d="M12 16V4m0 0 4 4m-4-4-4 4" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" strokeLinecap="round" />
                </svg>
              </span>
              <strong>Add photos or a short video</strong>
              <small>JPEG, PNG, WebP, GIF up to 5 MB · MP4, WebM, MOV up to 20 MB</small>
            </label>

            {files.length > 0 ? (
              <ul className="attachment-list">
                {files.map((file, index) => (
                  <Attachment
                    key={`${file.name}-${file.size}-${index}`}
                    file={file}
                    onRemove={() => setFiles(files.filter((_, itemIndex) => itemIndex !== index))}
                  />
                ))}
              </ul>
            ) : null}
          </section>

          <section className="panel form-panel">
            <div className="panel-head">
              <h2>
                <span className="step-badge">4</span> Privacy
              </h2>
            </div>

            <label className="switch-row">
              <span>
                <strong>Report anonymously</strong>
                <small>
                  Your name and account are not stored with the report. You will still receive a
                  tracking code, but no status notifications.
                </small>
              </span>
              <input
                type="checkbox"
                checked={form.is_anonymous}
                onChange={(event) => update('is_anonymous', event.target.checked)}
              />
              <span className="switch" aria-hidden="true" />
            </label>

            {!user && !form.is_anonymous ? (
              <p className="field-hint">
                You are not signed in, so this report will be stored without an account.{' '}
                <Link to="/register">Create an account</Link> to track your reports in one place and
                receive notifications.
              </p>
            ) : null}

            <p className="field-hint">
              Exact coordinates and evidence are visible only to authorised administrators. Public
              map locations are rounded to about 100 metres.
            </p>
          </section>

          <div className="report-submit">
            <button type="submit" className="btn btn-primary btn-lg" disabled={submitting}>
              {submitting ? 'Submitting report…' : 'Submit report'}
            </button>
            <span className="muted small">
              By submitting you confirm the information is accurate to the best of your knowledge.
            </span>
          </div>
        </div>

        <aside className="report-aside">
          <div className="panel aside-card">
            <h3>What happens next</h3>
            <ol className="mini-timeline">
              <li>
                <span>Submitted</span>
                <small>Your report enters the moderation queue immediately.</small>
              </li>
              <li>
                <span>Reviewed</span>
                <small>An administrator checks the details and evidence.</small>
              </li>
              <li>
                <span>Published</span>
                <small>Verified incidents appear on the live map within seconds.</small>
              </li>
              <li>
                <span>Updated</span>
                <small>Every status change is logged and can be tracked with your code.</small>
              </li>
            </ol>
          </div>

          <div className="panel aside-card emergency-card">
            <span className="emergency-icon">!</span>
            <div>
              <h3>Emergency?</h3>
              <p className="muted small">
                Call <strong>112</strong> now. KanoWatch does not dispatch emergency responders and
                reports are not monitored in real time for emergencies.
              </p>
            </div>
          </div>

          <div className="panel aside-card">
            <h3>Reporting safely</h3>
            <p className="muted small">
              Report from a safe place. Do not confront suspects or put yourself at risk to gather
              evidence. You can submit the report without photos.
            </p>
          </div>
        </aside>
      </form>
    </div>
  );
}
