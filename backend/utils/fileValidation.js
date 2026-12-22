import fs from 'fs';
import path from 'path';

const startsWithBytes = (buf, bytes, offset = 0) => {
  if (!buf || buf.length < offset + bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[offset + i] !== bytes[i]) return false;
  }
  return true;
};

const matchesAscii = (buf, text, offset = 0) => {
  if (!buf || buf.length < offset + text.length) return false;
  return buf.subarray(offset, offset + text.length).toString('ascii') === text;
};

/**
 * Verifies that a file on disk matches the magic-byte signature expected for its extension.
 * Prevents polyglot / disguised executable or HTML/SVG uploads spoofing MIME headers.
 */
export const verifyFileMagicBytes = (filePath, originalName = '') => {
  try {
    const ext = path.extname(originalName || filePath).toLowerCase();
    const fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(512);
    let bytesRead = 0;
    try {
      bytesRead = fs.readSync(fd, header, 0, 512, 0);
    } finally {
      fs.closeSync(fd);
    }

    if (bytesRead === 0) return false;
    const buf = header.subarray(0, bytesRead);

    switch (ext) {
      case '.png':
        return startsWithBytes(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      case '.jpg':
      case '.jpeg':
        return startsWithBytes(buf, [0xff, 0xd8, 0xff]);
      case '.gif':
        return matchesAscii(buf, 'GIF87a') || matchesAscii(buf, 'GIF89a');
      case '.webp':
        return matchesAscii(buf, 'RIFF', 0) && matchesAscii(buf, 'WEBP', 8);
      case '.pdf':
        return matchesAscii(buf, '%PDF-', 0);
      case '.doc':
      case '.xls':
      case '.ppt':
        return startsWithBytes(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      case '.docx':
      case '.xlsx':
      case '.pptx':
        return startsWithBytes(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWithBytes(buf, [0x50, 0x4b, 0x05, 0x06]);
      case '.mp3':
        return matchesAscii(buf, 'ID3', 0) || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
      case '.wav':
        return matchesAscii(buf, 'RIFF', 0) && matchesAscii(buf, 'WAVE', 8);
      case '.ogg':
        return matchesAscii(buf, 'OggS', 0);
      case '.webm':
        return startsWithBytes(buf, [0x1a, 0x45, 0xdf, 0xa3]);
      case '.m4a':
      case '.mp4':
        return matchesAscii(buf, 'ftyp', 4);
      case '.txt': {
        // Reject binary files containing NUL bytes
        for (let i = 0; i < buf.length; i++) {
          if (buf[i] === 0x00) return false;
        }
        return true;
      }
      default:
        return false;
    }
  } catch {
    return false;
  }
};

const SAFE_ATTACHMENT_DATA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/wav',
  'audio/x-wav'
]);

/**
 * Validates chat attachment JSON payloads.
 * Allows either uploaded URLs (/uploads/... or https://...) or safe base64 data: URIs
 * while blocking active content (SVG, HTML, JavaScript).
 */
export const isValidChatAttachmentContent = (content) => {
  if (typeof content !== 'string') return false;
  const trimmed = content.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith('/uploads/')) {
    return !trimmed.includes('..');
  }

  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }

  if (trimmed.startsWith('data:')) {
    const match = trimmed.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[a-z0-9=.+-]+)*;base64,/i);
    if (!match) return false;
    const mime = match[1].toLowerCase();
    return SAFE_ATTACHMENT_DATA_MIMES.has(mime);
  }

  return false;
};
