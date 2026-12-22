import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { parseSlotStartMinutes, getISTParts } from '../services/attendanceSync.js';
import { verifyFileMagicBytes, isValidChatAttachmentContent } from '../utils/fileValidation.js';
import { escapeHtml } from '../utils/html.js';
import errorHandler from '../middleware/error.js';
import { authorize } from '../middleware/auth.js';
import { sanitizeMeta, sanitizeUrlPath, requestLogger, normalizeIp, formatDisplayUrl } from '../utils/logger.js';

test('parseSlotStartMinutes parses 12h AM/PM, 24h, noon, and midnight ranges accurately', () => {
  assert.equal(parseSlotStartMinutes('09:00 AM - 10:00 AM'), 540);
  assert.equal(parseSlotStartMinutes('12:00 - 01:00 PM'), 720);
  assert.equal(parseSlotStartMinutes('12:30 - 01:30 PM'), 750);
  assert.equal(parseSlotStartMinutes('11:00 - 12:00 PM'), 660);
  assert.equal(parseSlotStartMinutes('04:00 - 05:00 PM'), 960);
  assert.equal(parseSlotStartMinutes('11:00 - 01:00 PM'), 660);
  assert.equal(parseSlotStartMinutes('12:00 - 01:00 AM'), 0);
  assert.equal(parseSlotStartMinutes('16:30 - 17:30'), 990);
  assert.equal(parseSlotStartMinutes('not-a-time'), null);
});

test('getISTParts converts UTC timestamps to Asia/Kolkata (+05:30)', () => {
  // 2026-04-10T18:45:00Z => 2026-04-11 00:15 IST (Saturday)
  const ist = getISTParts(new Date('2026-04-10T18:45:00.000Z'));
  assert.equal(ist.dateStr, '2026-04-11');
  assert.equal(ist.monthStr, '2026-04');
  assert.equal(ist.time24Str, '00:15');
  assert.equal(ist.time12Str, '12:15 AM');
  assert.equal(ist.dayOfWeekName, 'Saturday');
});

test('verifyFileMagicBytes accepts genuine signatures and rejects spoofed polyglots', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edustride-test-'));
  try {
    const validPng = path.join(tmpDir, 'ok.png');
    fs.writeFileSync(validPng, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]));
    assert.equal(verifyFileMagicBytes(validPng, 'avatar.png'), true);

    const fakePng = path.join(tmpDir, 'fake.png');
    fs.writeFileSync(fakePng, '<script>alert(1)</script>');
    assert.equal(verifyFileMagicBytes(fakePng, 'avatar.png'), false);

    const validPdf = path.join(tmpDir, 'handout.pdf');
    fs.writeFileSync(validPdf, '%PDF-1.7\n1 0 obj\n');
    assert.equal(verifyFileMagicBytes(validPdf, 'handout.pdf'), true);

    const fakePdf = path.join(tmpDir, 'fake.pdf');
    fs.writeFileSync(fakePdf, '<html>not a pdf</html>');
    assert.equal(verifyFileMagicBytes(fakePdf, 'handout.pdf'), false);

    const validTxt = path.join(tmpDir, 'notes.txt');
    fs.writeFileSync(validTxt, 'Chapter 1: Algebra');
    assert.equal(verifyFileMagicBytes(validTxt, 'notes.txt'), true);

    const binTxt = path.join(tmpDir, 'binary.txt');
    fs.writeFileSync(binTxt, Buffer.from([0x4d, 0x5a, 0x00, 0x01]));
    assert.equal(verifyFileMagicBytes(binTxt, 'binary.txt'), false);

    const validXlsx = path.join(tmpDir, 'grades.xlsx');
    fs.writeFileSync(validXlsx, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]));
    assert.equal(verifyFileMagicBytes(validXlsx, 'grades.xlsx'), true);

    const validPpt = path.join(tmpDir, 'slides.ppt');
    fs.writeFileSync(validPpt, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00]));
    assert.equal(verifyFileMagicBytes(validPpt, 'slides.ppt'), true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('isValidChatAttachmentContent blocks XSS schemes and traversal while allowing safe uploads', () => {
  assert.equal(isValidChatAttachmentContent('/uploads/chat/uuid.png'), true);
  assert.equal(isValidChatAttachmentContent('/uploads/../server.js'), false);
  assert.equal(isValidChatAttachmentContent('https://res.cloudinary.com/demo/image/upload/a.jpg'), true);
  assert.equal(isValidChatAttachmentContent('http://insecure.example.com/a.jpg'), false);
  assert.equal(isValidChatAttachmentContent('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isValidChatAttachmentContent('data:audio/webm;codecs=opus;base64,GkXf'), true);
  assert.equal(isValidChatAttachmentContent('data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,UEsDBAo='), true);
  assert.equal(isValidChatAttachmentContent('data:application/vnd.openxmlformats-officedocument.presentationml.presentation;base64,UEsDBAo='), true);
  assert.equal(isValidChatAttachmentContent('data:image/svg+xml;base64,PHN2Zz4='), false);
  assert.equal(isValidChatAttachmentContent('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isValidChatAttachmentContent('javascript:alert(1)'), false);
});

test('escapeHtml neutralizes HTML/attribute injection vectors', () => {
  assert.equal(
    escapeHtml('<img src="x" onerror=\'alert(1)\'>&'),
    '&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;'
  );
});

test('errorHandler masks 5xx messages in production and sanitizes CastError', () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const makeRes = () => {
      const res = {
        headersSent: false,
        statusCode: 200,
        body: null,
        status(code) { this.statusCode = code; return this; },
        json(payload) { this.body = payload; return this; }
      };
      return res;
    };

    const res500 = makeRes();
    errorHandler(new Error('MongoServerError: secret internal connection info'), {}, res500, () => {});
    assert.equal(res500.statusCode, 500);
    assert.equal(res500.body.message, 'Internal Server Error');
    assert.equal(res500.body.stack, undefined);

    const resCast = makeRes();
    const castErr = new Error('Cast failed');
    castErr.name = 'CastError';
    castErr.path = '_id';
    castErr.value = '<script>bad</script>';
    errorHandler(castErr, {}, resCast, () => {});
    assert.equal(resCast.statusCode, 404);
    assert.equal(resCast.body.message.includes('<script>'), false);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test('authorize middleware enforces role allowlist', () => {
  const mw = authorize('SuperAdmin', 'Teacher');
  let nextCalled = false;
  mw({ user: { role: 'Teacher' } }, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  let statusCode = 200;
  let body = null;
  mw(
    { user: { role: 'Student' } },
    { status(c) { statusCode = c; return this; }, json(b) { body = b; } },
    () => { throw new Error('should not call next'); }
  );
  assert.equal(statusCode, 403);
  assert.equal(body.success, false);
});

test('logger sanitizes sensitive metadata and URL query parameters', () => {
  const safe = sanitizeMeta({
    email: 'admin@edustride.in',
    password: 'super-secret-password',
    token: 'jwt-value',
    nested: { apiKey: 'abc123', x_device_key: 'dev-secret', ok: 42 },
    err: new Error('boom')
  });
  assert.equal(safe.email, 'admin@edustride.in');
  assert.equal(safe.password, '[REDACTED]');
  assert.equal(safe.token, '[REDACTED]');
  assert.equal(safe.nested.apiKey, '[REDACTED]');
  assert.equal(safe.nested.ok, 42);
  assert.deepEqual(safe.err, { name: 'Error', message: 'boom' });

  assert.equal(
    sanitizeUrlPath('/api/students?class=VIII&token=secret123&api_key=xyz'),
    '/api/students?class=VIII&token=%5BREDACTED%5D&api_key=%5BREDACTED%5D'
  );
  assert.equal(sanitizeUrlPath('/api/classes'), '/api/classes');
});

test('requestLogger assigns req.requestId and sets X-Request-Id header', () => {
  const headersSet = {};
  const req = { method: 'GET', originalUrl: '/api/classes', headers: {} };
  const res = {
    statusCode: 200,
    setHeader(k, v) { headersSet[k] = v; },
    on() {}
  };
  let calledNext = false;
  requestLogger(req, res, () => { calledNext = true; });
  assert.equal(calledNext, true);
  assert.equal(typeof req.requestId, 'string');
  assert.ok(req.requestId.length >= 6);
  assert.equal(headersSet['X-Request-Id'], req.requestId);
});

test('normalizeIp and formatDisplayUrl keep logs readable and distinct', () => {
  assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(normalizeIp('::1'), '127.0.0.1');
  assert.equal(normalizeIp('192.168.1.33'), '192.168.1.33');
  assert.equal(
    formatDisplayUrl('/api/students/6a58b480d0bf222dea83fad1', 42).trim(),
    '/api/students/6a58b480d0bf222dea83fad1'
  );
  const formatted = formatDisplayUrl('/api/students/6a58b480d0bf222dea83fad1/attendance', 42);
  assert.equal(formatted.length, 42);
  assert.equal(formatted.endsWith('/attendance'), true);
});
