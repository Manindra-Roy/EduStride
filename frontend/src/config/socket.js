import io from 'socket.io-client';
import { createFrontendLogger } from '../utils/logger';

const socketLog = createFrontendLogger('SOCKET');
const socketUrl = import.meta.env.VITE_API_URL || window.location.origin;

export const socket = io(socketUrl, {
  autoConnect: false,
  transports: ['polling', 'websocket'],
  auth: (cb) => {
    cb({
      token: localStorage.getItem('token') || '',
      institutionId: localStorage.getItem('edustride_active_institution_id') || ''
    });
  }
});

socket.on('connect', () => {
  socketLog.info('Connected', { id: socket.id });
});

socket.on('disconnect', (reason) => {
  socketLog.warn('Disconnected', { reason });
});

socket.on('connect_error', (err) => {
  socketLog.error('Connection error', { message: err?.message || String(err) });
});

socket.io.on('reconnect_attempt', (attempt) => {
  socketLog.debug('Reconnect attempt', { attempt });
});

socket.io.on('reconnect', (attempt) => {
  socketLog.info('Reconnected', { attempt, id: socket.id });
});
