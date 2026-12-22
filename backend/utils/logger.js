import crypto from 'crypto';

const LEVELS = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100
};

const LEVEL_COLORS = {
  debug: '\x1b[36m', // cyan
  info: '\x1b[32m',  // green
  warn: '\x1b[33m',  // yellow
  error: '\x1b[31m'  // red
};

const SCOPE_COLORS = {
  SERVER: '\x1b[95m', // bright magenta
  DB:     '\x1b[34m', // blue
  HTTP:   '\x1b[96m', // bright cyan
  AUTH:   '\x1b[33m', // yellow
  SOCKET: '\x1b[36m', // cyan
  CALL:   '\x1b[92m', // bright green
  FEES:   '\x1b[93m', // bright yellow
  GATE:   '\x1b[35m', // magenta
  SYNC:   '\x1b[94m', // bright blue
  CRON:   '\x1b[32m', // green
  MAIL:   '\x1b[96m', // bright cyan
  CLOUD:  '\x1b[34m', // blue
  ERROR:  '\x1b[91m', // bright red
  SEC:    '\x1b[31m', // red
  SEED:   '\x1b[90m', // gray
  APP:    '\x1b[37m'  // white
};

const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

const SENSITIVE_KEY_RE = /password|pass|secret|token|authorization|cookie|api_?key|x-device-key|signature/i;
const SENSITIVE_QUERY_KEYS = new Set(['token', 'key', 'secret', 'password', 'api_key', 'apikey', 'signature', 'x-device-key']);
const QUIET_POLL_PATHS = new Set(['/healthz', '/api/biometric/device/status']);

const resolveMinLevel = () => {
  const raw = String(process.env.LOG_LEVEL || 'info').trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(LEVELS, raw) ? LEVELS[raw] : LEVELS.info;
};

const resolveScopeFilter = () => {
  const raw = String(process.env.LOG_SCOPE || '').trim();
  if (!raw) return null;
  const list = raw.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  return list.length > 0 ? new Set(list) : null;
};

const shouldUseJson = () => String(process.env.LOG_FORMAT || '').trim().toLowerCase() === 'json';

const shouldUseColor = () => {
  if (process.env.NO_COLOR || shouldUseJson()) return false;
  return Boolean(process.stdout.isTTY);
};

const colorizeStatus = (status, useColor) => {
  const code = String(status);
  if (!useColor) return code;
  if (status >= 500) return `\x1b[91m${BOLD}${code}${RESET}`;
  if (status >= 400) return `\x1b[33m${BOLD}${code}${RESET}`;
  if (status >= 300) return `\x1b[36m${code}${RESET}`;
  if (status >= 200) return `\x1b[32m${code}${RESET}`;
  return code;
};

export const formatIstTimestamp = (date = new Date(), { includeMs = false } = {}) => {
  const ist = new Date(date.getTime() + 5.5 * 60 * 60 * 1000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  const ss = String(ist.getUTCSeconds()).padStart(2, '0');
  if (!includeMs) return `${hh}:${mm}:${ss}`;
  const ms = String(ist.getUTCMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms} IST`;
};

export const normalizeIp = (ip) => {
  if (typeof ip !== 'string') return ip;
  const trimmed = ip.trim();
  if (trimmed.startsWith('::ffff:')) return trimmed.slice(7);
  if (trimmed === '::1') return '127.0.0.1';
  return trimmed;
};

export const formatDisplayUrl = (url, maxLen = 42) => {
  const str = String(url ?? '');
  if (str.length <= maxLen) return str.padEnd(maxLen, ' ');
  const prefixLen = Math.max(1, maxLen - 16);
  return `${str.slice(0, prefixLen)}…${str.slice(-15)}`;
};

export const sanitizeUrlPath = (rawUrl) => {
  if (typeof rawUrl !== 'string' || !rawUrl) return '/';
  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) return rawUrl;
  const pathname = rawUrl.slice(0, qIndex);
  const queryStr = rawUrl.slice(qIndex + 1);
  try {
    const params = new URLSearchParams(queryStr);
    let mutated = false;
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        params.set(key, '[REDACTED]');
        mutated = true;
      }
    }
    if (!mutated) return rawUrl;
    const rebuilt = params.toString();
    return rebuilt ? `${pathname}?${rebuilt}` : pathname;
  } catch {
    return `${pathname}?[REDACTED]`;
  }
};

export const sanitizeMeta = (value, depth = 0) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name || 'Error',
      message: value.message || String(value)
    };
  }
  if (depth >= 4) return '[MaxDepth]';
  if (Array.isArray(value)) {
    return value.slice(0, 25).map(item => sanitizeMeta(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY_RE.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeMeta(val, depth + 1);
      }
    }
    return out;
  }
  return String(value);
};

const formatInlineMeta = (meta) => {
  if (!meta || typeof meta !== 'object') return '';
  const parts = [];
  for (const [key, val] of Object.entries(meta)) {
    if (val === undefined || val === null || val === '') continue;
    if (typeof val === 'object') {
      try {
        parts.push(`${key}=${JSON.stringify(val)}`);
      } catch {
        parts.push(`${key}=[Unserializable]`);
      }
    } else if (typeof val === 'string' && /\s/.test(val)) {
      parts.push(`${key}="${val}"`);
    } else {
      parts.push(`${key}=${val}`);
    }
  }
  return parts.join(' ');
};

const formatCompactStack = (err, showFull = false) => {
  if (!(err instanceof Error) || !err.stack) return [];
  const rawLines = err.stack.split('\n').slice(1).map(l => l.trim()).filter(Boolean);
  if (showFull) return rawLines;
  const appLines = rawLines.filter(l => !l.includes('node_modules'));
  return (appLines.length > 0 ? appLines : rawLines).slice(0, 5);
};

const writeLog = (level, scope, msg, meta, { rawPretty = false } = {}) => {
  const numericLevel = LEVELS[level] ?? LEVELS.info;
  const minLevel = resolveMinLevel();
  if (numericLevel < minLevel) return;

  // Always let ERROR logs through regardless of LOG_SCOPE filter
  const scopeFilter = resolveScopeFilter();
  if (scopeFilter && level !== 'error' && !scopeFilter.has(scope)) return;

  const now = new Date();
  const isDebug = minLevel <= LEVELS.debug;
  const rawErr = meta && typeof meta === 'object' && meta.err instanceof Error ? meta.err : null;
  const safeMeta = meta !== undefined ? sanitizeMeta(meta) : undefined;
  const sink = level === 'error'
    ? console.error
    : (level === 'warn' ? console.warn : console.log);

  if (shouldUseJson()) {
    const payload = {
      ts: now.toISOString(),
      ist: formatIstTimestamp(now, { includeMs: true }),
      level,
      scope,
      msg
    };
    if (safeMeta && typeof safeMeta === 'object' && !Array.isArray(safeMeta)) {
      Object.assign(payload, safeMeta);
    } else if (safeMeta !== undefined) {
      payload.data = safeMeta;
    }
    sink(JSON.stringify(payload));
    return;
  }

  const timeStr = formatIstTimestamp(now, { includeMs: isDebug }).replace(' IST', '');
  const levelTag = level.toUpperCase().padEnd(5, ' ');
  const scopeTag = scope.slice(0, 6).padEnd(6, ' ');
  const useColor = shouldUseColor();

  // Drop verbose { err } JSON object from inline meta when we print its stack lines cleanly underneath
  let displayMeta = safeMeta;
  if (rawErr && safeMeta && typeof safeMeta === 'object' && !Array.isArray(safeMeta)) {
    const { err: _omitted, ...rest } = safeMeta;
    displayMeta = { ...rest, error: rawErr.message || String(rawErr) };
  }

  const metaStr = rawPretty
    ? (typeof meta === 'string' ? meta : '')
    : (displayMeta && typeof displayMeta === 'object' && !Array.isArray(displayMeta)
      ? formatInlineMeta(displayMeta)
      : (displayMeta !== undefined ? String(displayMeta) : ''));

  const sep = useColor ? `${DIM}│${RESET}` : '│';
  const bullet = useColor ? `${DIM}•${RESET}` : '•';

  if (useColor) {
    const lColor = LEVEL_COLORS[level] || '';
    const sColor = SCOPE_COLORS[scope] || '\x1b[37m';
    const line = `${DIM}${timeStr}${RESET} ${sep} ${lColor}${BOLD}${levelTag}${RESET} ${sep} ${sColor}${BOLD}${scopeTag}${RESET} ${sep} ${msg}${metaStr ? `  ${bullet}  ${DIM}${metaStr}${RESET}` : ''}`;
    sink(line);
  } else {
    sink(`${timeStr} │ ${levelTag} │ ${scopeTag} │ ${msg}${metaStr ? `  •  ${metaStr}` : ''}`);
  }

  if (level === 'error' && rawErr) {
    const stackLines = formatCompactStack(rawErr, isDebug);
    for (const sLine of stackLines) {
      sink(useColor ? `         ${DIM}└ ${sLine}${RESET}` : `         └ ${sLine}`);
    }
  }
};

export const createLogger = (scope = 'APP') => {
  const normalizedScope = String(scope || 'APP').trim().toUpperCase();
  return {
    debug: (msg, meta) => writeLog('debug', normalizedScope, msg, meta),
    info: (msg, meta) => writeLog('info', normalizedScope, msg, meta),
    warn: (msg, meta) => writeLog('warn', normalizedScope, msg, meta),
    error: (msg, meta) => writeLog('error', normalizedScope, msg, meta)
  };
};

export const printStartupBanner = (title = 'EduStride Backend Ready', rows = []) => {
  if (resolveMinLevel() > LEVELS.info) return;

  if (shouldUseJson()) {
    const obj = {};
    for (const [k, v] of rows) {
      if (k !== undefined && v !== undefined) {
        obj[String(k).trim().toLowerCase().replace(/\s+/g, '_')] = v;
      }
    }
    writeLog('info', 'SERVER', title, obj);
    return;
  }

  const useColor = shouldUseColor();
  const safeRows = rows.filter(([, v]) => v !== undefined && v !== null && v !== '');
  const keyWidth = Math.max(8, ...safeRows.map(([k]) => String(k).length));
  const valWidth = Math.max(title.length, ...safeRows.map(([, v]) => String(v).length));
  const innerWidth = Math.min(78, Math.max(title.length + 2, keyWidth + valWidth + 5));
  const line = '─'.repeat(innerWidth);
  const padTitle = ` ${title}`.padEnd(innerWidth, ' ');

  const cBorder = (s) => (useColor ? `${DIM}${s}${RESET}` : s);
  const cTitle = (s) => (useColor ? `${BOLD}\x1b[95m${s}${RESET}` : s);
  const cKey = (s) => (useColor ? `\x1b[36m${s}${RESET}` : s);

  console.log('');
  console.log(cBorder(`┌${line}┐`));
  console.log(`${cBorder('│')}${cTitle(padTitle)}${cBorder('│')}`);
  console.log(cBorder(`├${line}┤`));
  for (const [k, v] of safeRows) {
    const keyPart = String(k).padEnd(keyWidth, ' ');
    const maxValLen = Math.max(10, innerWidth - keyWidth - 5);
    let valStr = String(v);
    if (valStr.length > maxValLen) {
      valStr = `${valStr.slice(0, maxValLen - 1)}…`;
    }
    const rightPad = ' '.repeat(Math.max(0, innerWidth - keyWidth - valStr.length - 4));
    console.log(`${cBorder('│')} ${cKey(keyPart)}  ${valStr}${rightPad} ${cBorder('│')}`);
  }
  console.log(cBorder(`└${line}┘`));
  console.log('');
};

const httpLog = createLogger('HTTP');

export const requestLogger = (req, res, next) => {
  const incomingId = req.headers?.['x-request-id'];
  const requestId = (typeof incomingId === 'string' && incomingId.trim())
    ? incomingId.trim().slice(0, 64)
    : crypto.randomBytes(3).toString('hex');

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const startNs = process.hrtime.bigint();

  res.on('finish', () => {
    const durationMs = Number((process.hrtime.bigint() - startNs) / 1_000_000n);
    const status = res.statusCode || 0;
    const rawPath = req.originalUrl || req.url || '/';
    const basePath = rawPath.split('?')[0];
    const safeUrl = sanitizeUrlPath(rawPath);
    const isSlow = durationMs >= 1000;
    const isQuietPoll = req.method === 'GET' && QUIET_POLL_PATHS.has(basePath);

    let level = 'info';
    if (status >= 500) level = 'error';
    else if (status >= 400 || isSlow) level = 'warn';
    else if (isQuietPoll) level = 'debug';

    if (shouldUseJson()) {
      const meta = {
        method: req.method,
        url: safeUrl,
        status,
        ms: durationMs,
        reqId: requestId
      };
      if (isSlow) meta.slow = true;
      if (req.user?.email) {
        meta.user = `${req.user.email} (${req.user.role || 'User'})`;
      } else if (typeof req.headers?.['x-device-id'] === 'string' && req.headers['x-device-id'].trim()) {
        meta.device = req.headers['x-device-id'].trim().toUpperCase().slice(0, 40);
      }
      httpLog[level](`${req.method} ${safeUrl}`, meta);
      return;
    }

    const useColor = shouldUseColor();
    const methodPad = String(req.method || 'GET').padEnd(6, ' ');
    const urlPad = formatDisplayUrl(safeUrl, 42);
    const arrow = useColor ? `${DIM}→${RESET}` : '→';
    const slowTag = isSlow ? (useColor ? ' \x1b[33mSLOW\x1b[0m' : ' SLOW') : '';
    const msg = `${methodPad} ${urlPad} ${arrow} ${colorizeStatus(status, useColor)} (${durationMs}ms${slowTag})`;

    const metaParts = [];
    if (req.user?.email) {
      metaParts.push(`${req.user.email} (${req.user.role || 'User'})`);
    } else if (typeof req.headers?.['x-device-id'] === 'string' && req.headers['x-device-id'].trim()) {
      metaParts.push(`device=${req.headers['x-device-id'].trim().toUpperCase().slice(0, 40)}`);
    }
    metaParts.push(`req=${requestId}`);

    writeLog(level, 'HTTP', msg, metaParts.join('  '), { rawPretty: true });
  });

  next();
};
