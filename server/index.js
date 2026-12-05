import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import multer from 'multer';
import { z } from 'zod';
import { config } from './config.js';
import { closeDb, initSchema } from './db.js';
import { initRealtime } from './realtime.js';
import adminRoutes from './routes/admin.js';
import authRoutes from './routes/auth.js';
import incidentRoutes from './routes/incidents.js';
import notificationRoutes from './routes/notifications.js';
import publicRoutes from './routes/public.js';
import { seedDatabase } from './seed.js';
import { removeUploadedFiles } from './middleware/upload.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: [
          "'self'",
          'data:',
          'https://tile.openstreetmap.de',
          'https://tile.openstreetmap.org',
          'https://*.tile.openstreetmap.org',
        ],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
    hsts: config.isProduction,
  }),
);

app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 1000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again shortly.' },
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Try again in a few minutes.' },
});
const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many reports submitted from this network. Try again later.' },
});

app.use('/api', apiLimiter);
app.use('/api/auth', authLimiter);
app.use('/api/incidents', (req, res, next) =>
  req.method === 'POST' ? reportLimiter(req, res, next) : next(),
);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: Math.round(process.uptime()), env: config.nodeEnv });
});

app.use('/api/auth', authRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', publicRoutes);
app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));

const indexPath = path.join(config.clientDist, 'index.html');
if (fs.existsSync(indexPath)) {
  app.use(
    express.static(config.clientDist, {
      index: false,
      maxAge: '1y',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
      },
    }),
  );

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(indexPath);
  });
} else {
  app.get('/', (_req, res) => {
    res
      .status(503)
      .type('text')
      .send('The web client has not been built yet. Run "npm run build" and restart the server.');
  });
}

// Central error handler: validation and upload errors become clear 4xx responses.
app.use((error, req, res, _next) => {
  if (res.headersSent) return;

  if (req.files?.length) removeUploadedFiles(req.files);

  if (error instanceof z.ZodError) {
    return res.status(400).json({
      error: 'Please correct the highlighted fields.',
      details: error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  if (error instanceof multer.MulterError) {
    const messages = {
      LIMIT_FILE_SIZE: 'One of the files is larger than the 20 MB upload limit.',
      LIMIT_FILE_COUNT: `You can attach at most ${config.maxFiles} files.`,
      LIMIT_UNEXPECTED_FILE: 'Only JPEG, PNG, WebP, GIF, MP4, WebM and MOV files are accepted.',
    };
    return res.status(400).json({ error: messages[error.code] || 'The upload could not be accepted.' });
  }

  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body contains invalid JSON.' });
  }

  console.error('[kanowatch]', error);
  res.status(500).json({ error: 'Something went wrong on the server. Please try again.' });
});

await initSchema();
const seedResult = await seedDatabase();
if (seedResult.seeded) console.log(`[kanowatch] seeded ${seedResult.incidents} synthetic incidents`);

const server = http.createServer(app);
initRealtime(server);

server.listen(config.port, '0.0.0.0', () => {
  console.log(`[kanowatch] listening on http://0.0.0.0:${config.port} (${config.nodeEnv})`);
});

async function shutdown(signal) {
  console.log(`[kanowatch] ${signal} received, shutting down`);
  server.close();
  await closeDb().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export default app;
