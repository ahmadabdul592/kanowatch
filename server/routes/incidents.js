import { z } from 'zod';
import { config } from '../config.js';
import { one, rows, transaction } from '../db.js';
import { optionalAuth, requireAuth } from '../middleware/auth.js';
import { checkFileSizes, removeUploadedFiles, uploadEvidence } from '../middleware/upload.js';
import { emitNewIncident, emitStatsChanged } from '../realtime.js';
import { nearestArea } from '../utils/areas.js';
import { generaliseCoordinate, PUBLIC_STATUSES, toPublicIncident } from '../utils/presenters.js';
import { generateTrackingCode, normaliseTrackingCode } from '../utils/tracking.js';
import { createRouter } from '../utils/router.js';

const router = createRouter();

const submitSchema = z.object({
  category_id: z.coerce.number().int().positive('Choose an incident category.'),
  title: z.string().trim().min(5, 'Title must be at least 5 characters.').max(120),
  description: z.string().trim().min(20, 'Description must be at least 20 characters.').max(5000),
  occurred_at: z
    .string()
    .trim()
    .refine((value) => !Number.isNaN(Date.parse(value)), 'Enter a valid date and time.'),
  latitude: z.coerce.number().min(-90, 'Latitude is out of range.').max(90),
  longitude: z.coerce.number().min(-180, 'Longitude is out of range.').max(180),
  is_anonymous: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((value) => value === true || value === 'true'),
});

/** Strip markup and control characters from free text before storage. */
function cleanText(value) {
  return String(value)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim();
}

async function publicShape(incidentId) {
  const row = await one(
    `SELECT i.*, c.name AS category_name, c.slug AS category_slug, c.color AS category_color
     FROM incidents i JOIN categories c ON c.category_id = i.category_id
     WHERE i.incident_id = $1`,
    [incidentId],
  );
  return row ? toPublicIncident(row) : null;
}

/** Submit an incident report (citizen account or anonymous). */
router.post('/', optionalAuth, uploadEvidence.array('evidence', config.maxFiles), async (req, res) => {
  const files = req.files || [];
  let data;
  try {
    data = submitSchema.parse(req.body);
  } catch (error) {
    removeUploadedFiles(files);
    throw error;
  }

  const sizeError = checkFileSizes(files);
  if (sizeError) {
    removeUploadedFiles(files);
    return res.status(400).json({ error: sizeError });
  }

  const occurred = new Date(data.occurred_at);
  const now = Date.now();
  if (occurred.getTime() > now + 5 * 60 * 1000) {
    removeUploadedFiles(files);
    return res.status(400).json({ error: 'The time of occurrence cannot be in the future.' });
  }
  if (occurred.getTime() < now - 365 * 24 * 60 * 60 * 1000) {
    removeUploadedFiles(files);
    return res.status(400).json({ error: 'Reports older than one year cannot be submitted online.' });
  }

  const category = await one(
    'SELECT category_id, name, is_active FROM categories WHERE category_id = $1',
    [data.category_id],
  );
  if (!category || !category.is_active) {
    removeUploadedFiles(files);
    return res.status(400).json({ error: 'The selected category is not available.' });
  }

  const anonymous = Boolean(data.is_anonymous);
  const userId = anonymous ? null : req.user?.user_id || null;

  let trackingCode = generateTrackingCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const clash = await one('SELECT 1 FROM incidents WHERE tracking_code = $1', [trackingCode]);
    if (!clash) break;
    trackingCode = generateTrackingCode();
  }

  const incident = await transaction(async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO incidents
         (user_id, category_id, tracking_code, title, description, latitude, longitude,
          occurred_at, status, is_anonymous)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)
       RETURNING *`,
      [
        userId,
        data.category_id,
        trackingCode,
        cleanText(data.title),
        cleanText(data.description),
        data.latitude,
        data.longitude,
        occurred.toISOString(),
        anonymous,
      ],
    );
    const created = inserted.rows[0];

    for (const file of files) {
      await tx.query(
        `INSERT INTO incident_media (incident_id, stored_name, original_name, mime_type, size_bytes)
         VALUES ($1, $2, $3, $4, $5)`,
        [created.incident_id, file.filename, file.originalname, file.mimetype, file.size],
      );
    }

    await tx.query(
      `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note)
       VALUES ($1, NULL, NULL, 'pending', 'Report submitted')`,
      [created.incident_id],
    );

    return created;
  });

  emitNewIncident({
    id: incident.incident_id,
    trackingCode,
    title: incident.title,
    category: category.name,
    area: nearestArea(data.latitude, data.longitude),
    occurredAt: incident.occurred_at,
    createdAt: incident.created_at,
    isAnonymous: anonymous,
    mediaCount: files.length,
  });
  emitStatsChanged();

  res.status(201).json({
    message: 'Report submitted. Keep the tracking code to follow its progress.',
    incident: {
      id: incident.incident_id,
      trackingCode,
      status: incident.status,
      createdAt: incident.created_at,
      area: nearestArea(data.latitude, data.longitude),
    },
  });
});

/** Public map feed: verified lifecycle only, generalised coordinates, no sensitive points. */
router.get('/', async (req, res) => {
  const conditions = [
    "i.status IN ('verified', 'investigating', 'resolved')",
    'c.is_sensitive = FALSE',
  ];
  const params = [];

  if (req.query.category) {
    params.push(String(req.query.category));
    conditions.push(`c.slug = $${params.length}`);
  }
  if (req.query.status) {
    const status = String(req.query.status);
    if (!PUBLIC_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Unknown status filter.' });
    }
    params.push(status);
    conditions.push(`i.status = $${params.length}`);
  }
  if (req.query.from) {
    const from = new Date(String(req.query.from));
    if (Number.isNaN(from.getTime())) return res.status(400).json({ error: 'Invalid start date.' });
    params.push(from.toISOString());
    conditions.push(`i.occurred_at >= $${params.length}`);
  }
  if (req.query.to) {
    const to = new Date(String(req.query.to));
    if (Number.isNaN(to.getTime())) return res.status(400).json({ error: 'Invalid end date.' });
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to))) to.setUTCHours(23, 59, 59, 999);
    params.push(to.toISOString());
    conditions.push(`i.occurred_at <= $${params.length}`);
  }

  const incidents = await rows(
    `SELECT i.incident_id, i.tracking_code, i.title, i.description, i.latitude, i.longitude,
            i.status, i.occurred_at, i.created_at,
            c.category_id, c.name AS category_name, c.slug AS category_slug, c.color AS category_color
     FROM incidents i
     JOIN categories c ON c.category_id = i.category_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY i.occurred_at DESC
     LIMIT 500`,
    params,
  );

  res.json({ incidents: incidents.map(toPublicIncident), count: incidents.length });
});

/** Verified incidents within a radius of a point (haversine, WGS 84). */
router.get('/nearby', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  const radius = Number(req.query.radius || 500);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return res.status(400).json({ error: 'Provide valid lat and lng coordinates.' });
  }
  if (!Number.isFinite(radius) || radius < 50 || radius > 20000) {
    return res.status(400).json({ error: 'Radius must be between 50 and 20000 metres.' });
  }

  const distanceSql = `(6371000 * acos(least(1,
      cos(radians($1)) * cos(radians(i.latitude)) *
      cos(radians(i.longitude) - radians($2)) +
      sin(radians($1)) * sin(radians(i.latitude)))))`;

  const incidents = await rows(
    `SELECT i.incident_id, i.tracking_code, i.title, i.latitude, i.longitude,
            i.status, i.occurred_at, i.created_at,
            c.category_id, c.name AS category_name, c.slug AS category_slug, c.color AS category_color,
            ${distanceSql} AS distance_metres
     FROM incidents i
     JOIN categories c ON c.category_id = i.category_id
     WHERE i.status IN ('verified', 'investigating', 'resolved')
       AND c.is_sensitive = FALSE
       AND ${distanceSql} <= $3
     ORDER BY distance_metres ASC
     LIMIT 100`,
    [lat, lng, radius],
  );

  res.json({
    radius,
    count: incidents.length,
    incidents: incidents.map((row) => ({
      ...toPublicIncident(row),
      distanceMetres: Math.round(Number(row.distance_metres)),
    })),
  });
});

/** A citizen's own reports. */
router.get('/mine', requireAuth, async (req, res) => {
  const incidents = await rows(
    `SELECT i.incident_id, i.tracking_code, i.title, i.description, i.latitude, i.longitude,
            i.status, i.occurred_at, i.created_at, i.rejection_reason, i.is_anonymous,
            c.name AS category_name, c.slug AS category_slug, c.color AS category_color
     FROM incidents i JOIN categories c ON c.category_id = i.category_id
     WHERE i.user_id = $1
     ORDER BY i.created_at DESC
     LIMIT 100`,
    [req.user.user_id],
  );

  res.json({
    incidents: incidents.map((row) => ({
      id: row.incident_id,
      trackingCode: row.tracking_code,
      title: row.title,
      category: { name: row.category_name, slug: row.category_slug, color: row.category_color },
      status: row.status,
      latitude: generaliseCoordinate(row.latitude),
      longitude: generaliseCoordinate(row.longitude),
      area: nearestArea(Number(row.latitude), Number(row.longitude)),
      occurredAt: row.occurred_at,
      createdAt: row.created_at,
      rejectionReason: row.rejection_reason,
    })),
  });
});

/** Track a report with its code; returns status history without identity data. */
router.get('/track/:code', async (req, res) => {
  const code = normaliseTrackingCode(req.params.code);
  if (!/^KN[A-Z0-9]{8}$/.test(code)) {
    return res.status(400).json({ error: 'Enter a valid tracking code, for example KN7F2M9QX.' });
  }

  const incident = await one(
    `SELECT i.incident_id, i.tracking_code, i.title, i.status, i.latitude, i.longitude,
            i.occurred_at, i.created_at, i.updated_at, i.rejection_reason, i.is_anonymous,
            c.name AS category_name, c.slug AS category_slug, c.color AS category_color
     FROM incidents i JOIN categories c ON c.category_id = i.category_id
     WHERE i.tracking_code = $1`,
    [code],
  );

  if (!incident) {
    return res.status(404).json({ error: 'No report was found with that tracking code.' });
  }

  const history = await rows(
    `SELECT sl.old_status, sl.new_status, sl.note, sl.created_at, u.full_name AS officer
     FROM status_log sl
     LEFT JOIN users u ON u.user_id = sl.changed_by
     WHERE sl.incident_id = $1
     ORDER BY sl.created_at ASC, sl.log_id ASC`,
    [incident.incident_id],
  );

  res.json({
    incident: {
      trackingCode: incident.tracking_code,
      title: incident.title,
      category: {
        name: incident.category_name,
        slug: incident.category_slug,
        color: incident.category_color,
      },
      status: incident.status,
      latitude: generaliseCoordinate(incident.latitude),
      longitude: generaliseCoordinate(incident.longitude),
      area: nearestArea(Number(incident.latitude), Number(incident.longitude)),
      occurredAt: incident.occurred_at,
      createdAt: incident.created_at,
      updatedAt: incident.updated_at,
      rejectionReason: incident.rejection_reason,
      anonymous: Boolean(incident.is_anonymous),
    },
    history,
  });
});

export default router;
export { publicShape };
