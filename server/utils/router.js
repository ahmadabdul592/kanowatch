import { Router } from 'express';

/**
 * Express 4 does not catch rejected promises from async route handlers.
 * This router wraps every handler so a thrown or rejected error reaches the
 * central error middleware instead of terminating the process.
 */
function wrap(handler) {
  if (typeof handler !== 'function') return handler;
  if (handler.length === 4) return handler; // error-handling middleware
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

export function createRouter() {
  const router = Router();
  for (const method of ['use', 'get', 'post', 'put', 'patch', 'delete', 'all']) {
    const original = router[method].bind(router);
    router[method] = (...args) => original(...args.map(wrap));
  }
  return router;
}
