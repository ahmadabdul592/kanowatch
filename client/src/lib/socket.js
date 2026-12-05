import { io } from 'socket.io-client';

let socket = null;

/** Open (or replace) the realtime connection for the current session. */
export function connectSocket(token) {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  socket = io('/', {
    auth: token ? { token } : {},
    transports: ['websocket', 'polling'],
  });
  return socket;
}

export function getSocket() {
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
