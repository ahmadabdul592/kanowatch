import { requireAuth } from '../middleware/auth.js';
import { one, rows } from '../db.js';
import { createRouter } from '../utils/router.js';

const router = createRouter();

router.use(requireAuth);

router.get('/', async (req, res) => {
  const notifications = await rows(
    `SELECT n.notification_id, n.incident_id, n.message, n.is_read, n.created_at,
            i.tracking_code, i.title, i.status
     FROM notifications n
     LEFT JOIN incidents i ON i.incident_id = n.incident_id
     WHERE n.user_id = $1
     ORDER BY n.created_at DESC
     LIMIT 50`,
    [req.user.user_id],
  );
  const unread = await one(
    'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [req.user.user_id],
  );
  res.json({
    unread: unread.count,
    notifications: notifications.map((row) => ({
      id: row.notification_id,
      incidentId: row.incident_id,
      title: row.title,
      trackingCode: row.tracking_code,
      incidentStatus: row.status,
      message: row.message,
      isRead: row.is_read,
      createdAt: row.created_at,
    })),
  });
});

router.patch('/:id/read', async (req, res) => {
  const updated = await one(
    `UPDATE notifications SET is_read = TRUE
     WHERE notification_id = $1 AND user_id = $2 RETURNING notification_id`,
    [req.params.id, req.user.user_id],
  );
  if (!updated) return res.status(404).json({ error: 'Notification not found.' });
  res.json({ ok: true });
});

router.post('/read-all', async (req, res) => {
  await one(
    'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE RETURNING notification_id',
    [req.user.user_id],
  );
  res.json({ ok: true });
});

export default router;
