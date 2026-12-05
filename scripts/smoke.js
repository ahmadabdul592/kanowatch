/**
 * End-to-end smoke test. Run against a dedicated test database and port:
 *
 *   PGLITE_DIR=./data/smoke PORT=4100 node server/index.js &
 *   node scripts/smoke.js http://127.0.0.1:4100
 */
import { io } from 'socket.io-client';

const BASE = process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:4100';
let passed = 0;
let failed = 0;

function check(condition, label, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  \u2713 ${label}`);
  } else {
    failed += 1;
    console.error(`  \u2717 ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function request(path, { method = 'GET', token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const response = await fetch(`${BASE}${path}`, { method, headers, body: payload });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  return { status: response.status, data };
}

function waitFor(socket, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for ${event}`));
    }, timeoutMs);
    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      reconnection: false,
      timeout: 5000,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

function reportForm(overrides = {}) {
  const now = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const form = new FormData();
  form.append('category_id', String(overrides.categoryId));
  form.append('title', overrides.title || 'Smoke test incident report');
  form.append(
    'description',
    overrides.description || 'Automated smoke test description with enough detail to pass validation.',
  );
  form.append('occurred_at', overrides.occurredAt || now);
  form.append('latitude', String(overrides.latitude ?? 12.004));
  form.append('longitude', String(overrides.longitude ?? 8.517));
  form.append('is_anonymous', overrides.anonymous === false ? 'false' : 'true');
  if (overrides.file) form.append('evidence', overrides.file, 'evidence.png');
  return form;
}

async function main() {
  console.log(`KanoWatch smoke test against ${BASE}\n`);

  const health = await request('/api/health');
  check(health.status === 200 && health.data.status === 'ok', 'Health endpoint responds');

  const stats = await request('/api/stats');
  check(stats.status === 200 && stats.data.total > 0, 'Public statistics return seeded data');

  const categoryRes = await request('/api/categories');
  const categories = categoryRes.data?.categories || [];
  check(categories.length > 0, 'Public categories are available');
  const categoryId = categories.find((category) => !category.sensitive)?.id;

  const publicList = await request('/api/incidents');
  const publicIncidents = publicList.data?.incidents || [];
  check(publicList.status === 200 && publicIncidents.length > 0, 'Public map feed returns incidents');
  check(
    publicIncidents.every((incident) => ['verified', 'investigating', 'resolved'].includes(incident.status)),
    'Public feed only contains published lifecycle statuses',
  );
  check(
    publicIncidents.every(
      (incident) =>
        Math.abs(incident.latitude * 1000 - Math.round(incident.latitude * 1000)) < 1e-6 &&
        Math.abs(incident.longitude * 1000 - Math.round(incident.longitude * 1000)) < 1e-6,
    ),
    'Public coordinates are generalised to ~100 m',
  );
  check(
    publicIncidents.every((incident) => !incident.description),
    'Public feed omits incident descriptions',
  );

  const badLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@kanowatch.ng', password: 'wrong-password' },
  });
  check(badLogin.status === 401, 'Invalid credentials are rejected');

  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@kanowatch.ng', password: 'Admin@1234' },
  });
  check(adminLogin.status === 200 && adminLogin.data.user.role === 'admin', 'Administrator can sign in');
  const adminToken = adminLogin.data?.token;

  const citizenLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'citizen@kanowatch.ng', password: 'Citizen@1234' },
  });
  check(citizenLogin.status === 200 && citizenLogin.data.user.role === 'citizen', 'Citizen can sign in');
  const citizenToken = citizenLogin.data?.token;

  const forbidden = await request('/api/admin/incidents', { token: citizenToken });
  check(forbidden.status === 403, 'Citizen is denied administrator endpoints');

  const registrationEmail = `smoke-${Date.now()}@example.com`;
  const registration = await request('/api/auth/register', {
    method: 'POST',
    body: { full_name: 'Smoke Tester', email: registrationEmail, password: 'Testing123' },
  });
  check(registration.status === 201 && registration.data.token, 'New citizen can register');

  const missingDescription = await request('/api/incidents', {
    method: 'POST',
    form: reportForm({ categoryId, description: 'short' }),
  });
  check(missingDescription.status === 400, 'Short descriptions are rejected by validation');

  const future = await request('/api/incidents', {
    method: 'POST',
    form: reportForm({
      categoryId,
      occurredAt: new Date(Date.now() + 3 * 86400000).toISOString(),
    }),
  });
  check(future.status === 400, 'Future occurrence times are rejected');

  const submission = await request('/api/incidents', {
    method: 'POST',
    form: reportForm({ categoryId }),
  });
  const created = submission.data?.incident;
  check(submission.status === 201 && created?.trackingCode, 'Anonymous report is accepted with a tracking code');
  check(/^KN[A-Z0-9]{8}$/.test(created?.trackingCode || ''), 'Tracking code has the expected format');

  const trackPending = await request(`/api/incidents/track/${created.trackingCode}`);
  check(trackPending.status === 200 && trackPending.data.incident.status === 'pending', 'Tracking code shows Pending status');

  const invalidTrack = await request('/api/incidents/track/KN00000000');
  check(invalidTrack.status === 404, 'Unknown tracking code returns 404');

  const unauthorisedVerify = await request(`/api/admin/incidents/${created?.id}/status`, {
    method: 'PATCH',
    token: citizenToken,
    body: { status: 'verified' },
  });
  check(unauthorisedVerify.status === 403, 'Only administrators can change status');

  const queue = await request('/api/admin/incidents?status=pending', { token: adminToken });
  check(
    queue.status === 200 && queue.data.incidents.some((incident) => incident.id === created.id),
    'Pending report appears in the moderation queue',
  );

  const detail = await request(`/api/admin/incidents/${created.id}`, { token: adminToken });
  check(detail.status === 200 && detail.data.incident.isAnonymous && !detail.data.incident.reporter, 'Anonymous report stores no reporter identity');
  check(detail.data.incident.latitude === 12.004, 'Administrators see the exact coordinates');

  const verify = await request(`/api/admin/incidents/${created.id}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'verified', note: 'Smoke test verification' },
  });
  check(verify.status === 200 && verify.data.incident.status === 'verified', 'Administrator verifies the report');

  const published = await request('/api/incidents');
  check(
    published.data.incidents.some((incident) => incident.id === created.id),
    'Verified report is published to the public map',
  );

  const trackVerified = await request(`/api/incidents/track/${created.trackingCode}`);
  check(trackVerified.data.incident.status === 'verified', 'Tracking reflects the verified status');
  check(
    trackVerified.data.history.some((entry) => entry.new_status === 'verified' && entry.officer),
    'Status history records the officer and audit entry',
  );

  const investigate = await request(`/api/admin/incidents/${created.id}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'investigating' },
  });
  check(investigate.status === 200, 'Verified incident can move to Investigating');

  const skipToPending = await request(`/api/admin/incidents/${created.id}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'rejected', reason: 'Not applicable at this stage' },
  });
  check(skipToPending.status === 409, 'Invalid status transitions are blocked');

  const rejection = await request('/api/incidents', { method: 'POST', form: reportForm({ categoryId }) });
  const rejectedId = rejection.data.incident.id;
  const missingReason = await request(`/api/admin/incidents/${rejectedId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'rejected' },
  });
  check(missingReason.status === 400, 'Rejection requires a recorded reason');

  const reject = await request(`/api/admin/incidents/${rejectedId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'rejected', reason: 'Smoke test: could not be corroborated' },
  });
  check(reject.status === 200 && reject.data.incident.status === 'rejected', 'Report can be rejected with a reason');

  const rejectedTrack = await request(`/api/incidents/track/${rejection.data.incident.trackingCode}`);
  check(
    rejectedTrack.data.incident.rejectionReason === 'Smoke test: could not be corroborated',
    'Rejection reason is visible through tracking',
  );

  const pngBytes = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  );
  const withMedia = await request('/api/incidents', {
    method: 'POST',
    form: reportForm({ categoryId, file: new Blob([pngBytes], { type: 'image/png' }) }),
  });
  const mediaIncident = await request(`/api/admin/incidents/${withMedia.data.incident.id}`, { token: adminToken });
  const mediaFile = mediaIncident.data?.incident?.media?.[0];
  check(Boolean(mediaFile) && mediaFile.mimeType === 'image/png', 'Evidence upload is stored and listed for administrators');

  if (mediaFile) {
    const mediaResponse = await fetch(`${BASE}${mediaFile.url}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    check(mediaResponse.status === 200 && mediaResponse.headers.get('content-type') === 'image/png', 'Evidence is served to authenticated administrators');
    const anonymousMedia = await fetch(`${BASE}${mediaFile.url}`);
    check(anonymousMedia.status === 401, 'Evidence is not publicly accessible');
  }

  const disallowedFile = new FormData();
  disallowedFile.append('category_id', String(categoryId));
  disallowedFile.append('title', 'Disallowed file test');
  disallowedFile.append('description', 'Checking that executables are refused by the upload filter.');
  disallowedFile.append('occurred_at', new Date().toISOString());
  disallowedFile.append('latitude', '12.0');
  disallowedFile.append('longitude', '8.5');
  disallowedFile.append('is_anonymous', 'true');
  disallowedFile.append('evidence', new Blob(['not-an-image'], { type: 'application/x-msdownload' }), 'malware.exe');
  const badFile = await request('/api/incidents', { method: 'POST', form: disallowedFile });
  check(badFile.status === 400, 'Disallowed evidence file types are refused');

  const statsAdmin = await request('/api/admin/stats', { token: adminToken });
  check(statsAdmin.status === 200 && Array.isArray(statsAdmin.data.hotspots), 'Administrator statistics and hot spots are available');
  check(
    statsAdmin.data.byCategory.some((item) => item.count > 0) && statsAdmin.data.daily.length === 14,
    'Statistics include category and 14-day trend data',
  );

  const users = await request('/api/admin/users', { token: adminToken });
  check(users.status === 200 && users.data.users.length >= 3, 'Administrator can list user accounts');

  const categoriesAdmin = await request('/api/admin/categories', { token: adminToken });
  check(categoriesAdmin.status === 200 && categoriesAdmin.data.categories.length > 0, 'Administrator can list categories');

  const activity = await request('/api/admin/activity', { token: adminToken });
  check(activity.status === 200 && activity.data.activity.length > 0, 'Audit log exposes status changes');

  // Realtime: an admin sees a new report and the public map sees verification within 2 seconds.
  const adminSocket = await connect(adminToken);
  const publicSocket = await connect();
  check(adminSocket.connected && publicSocket.connected, 'Socket clients connect');

  const liveTitle = `Realtime smoke incident ${Date.now()}`;
  const adminEvent = waitFor(adminSocket, 'incident:new', (payload) => payload.title === liveTitle);
  const liveSubmission = await request('/api/incidents', {
    method: 'POST',
    form: reportForm({ categoryId, title: liveTitle }),
  });
  const liveId = liveSubmission.data.incident.id;

  let adminAlert = null;
  try {
    adminAlert = await adminEvent;
  } catch {
    adminAlert = null;
  }
  check(Boolean(adminAlert), 'Administrator receives a realtime alert for a new report');

  const verifiedEvent = waitFor(publicSocket, 'incident:verified', (payload) => payload.id === liveId, 2000);
  const started = Date.now();
  await request(`/api/admin/incidents/${liveId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'verified' },
  });
  let livePayload = null;
  try {
    livePayload = await verifiedEvent;
  } catch {
    livePayload = null;
  }
  const latency = Date.now() - started;
  check(Boolean(livePayload), 'Public map receives the verified incident in realtime');
  check(latency < 2000, `Live update arrived within 2 seconds (${latency} ms)`);

  adminSocket.close();
  publicSocket.close();

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((error) => {
  console.error('Smoke test crashed:', error);
  process.exit(1);
});
