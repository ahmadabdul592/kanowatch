import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config.js';
import { one, rows, transaction } from '../db.js';
import { requireAdmin } from '../middleware/auth.js';
import {
  emitIncidentPublished,
  emitIncidentUpdated,
  emitNotification,
  emitStatsChanged,
} from '../realtime.js';
import { nearestArea } from '../utils/areas.js';
import { generaliseCoordinate, PUBLIC_STATUSES, toAdminIncident } from '../utils/presenters.js';
import { createRouter } from '../utils/router.js';

const router = createRouter();
router.use(requireAdmin);

const TRANSITIONS = {
  pending: ['verified', 'rejected'],
  verified: ['investigating', 'resolved'],
  investigating: ['resolved'],
  resolved: [],
  rejected: [],
};

const statusSchema = z.object({
  status: z.enum(['verified', 'rejected', 'investigating', 'resolved']),
  reason: z.string().trim().max(500).optional(),
  note: z.string().trim().max(500).optional(),
});

function slugify(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

async function loadIncident(incidentId) {
  const row = await one(
    `SELECT i.*, c.name AS category_name, c.slug AS category_slug, c.color AS category_color,
            c.is_sensitive,
            u.full_name AS reporter_name, u.email AS reporter_email, u.phone AS reporter_phone,
            v.full_name AS verified_by_name
     FROM incidents i
     JOIN categories c ON c.category_id = i.category_id
     LEFT JOIN users u ON u.user_id = i.user_id
     LEFT JOIN users v ON v.user_id = i.verified_by
     WHERE i.incident_id = $1`,
    [incidentId],
  );
  if (!row) return null;
  const media = await rows(
    'SELECT * FROM incident_media WHERE incident_id = $1 ORDER BY created_at ASC',
    [incidentId],
  );
  const history = await rows(
    `SELECT sl.log_id, sl.old_status, sl.new_status, sl.note, sl.created_at, u.full_name AS actor
     FROM status_log sl LEFT JOIN users u ON u.user_id = sl.changed_by
     WHERE sl.incident_id = $1 ORDER BY sl.created_at ASC, sl.log_id ASC`,
    [incidentId],
  );
  return { ...toAdminIncident(row, media), history };
}

/** Moderation queue with filters and status counts. */
router.get('/incidents', async (req, res) => {
  const conditions = [];
  const params = [];

  if (req.query.status && req.query.status !== 'all') {
    const status = String(req.query.status);
    if (!['pending', 'verified', 'investigating', 'resolved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Unknown status filter.' });
    }
    params.push(status);
    conditions.push(`i.status = $${params.length}`);
  }
  if (req.query.category) {
    params.push(String(req.query.category));
    conditions.push(`c.slug = $${params.length}`);
  }
  if (req.query.q) {
    params.push(`%${String(req.query.q).slice(0, 100)}%`);
    conditions.push(`(i.title ILIKE $${params.length} OR i.tracking_code ILIKE $${params.length})`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(Number(req.query.limit) || 60, 1), 200);

  const incidents = await rows(
    `SELECT i.*, c.name AS category_name, c.slug AS category_slug, c.color AS category_color,
            c.is_sensitive,
            u.full_name AS reporter_name, u.email AS reporter_email, u.phone AS reporter_phone,
            v.full_name AS verified_by_name,
            (SELECT COUNT(*)::int FROM incident_media m WHERE m.incident_id = i.incident_id) AS media_count
     FROM incidents i
     JOIN categories c ON c.category_id = i.category_id
     LEFT JOIN users u ON u.user_id = i.user_id
     LEFT JOIN users v ON v.user_id = i.verified_by
     ${where}
     ORDER BY (i.status = 'pending') DESC, i.created_at DESC
     LIMIT ${limit}`,
    params,
  );

  const counts = await rows('SELECT status, COUNT(*)::int AS count FROM incidents GROUP BY status');
  const countMap = Object.fromEntries(counts.map((row) => [row.status, row.count]));
  const total = Object.values(countMap).reduce((sum, value) => sum + value, 0);
  countMap.all = total;

  res.json({
    counts: countMap,
    incidents: incidents.map((row) => ({
      ...toAdminIncident(row),
      mediaCount: row.media_count,
    })),
  });
});

router.get('/incidents/:id', async (req, res) => {
  const incident = await loadIncident(req.params.id);
  if (!incident) return res.status(404).json({ error: 'Incident not found.' });
  res.json({ incident });
});

/** Verify, reject, investigate or resolve an incident. */
router.patch('/incidents/:id/status', async (req, res) => {
  const data = statusSchema.parse(req.body);

  const result = await transaction(async (tx) => {
    const found = await tx.query('SELECT * FROM incidents WHERE incident_id = $1 FOR UPDATE', [
      req.params.id,
    ]);
    const incident = found.rows[0];
    if (!incident) return { error: 'notfound' };

    if (!TRANSITIONS[incident.status]?.includes(data.status)) {
      return { error: 'transition', current: incident.status };
    }

    if (data.status === 'rejected' && (!data.reason || data.reason.length < 5)) {
      return { error: 'reason' };
    }

    const verifying = data.status === 'verified';
    const updated = await tx.query(
      `UPDATE incidents
       SET status = $1::varchar,
           rejection_reason = $2::text,
           verified_by = COALESCE($3::uuid, verified_by),
           verified_at = COALESCE($4::timestamptz, verified_at),
           updated_at = now()
       WHERE incident_id = $5
       RETURNING *`,
      [
        data.status,
        data.status === 'rejected' ? data.reason : null,
        verifying ? req.user.user_id : null,
        verifying ? new Date().toISOString() : null,
        incident.incident_id,
      ],
    );

    await tx.query(
      `INSERT INTO status_log (incident_id, changed_by, old_status, new_status, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        incident.incident_id,
        req.user.user_id,
        incident.status,
        data.status,
        data.note || (data.status === 'rejected' ? data.reason : null) || null,
      ],
    );

    let notification = null;
    if (incident.user_id) {
      const verb = {
        verified: 'was verified and published to the live map',
        rejected: 'was reviewed and rejected',
        investigating: 'is now under investigation',
        resolved: 'has been marked as resolved',
      }[data.status];
      const message = `Your report ${incident.tracking_code} ${verb}.`;
      notification = await tx.query(
        `INSERT INTO notifications (user_id, incident_id, message)
         VALUES ($1, $2, $3) RETURNING notification_id, created_at`,
        [incident.user_id, incident.incident_id, message],
      );
      notification = { ...notification.rows[0], userId: incident.user_id, message };
    }

    return { incident: updated.rows[0], notification };
  });

  if (result.error === 'notfound') return res.status(404).json({ error: 'Incident not found.' });
  if (result.error === 'transition') {
    return res.status(409).json({
      error: `An incident that is ${result.current} cannot be changed to ${data.status}.`,
    });
  }
  if (result.error === 'reason') {
    return res.status(400).json({ error: 'A rejection reason of at least 5 characters is required.' });
  }

  const detail = await loadIncident(req.params.id);

  if (PUBLIC_STATUSES.includes(data.status)) {
    emitIncidentPublished({
      id: detail.id,
      title: detail.title,
      category: detail.category,
      status: detail.status,
      latitude: generaliseCoordinate(detail.latitude),
      longitude: generaliseCoordinate(detail.longitude),
      area: detail.area,
      occurredAt: detail.occurredAt,
      createdAt: detail.createdAt,
    });
    emitIncidentUpdated({
      id: detail.id,
      status: detail.status,
      category: detail.category,
      area: detail.area,
      latitude: detail.latitude,
      longitude: detail.longitude,
    });
  } else {
    emitIncidentUpdated({ id: detail.id, status: detail.status });
  }

  if (result.notification) {
    emitNotification(result.notification.userId, {
      id: result.notification.notification_id,
      message: result.notification.message,
      incidentId: detail.id,
      createdAt: result.notification.created_at,
    });
  }
  emitStatsChanged();

  res.json({ incident: detail });
});

/** Summary statistics, trends, area breakdown and hot-spot clusters. */
router.get('/stats', async (_req, res) => {
  const statusRows = await rows(
    'SELECT status, COUNT(*)::int AS count FROM incidents GROUP BY status',
  );
  const byStatus = Object.fromEntries(statusRows.map((row) => [row.status, row.count]));
  const total = Object.values(byStatus).reduce((sum, value) => sum + value, 0);

  const categoryRows = await rows(
    `SELECT c.name, c.color, c.is_sensitive, COUNT(i.incident_id)::int AS count
     FROM categories c
     LEFT JOIN incidents i ON i.category_id = c.category_id
     GROUP BY c.category_id, c.name, c.color, c.is_sensitive
     ORDER BY count DESC, c.name ASC`,
  );

  const recent = await one(
    `SELECT COUNT(*)::int AS last_30_days,
            COUNT(*) FILTER (WHERE status IN ('verified', 'investigating', 'resolved'))::int AS published
     FROM incidents WHERE created_at >= now() - interval '30 days'`,
  );

  const dailyRows = await rows(
    `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            COUNT(i.incident_id)::int AS count
     FROM generate_series(current_date - interval '13 days', current_date, interval '1 day') AS d(day)
     LEFT JOIN incidents i
       ON i.created_at >= d.day AND i.created_at < d.day + interval '1 day'
     GROUP BY d.day ORDER BY d.day ASC`,
  );

  const activityRows = await rows(
    `SELECT i.incident_id, i.latitude, i.longitude, i.status, i.occurred_at,
            c.name AS category_name, c.color
     FROM incidents i JOIN categories c ON c.category_id = i.category_id
     WHERE i.status <> 'rejected'`,
  );

  const areaCounts = new Map();
  const hourCounts = Array.from({ length: 24 }, () => 0);
  const clusters = new Map();

  for (const row of activityRows) {
    const lat = Number(row.latitude);
    const lng = Number(row.longitude);
    const area = nearestArea(lat, lng);
    areaCounts.set(area, (areaCounts.get(area) || 0) + 1);
    hourCounts[new Date(row.occurred_at).getHours()] += 1;

    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const cluster = clusters.get(key) || {
      key,
      latitude: lat.toFixed(3),
      longitude: lng.toFixed(3),
      count: 0,
      categories: {},
      open: 0,
    };
    cluster.count += 1;
    cluster.categories[row.category_name] = (cluster.categories[row.category_name] || 0) + 1;
    if (row.status === 'verified' || row.status === 'investigating') cluster.open += 1;
    clusters.set(key, cluster);
  }

  const hotspots = [...clusters.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((cluster) => {
      const dominant = Object.entries(cluster.categories).sort((a, b) => b[1] - a[1])[0];
      return {
        latitude: Number(cluster.latitude),
        longitude: Number(cluster.longitude),
        count: cluster.count,
        open: cluster.open,
        area: nearestArea(Number(cluster.latitude), Number(cluster.longitude)),
        topCategory: dominant ? dominant[0] : null,
        radiusMetres: Math.round(80 + cluster.count * 12),
      };
    });

  res.json({
    totals: {
      total,
      pending: byStatus.pending || 0,
      verified: byStatus.verified || 0,
      investigating: byStatus.investigating || 0,
      resolved: byStatus.resolved || 0,
      rejected: byStatus.rejected || 0,
      last30Days: recent?.last_30_days || 0,
      published: recent?.published || 0,
    },
    byStatus,
    byCategory: categoryRows,
    byArea: [...areaCounts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    byHour: hourCounts,
    daily: dailyRows,
    hotspots,
  });
});

/** Recent status changes for the audit trail. */
router.get('/activity', async (_req, res) => {
  const activity = await rows(
    `SELECT sl.log_id, sl.old_status, sl.new_status, sl.note, sl.created_at,
            i.tracking_code, i.title, u.full_name AS actor
     FROM status_log sl
     JOIN incidents i ON i.incident_id = sl.incident_id
     LEFT JOIN users u ON u.user_id = sl.changed_by
     ORDER BY sl.created_at DESC, sl.log_id DESC
     LIMIT 40`,
  );
  res.json({ activity });
});

router.get('/users', async (req, res) => {
  const params = [];
  let where = '';
  if (req.query.q) {
    params.push(`%${String(req.query.q).slice(0, 100)}%`);
    where = `WHERE full_name ILIKE $1 OR email ILIKE $1`;
  }
  const users = await rows(
    `SELECT user_id, full_name, email, phone, role, is_active, created_at
     FROM users ${where} ORDER BY created_at DESC LIMIT 200`,
    params,
  );
  res.json({
    users: users.map((row) => ({
      id: row.user_id,
      fullName: row.full_name,
      email: row.email,
      phone: row.phone,
      role: row.role,
      isActive: row.is_active,
      createdAt: row.created_at,
    })),
  });
});

const userUpdateSchema = z.object({
  role: z.enum(['citizen', 'admin']).optional(),
  is_active: z.boolean().optional(),
});

router.patch('/users/:id', async (req, res) => {
  const data = userUpdateSchema.parse(req.body);
  if (req.params.id === req.user.user_id) {
    return res.status(400).json({ error: 'You cannot change your own role or account status.' });
  }
  const updated = await one(
    `UPDATE users SET role = COALESCE($1, role), is_active = COALESCE($2, is_active)
     WHERE user_id = $3 RETURNING user_id, full_name, email, phone, role, is_active, created_at`,
    [data.role ?? null, data.is_active ?? null, req.params.id],
  );
  if (!updated) return res.status(404).json({ error: 'User not found.' });
  res.json({
    user: {
      id: updated.user_id,
      fullName: updated.full_name,
      email: updated.email,
      phone: updated.phone,
      role: updated.role,
      isActive: updated.is_active,
      createdAt: updated.created_at,
    },
  });
});

router.get('/categories', async (_req, res) => {
  const categories = await rows(
    `SELECT c.*, (SELECT COUNT(*)::int FROM incidents i WHERE i.category_id = c.category_id) AS incident_count
     FROM categories c ORDER BY c.name ASC`,
  );
  res.json({
    categories: categories.map((row) => ({
      id: row.category_id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      color: row.color,
      sensitive: row.is_sensitive,
      active: row.is_active,
      incidentCount: row.incident_count,
    })),
  });
});

const categorySchema = z.object({
  name: z.string().trim().min(3).max(60),
  description: z.string().trim().max(255).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a valid colour.').optional(),
  is_sensitive: z.boolean().optional(),
});

router.post('/categories', async (req, res) => {
  const data = categorySchema.parse(req.body);
  const slug = slugify(data.name);
  if (!slug) return res.status(400).json({ error: 'Choose a category name with letters or numbers.' });
  const clash = await one('SELECT category_id FROM categories WHERE slug = $1 OR lower(name) = lower($2)', [
    slug,
    data.name,
  ]);
  if (clash) return res.status(409).json({ error: 'That category already exists.' });
  const created = await one(
    `INSERT INTO categories (name, slug, description, color, is_sensitive)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING category_id, name, slug, description, color, is_sensitive, is_active`,
    [data.name, slug, data.description || null, data.color || '#64748b', data.is_sensitive || false],
  );
  res.status(201).json({
    category: {
      id: created.category_id,
      name: created.name,
      slug: created.slug,
      description: created.description,
      color: created.color,
      sensitive: created.is_sensitive,
      active: created.is_active,
      incidentCount: 0,
    },
  });
});

const categoryPatchSchema = z.object({
  name: z.string().trim().min(3).max(60).optional(),
  description: z.string().trim().max(255).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  is_sensitive: z.boolean().optional(),
  is_active: z.boolean().optional(),
});

router.patch('/categories/:id', async (req, res) => {
  const data = categoryPatchSchema.parse(req.body);
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Invalid category.' });
  const updated = await one(
    `UPDATE categories
     SET name = COALESCE($1, name),
         slug = COALESCE($2, slug),
         description = COALESCE($3, description),
         color = COALESCE($4, color),
         is_sensitive = COALESCE($5, is_sensitive),
         is_active = COALESCE($6, is_active)
     WHERE category_id = $7
     RETURNING category_id, name, slug, description, color, is_sensitive, is_active`,
    [
      data.name ?? null,
      data.name ? slugify(data.name) : null,
      data.description ?? null,
      data.color ?? null,
      data.is_sensitive ?? null,
      data.is_active ?? null,
      id,
    ],
  );
  if (!updated) return res.status(404).json({ error: 'Category not found.' });
  res.json({
    category: {
      id: updated.category_id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      color: updated.color,
      sensitive: updated.is_sensitive,
      active: updated.is_active,
    },
  });
});

/** Evidence files are private: streamed only to authenticated administrators. */
router.get('/media/:mediaId', async (req, res) => {
  const media = await one('SELECT * FROM incident_media WHERE media_id = $1', [req.params.mediaId]);
  if (!media) return res.status(404).json({ error: 'File not found.' });

  const filePath = path.join(config.uploadDir, media.stored_name);
  if (!filePath.startsWith(config.uploadDir) || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found on the server.' });
  }

  res.setHeader('Content-Type', media.mime_type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${media.original_name.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
  );
  res.setHeader('Cache-Control', 'private, max-age=300');
  fs.createReadStream(filePath).pipe(res);
});

export default router;
