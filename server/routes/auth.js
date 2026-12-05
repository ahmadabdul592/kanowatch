import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { one } from '../db.js';
import { requireAuth } from '../middleware/auth.js';
import { createRouter } from '../utils/router.js';

const router = createRouter();

const loginAttempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const registerSchema = z.object({
  full_name: z.string().trim().min(2, 'Enter your full name.').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email address.').max(150),
  phone: z
    .string()
    .trim()
    .max(20)
    .regex(/^[0-9+\-\s()]*$/, 'Enter a valid phone number.')
    .optional()
    .or(z.literal('')),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(72, 'Password is too long.')
    .regex(/[A-Za-z]/, 'Password must include a letter.')
    .regex(/[0-9]/, 'Password must include a number.'),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address.'),
  password: z.string().min(1, 'Enter your password.'),
});

function publicUser(user) {
  return {
    id: user.user_id,
    fullName: user.full_name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    createdAt: user.created_at,
  };
}

function issueToken(user) {
  return jwt.sign({ sub: user.user_id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

function attemptState(email) {
  const record = loginAttempts.get(email);
  if (!record) return { count: 0, first: 0, lockedUntil: 0 };
  if (Date.now() - record.first > WINDOW_MS && record.lockedUntil < Date.now()) {
    loginAttempts.delete(email);
    return { count: 0, first: 0, lockedUntil: 0 };
  }
  return record;
}

router.post('/register', async (req, res) => {
  const data = registerSchema.parse(req.body);
  const existing = await one('SELECT user_id FROM users WHERE email = $1', [data.email]);
  if (existing) {
    return res.status(409).json({ error: 'An account with this email already exists.' });
  }
  const passwordHash = await bcrypt.hash(data.password, 12);
  const user = await one(
    `INSERT INTO users (full_name, email, phone, password_hash, role)
     VALUES ($1, $2, $3, $4, 'citizen')
     RETURNING user_id, full_name, email, phone, role, created_at`,
    [data.full_name, data.email, data.phone || null, passwordHash],
  );
  res.status(201).json({ token: issueToken(user), user: publicUser(user) });
});

router.post('/login', async (req, res) => {
  const data = loginSchema.parse(req.body);
  const state = attemptState(data.email);

  if (state.lockedUntil > Date.now()) {
    const minutes = Math.ceil((state.lockedUntil - Date.now()) / 60000);
    return res.status(429).json({
      error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
    });
  }

  const user = await one('SELECT * FROM users WHERE email = $1', [data.email]);
  const valid = user ? await bcrypt.compare(data.password, user.password_hash) : false;

  if (!valid) {
    const next = {
      count: state.count + 1,
      first: state.first || Date.now(),
      lockedUntil: 0,
    };
    if (next.count >= MAX_ATTEMPTS) next.lockedUntil = Date.now() + WINDOW_MS;
    loginAttempts.set(data.email, next);
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  if (!user.is_active) {
    return res.status(403).json({ error: 'This account has been deactivated. Contact an administrator.' });
  }

  loginAttempts.delete(data.email);
  res.json({ token: issueToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth, async (req, res) => {
  const unread = await one(
    'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [req.user.user_id],
  );
  res.json({ user: publicUser(req.user), unreadNotifications: unread.count });
});

export default router;
