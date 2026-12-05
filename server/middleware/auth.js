import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { one } from '../db.js';

function readToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  return null;
}

async function resolveUser(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await one(
      'SELECT user_id, full_name, email, phone, role, is_active FROM users WHERE user_id = $1',
      [payload.sub],
    );
    if (!user || !user.is_active) return null;
    return user;
  } catch {
    return null;
  }
}

/** Require a valid, active account. */
export async function requireAuth(req, res, next) {
  const user = await resolveUser(readToken(req));
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  req.user = user;
  next();
}

/** Require an administrator account. */
export async function requireAdmin(req, res, next) {
  const user = await resolveUser(readToken(req));
  if (!user) return res.status(401).json({ error: 'Authentication required.' });
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator access is required.' });
  }
  req.user = user;
  next();
}

/** Attach req.user when a valid token is present, but never reject. */
export async function optionalAuth(req, _res, next) {
  req.user = await resolveUser(readToken(req));
  next();
}
