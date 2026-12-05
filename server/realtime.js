import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import { config } from './config.js';
import { one } from './db.js';

let io = null;

/** Attach the WebSocket gateway to the HTTP server. */
export function initRealtime(httpServer) {
  io = new Server(httpServer, {
    serveClient: false,
    pingInterval: 25000,
    pingTimeout: 20000,
  });

  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) {
      socket.data.user = null;
      return next();
    }
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      const user = await one(
        'SELECT user_id, role, is_active FROM users WHERE user_id = $1',
        [payload.sub],
      );
      socket.data.user = user && user.is_active ? { id: user.user_id, role: user.role } : null;
    } catch {
      socket.data.user = null;
    }
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join('public-map');
    if (user) {
      socket.join(`user:${user.id}`);
      if (user.role === 'admin') socket.join('admins');
    }
    socket.emit('connected', { role: user?.role || 'public' });
  });

  return io;
}

/** Alert every connected administrator dashboard about a new report. */
export function emitNewIncident(payload) {
  io?.to('admins').emit('incident:new', payload);
}

/** Publish a newly verified incident to all map clients. */
export function emitIncidentPublished(payload) {
  io?.to('public-map').emit('incident:verified', payload);
}

/** Broadcast an update to the live map and the admin dashboards. */
export function emitIncidentUpdated(payload) {
  io?.to('public-map').emit('incident:updated', payload);
  io?.to('admins').emit('incident:updated', payload);
}

/** Deliver an in-app notification to one reporter. */
export function emitNotification(userId, payload) {
  io?.to(`user:${userId}`).emit('notification', payload);
}

/** Tell administrator dashboards that summary statistics changed. */
export function emitStatsChanged() {
  io?.to('admins').emit('stats:changed');
}
