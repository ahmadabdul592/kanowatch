import { one, rows } from '../db.js';
import { PUBLIC_STATUSES } from '../utils/presenters.js';
import { createRouter } from '../utils/router.js';

const router = createRouter();

/** Active categories used by the report form and filters. */
router.get('/categories', async (_req, res) => {
  const categories = await rows(
    `SELECT category_id, name, slug, description, color, is_sensitive, is_active
     FROM categories WHERE is_active = TRUE ORDER BY name ASC`,
  );
  res.json({
    categories: categories.map((row) => ({
      id: row.category_id,
      name: row.name,
      slug: row.slug,
      description: row.description,
      color: row.color,
      sensitive: row.is_sensitive,
    })),
  });
});

/** Public summary statistics. Sensitive categories are only counted in aggregate. */
router.get('/stats', async (_req, res) => {
  const publicStatusSql = `status IN (${PUBLIC_STATUSES.map((s) => `'${s}'`).join(', ')})`;

  const totals = await one(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE occurred_at >= now() - interval '7 days')::int AS last_7_days,
            COUNT(*) FILTER (WHERE status = 'resolved')::int AS resolved
     FROM incidents
     WHERE ${publicStatusSql} AND category_id NOT IN (SELECT category_id FROM categories WHERE is_sensitive)`,
  );

  const byCategory = await rows(
    `SELECT c.name, c.color, COUNT(i.incident_id)::int AS count
     FROM categories c
     JOIN incidents i ON i.category_id = c.category_id AND ${publicStatusSql.replace(
       'status',
       'i.status',
     )}
     GROUP BY c.category_id, c.name, c.color
     HAVING COUNT(i.incident_id) > 0
     ORDER BY count DESC`,
  );

  const areas = await rows(
    `SELECT COUNT(DISTINCT round(latitude::numeric, 2))::int AS lat_buckets FROM incidents WHERE ${publicStatusSql}`,
  );

  res.json({
    total: totals?.total || 0,
    last7Days: totals?.last_7_days || 0,
    resolved: totals?.resolved || 0,
    byCategory,
    areaBuckets: areas[0]?.lat_buckets || 0,
  });
});

export default router;
