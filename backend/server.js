import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import mongoose from 'mongoose';
import path from 'path';
import { fileURLToPath } from 'url';

import jwt from 'jsonwebtoken';
import connectDB from './config/db.js';
import { isConfigured as isCloudinaryConfigured } from './config/cloudinary.js';
import { initSocket, closeSocket } from './config/socket.js';
import { initCronJobs } from './services/cron.js';
import { initBiometricRealtimeSync, closeBiometricRealtimeSync } from './services/biometricRealtimeSync.js';
import { flushPendingBiometricSyncs } from './services/attendanceSync.js';
import { uploadToCloud } from './services/cloudStorage.js';
import { verifyFileMagicBytes } from './utils/fileValidation.js';
import { createLogger, requestLogger, printStartupBanner } from './utils/logger.js';

const serverLog = createLogger('SERVER');
const secLog = createLogger('SEC');

import authRoutes from './routes/auth.js';
import studentRoutes from './routes/students.js';
import studyMaterialRoutes from './routes/studyMaterials.js';
import feeRoutes from './routes/fees.js';
import classRoutes from './routes/classes.js';
import subjectRoutes from './routes/subjects.js';
import automationRoutes from './routes/automations.js';
import timetableRoutes from './routes/timetable.js';
import systemRoutes from './routes/system.js';
import specialBatchRoutes from './routes/specialBatches.js';
import biometricRoutes from './routes/biometric.js';
import platformRoutes from './routes/platform.js';
import errorHandler from './middleware/error.js';
import { protect, requireInstitution } from './middleware/auth.js';
import ChatMessage from './models/ChatMessage.js';
import ClassLevel from './models/ClassLevel.js';
import SpecialBatch from './models/SpecialBatch.js';
import Student from './models/Student.js';
import StudyMaterial from './models/StudyMaterial.js';
import User from './models/User.js';

// Fail fast if JWT_SECRET is missing or weak
if (!process.env.JWT_SECRET || typeof process.env.JWT_SECRET !== 'string' || process.env.JWT_SECRET.trim().length < 16) {
  serverLog.error('JWT_SECRET environment variable must be set and at least 16 characters long.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const server = http.createServer(app);
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

// ES Modules __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// CORS allowlist matching Socket.IO (never default to wide-open '*' in production)
const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(o => o.trim()).filter(Boolean)
  : (process.env.NODE_ENV === 'production'
    ? ['https://edustride.in', 'https://www.edustride.in']
    : '*');

// Bounded Map-based sliding-window rate limiter with 60s cleanup & OOM eviction cap
const createRateLimiter = ({ name = 'rate_limit', windowMs, maxRequests, message, keyGenerator = null, maxKeys = 50000 }) => {
  const hits = new Map(); // key -> number[] (timestamps)
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, timestamps] of hits.entries()) {
      const valid = timestamps.filter(ts => ts > cutoff);
      if (valid.length === 0) {
        hits.delete(k);
      } else {
        hits.set(k, valid);
      }
    }
  }, 60000);
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return (req, res, next) => {
    const key = (typeof keyGenerator === 'function' ? keyGenerator(req) : null)
      || req.ip
      || req.socket?.remoteAddress
      || 'unknown';
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (hits.get(key) || []).filter(ts => ts > cutoff);

    if (recent.length >= maxRequests) {
      secLog.warn('Rate limit exceeded', {
        limiter: name,
        key,
        method: req.method,
        path: req.originalUrl,
        reqId: req.requestId
      });
      return res.status(429).json({
        success: false,
        message: message || 'Too many requests, please try again later.'
      });
    }

    if (!hits.has(key) && hits.size >= maxKeys) {
      const oldestKey = hits.keys().next().value;
      if (oldestKey !== undefined) hits.delete(oldestKey);
    }

    recent.push(now);
    hits.set(key, recent);
    next();
  };
};

const loginRateLimiter = createRateLimiter({
  name: 'login',
  windowMs: 15 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many login attempts from this IP. Please try again after 15 minutes.'
});

const authSensitiveRateLimiter = createRateLimiter({
  name: 'auth_sensitive',
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many account security requests. Please try again shortly.'
});

const webhookRateLimiter = createRateLimiter({
  name: 'webhook',
  windowMs: 60 * 1000,
  maxRequests: 120,
  message: 'Webhook rate limit exceeded.'
});

const apkDownloadRateLimiter = createRateLimiter({
  name: 'apk_download',
  windowMs: 10 * 60 * 1000,
  maxRequests: 20,
  message: 'Too many APK download requests. Please try again shortly.'
});

const automationRateLimiter = createRateLimiter({
  name: 'automations',
  windowMs: 10 * 60 * 1000,
  maxRequests: 30,
  message: 'Too many automation or broadcast requests. Please wait a few minutes.'
});

const chatUploadRateLimiter = createRateLimiter({
  name: 'chat_upload',
  windowMs: 60 * 1000,
  maxRequests: 25,
  message: 'Too many chat file uploads. Please wait a moment.'
});

// Outer IP cap prevents unauthenticated callers from rotating x-device-id to bypass per-device limits
const biometricIpRateLimiter = createRateLimiter({
  name: 'biometric_ip',
  windowMs: 60 * 1000,
  maxRequests: 1500,
  message: 'Too many biometric requests from this network.'
});

// Keyed by x-device-id so multiple ESP32 scanners sharing a school Wi-Fi NAT IP never block each other during morning rush!
const biometricDeviceRateLimiter = createRateLimiter({
  name: 'biometric_device',
  windowMs: 60 * 1000,
  maxRequests: 480,
  keyGenerator: (req) => {
    const devId = req.headers['x-device-id'];
    if (typeof devId === 'string' && devId.trim()) {
      return `dev:${devId.trim().toUpperCase().slice(0, 64)}`;
    }
    return `ip:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  },
  message: 'Device request rate limit exceeded. Please slow down polling.'
});

// Baseline HTTP security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

// Request ID + structured HTTP monitoring
app.use(requestLogger);

// Middleware
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({
  verify: (req, res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/fees/webhook')) {
      req.rawBody = buf;
    }
  }
}));
app.use(express.urlencoded({ extended: true }));

// Guard /uploads against unauthenticated downloads of unpublished 'Drafting' handouts
app.use('/uploads', async (req, res, next) => {
  try {
    let decodedPath;
    try {
      decodedPath = decodeURIComponent(req.path || '/');
    } catch {
      return res.status(400).json({ success: false, message: 'Malformed upload path.' });
    }
    if (decodedPath.includes('\0') || decodedPath.includes('\\') || decodedPath.split('/').includes('..')) {
      return res.status(400).json({ success: false, message: 'Invalid upload path.' });
    }
    const normalizedSubPath = path.posix.normalize(decodedPath.startsWith('/') ? decodedPath : `/${decodedPath}`);
    const cleanRelPath = `/uploads${normalizedSubPath}`;
    if (!cleanRelPath.toLowerCase().startsWith('/uploads/avatars/') && !cleanRelPath.toLowerCase().startsWith('/uploads/institution_logos/')) {
      const escapedPath = cleanRelPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pathRegex = new RegExp(`^${escapedPath}$`, 'i');
      const [draftMaterial, draftBatchLesson] = await Promise.all([
        StudyMaterial.findOne({ file_url: pathRegex, status: 'Drafting' }).select('institution').lean(),
        SpecialBatch.findOne({ extra_lessons: { $elemMatch: { file_url: pathRegex, workflow_stage: 'Drafting' } } }).select('institution').lean()
      ]);
      const draftDoc = draftMaterial || draftBatchLesson;
      if (draftDoc) {
        let allowStaffDraft = false;
        const authHeader = req.headers.authorization || '';
        if (authHeader.startsWith('Bearer ')) {
          try {
            const token = authHeader.slice(7).trim();
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const requester = await User.findById(decoded.id)
              .select('role institution tokenVersion')
              .populate('institution', 'status')
              .lean();
            if (requester && (decoded.tv ?? 0) === (requester.tokenVersion || 0)) {
              if (requester.role === 'PlatformAdmin') {
                allowStaffDraft = true;
              } else if (
                (requester.role === 'SuperAdmin' || requester.role === 'Teacher') &&
                requester.institution?.status === 'Active' &&
                String(requester.institution._id) === String(draftDoc.institution)
              ) {
                allowStaffDraft = true;
              }
            }
          } catch {
            allowStaffDraft = false;
          }
        }
        if (!allowStaffDraft) {
          return res.status(403).json({
            success: false,
            message: 'Unpublished draft study materials are not publicly accessible.'
          });
        }
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}, express.static(path.join(__dirname, 'uploads'), {
  setHeaders: (res, filePath) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    const ext = path.extname(filePath).toLowerCase();
    const inlineImageExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
    if (!inlineImageExts.has(ext)) {
      res.setHeader('Content-Disposition', 'attachment');
    }
  }
}));

// Apply rate limiters on sensitive endpoints
app.use('/api/auth/login', loginRateLimiter);
app.use('/api/auth/register', authSensitiveRateLimiter);
app.use('/api/auth/change-password', authSensitiveRateLimiter);
app.use('/api/auth/users', authSensitiveRateLimiter);
app.use('/api/auth/reset-password', authSensitiveRateLimiter);
app.use('/api/automations', automationRateLimiter);
app.use('/api/fees/webhook', webhookRateLimiter);
app.use('/api/system/download-apk', apkDownloadRateLimiter);
app.use('/api/biometric/device', biometricIpRateLimiter, biometricDeviceRateLimiter);

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/students', studentRoutes);
app.use('/api/study-materials', studyMaterialRoutes);
app.use('/api/fees', feeRoutes);
app.use('/api/classes', classRoutes);
app.use('/api/subjects', subjectRoutes);
app.use('/api/automations', automationRoutes);
app.use('/api/timetable', timetableRoutes);
app.use('/api/system', systemRoutes);
app.use('/api/special-batches', specialBatchRoutes);
app.use('/api/biometric', biometricRoutes);
app.use('/api/platform', platformRoutes);

// Chat Attachment Upload Endpoint (multipart -> Cloudinary/local with magic-byte verification)
const chatUploadDir = path.join(__dirname, 'uploads', 'chat');
if (!fs.existsSync(chatUploadDir)) {
  fs.mkdirSync(chatUploadDir, { recursive: true });
}
const ALLOWED_CHAT_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.txt',
  '.webm', '.ogg', '.mp3', '.wav', '.m4a', '.mp4'
]);
const ALLOWED_CHAT_MIMES = new Set([
  'image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp',
  'application/pdf', 'text/plain',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/webm', 'video/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'video/mp4'
]);
const chatUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, chatUploadDir),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase();
      cb(null, `chat-${crypto.randomUUID()}${ext}`);
    }
  }),
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const mime = (file.mimetype || '').split(';')[0].trim().toLowerCase();
    if (ALLOWED_CHAT_EXTS.has(ext) && ALLOWED_CHAT_MIMES.has(mime)) {
      cb(null, true);
    } else {
      const err = new Error('Unsupported attachment type');
      err.statusCode = 400;
      cb(err, false);
    }
  },
  limits: { fileSize: 5 * 1024 * 1024 }
});

app.post('/api/chats/upload', protect, requireInstitution, chatUploadRateLimiter, chatUpload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      res.status(400);
      throw new Error('No attachment file provided');
    }
    if (!verifyFileMagicBytes(req.file.path, req.file.originalname)) {
      try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
      res.status(400);
      throw new Error('Uploaded file content does not match its declared type');
    }
    const uploadedUrl = await uploadToCloud(req.file.path, 'chat_attachments');
    res.status(201).json({
      success: true,
      url: uploadedUrl,
      fileName: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size
    });
  } catch (error) {
    if (req.file && fs.existsSync(req.file.path)) {
      try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
    }
    next(error);
  }
});

// Chat History Router (authenticated + RBAC + tenant-enforced)
app.get('/api/chats/:class_level', protect, requireInstitution, async (req, res, next) => {
  try {
    const rawParam = String(req.params.class_level || '').trim();
    if (!rawParam) {
      return res.status(400).json({ success: false, message: 'Invalid class level or special batch room' });
    }

    const upperParam = rawParam.toUpperCase();
    let isValidRoom = false;
    let roomQuery = null;

    if (upperParam === 'ALL') {
      if (req.user.role !== 'SuperAdmin' && req.user.role !== 'Teacher' && req.user.role !== 'PlatformAdmin') {
        return res.status(403).json({ success: false, message: 'Not authorized to access the broadcast channel history' });
      }
      isValidRoom = true;
      roomQuery = { institution: req.institutionId, class_level: 'ALL' };
    }

    // Check standard class level first within institution
    const classExists = !isValidRoom
      ? await ClassLevel.findOne({ institution: req.institutionId, name: upperParam })
      : null;
    if (classExists) {
      isValidRoom = true;
      if (req.user.role === 'Student') {
        const studentProfile = req.user.studentProfile
          ? await Student.findOne({ _id: req.user.studentProfile, institution: req.institutionId }).select('class_level').lean()
          : null;
        const ownClass = studentProfile?.class_level?.trim().toUpperCase();
        if (!ownClass || ownClass !== upperParam) {
          return res.status(403).json({ success: false, message: 'Not authorized to access this class chat' });
        }
      }
      roomQuery = { institution: req.institutionId, class_level: { $in: [rawParam, upperParam] } };
    } else if (!isValidRoom) {
      let cleanBatchId = rawParam;
      if (/^batch_/i.test(rawParam)) {
        cleanBatchId = rawParam.slice(6);
      }
      if (/^[0-9a-fA-F]{24}$/.test(cleanBatchId)) {
        const batchExists = await SpecialBatch.findOne({ _id: cleanBatchId, institution: req.institutionId }).select('_id students').lean();
        if (batchExists) {
          isValidRoom = true;
          if (req.user.role === 'Student') {
            const ownStudentId = req.user.studentProfile?.toString() || '';
            const isMember = ownStudentId && Array.isArray(batchExists.students)
              && batchExists.students.some(s => String(s) === ownStudentId);
            if (!isMember) {
              return res.status(403).json({ success: false, message: 'Not authorized to access this special batch chat' });
            }
          }
          const normalizedBatchRoom = `BATCH_${cleanBatchId}`;
          roomQuery = { institution: req.institutionId, class_level: { $in: [normalizedBatchRoom, rawParam, cleanBatchId] } };
        }
      }
    }

    if (!isValidRoom || !roomQuery) {
      return res.status(400).json({ success: false, message: 'Invalid class level or special batch room' });
    }

    const latestMessages = await ChatMessage.find(roomQuery)
      .populate('reply_to')
      .sort({ created_at: -1 })
      .limit(100);

    const messages = latestMessages.reverse();

    res.json({ success: true, data: messages });
  } catch (error) {
    next(error);
  }
});

// Base Route & Render Health Check
app.get('/', (req, res) => {
  res.send('Institutional ERP & LMS Server is running...');
});

app.get('/healthz', (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    ok: dbReady,
    db: dbReady ? 'connected' : 'disconnected',
    uptimeSeconds: Math.round(process.uptime())
  });
});

// Centralized error handler
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

process.on('unhandledRejection', (reason) => {
  serverLog.error('Unhandled promise rejection', { err: reason });
});

process.on('uncaughtException', (err) => {
  serverLog.error('Uncaught exception — exiting', { err });
  process.exit(1);
});

const startServer = async () => {
  if (process.env.NODE_ENV === 'production' && !isCloudinaryConfigured) {
    serverLog.warn('Cloudinary not configured in production; local /uploads is ephemeral on Render');
  }
  await connectDB();
  initSocket(server);
  initBiometricRealtimeSync();
  initCronJobs();

  server.listen(PORT, () => {
    printStartupBanner('EduStride Backend Ready', [
      ['Environment', process.env.NODE_ENV || 'development'],
      ['Server', `http://localhost:${PORT}`],
      ['Database', `${mongoose.connection.host || 'localhost'}/${mongoose.connection.name || 'unknown'}`],
      ['Storage', isCloudinaryConfigured ? 'Cloudinary' : 'Local /uploads'],
      ['CORS', Array.isArray(allowedOrigins) ? allowedOrigins.join(', ') : allowedOrigins],
      ['Logging', `level=${process.env.LOG_LEVEL || 'info'} format=${process.env.LOG_FORMAT || 'pretty'} tz=IST`]
    ]);
  });
};

const shutdown = async (signal) => {
  serverLog.info('Graceful shutdown initiated', { signal });
  const forceTimer = setTimeout(() => {
    serverLog.error('Forced exit after shutdown timeout');
    process.exit(1);
  }, 10000);
  forceTimer.unref();

  try {
    await flushPendingBiometricSyncs();
    await closeBiometricRealtimeSync();
    await closeSocket();
    await new Promise((resolve) => server.close(() => resolve()));
    await mongoose.connection.close().catch(() => {});
    serverLog.info('Server, Socket.IO, and MongoDB closed cleanly');
    process.exit(0);
  } catch (err) {
    serverLog.error('Shutdown error', { err });
    process.exit(1);
  }
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

startServer().catch((err) => {
  serverLog.error('Startup fatal error', { err });
  process.exit(1);
});
