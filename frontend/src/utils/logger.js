const DEBUG_STORAGE_KEY = 'edustride_debug';
const MAX_HISTORY = 150;
const SENSITIVE_KEY_RE = /password|pass|secret|token|authorization|cookie|api_?key|signature/i;

const SCOPE_COLORS = {
  API: '#6366f1',
  SOCKET: '#06b6d4',
  CALL: '#10b981',
  AUTH: '#f59e0b',
  RUNTIME: '#f43f5e',
  APP: '#8b5cf6'
};

const LEVEL_COLORS = {
  debug: '#64748b',
  info: '#38bdf8',
  warn: '#f59e0b',
  error: '#f43f5e'
};

const historyBuffer = [];
let globalMonitorInstalled = false;
let axiosMonitorInstalled = false;
let welcomePrinted = false;

const isMonitorVerbose = () => {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem(DEBUG_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
};

const formatTime = (date = new Date()) => {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${ms}`;
};

const sanitizeMeta = (value, depth = 0) => {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (value instanceof Error) {
    return { name: value.name || 'Error', message: value.message || String(value) };
  }
  if (depth >= 3) return '[MaxDepth]';
  if (Array.isArray(value)) return value.slice(0, 15).map(item => sanitizeMeta(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = SENSITIVE_KEY_RE.test(key) ? '[REDACTED]' : sanitizeMeta(val, depth + 1);
    }
    return out;
  }
  return String(value);
};

const formatRows = (rows) => rows.map(r => ({
  time: r.time,
  level: r.level,
  scope: r.scope,
  msg: r.msg,
  meta: r.meta ? JSON.stringify(r.meta) : ''
}));

const recordEvent = (level, scope, msg, meta, { customArgs = null } = {}) => {
  const time = formatTime();
  const safeMeta = meta !== undefined ? sanitizeMeta(meta) : undefined;

  historyBuffer.push({
    time,
    level,
    scope,
    msg,
    meta: safeMeta
  });
  if (historyBuffer.length > MAX_HISTORY) {
    historyBuffer.shift();
  }

  const alwaysPrint = level === 'warn' || level === 'error';
  if (!alwaysPrint && !isMonitorVerbose()) return;

  const sink = level === 'error'
    ? console.error
    : (level === 'warn' ? console.warn : console.log);

  if (customArgs) {
    sink(...customArgs);
    return;
  }

  const scopeColor = SCOPE_COLORS[scope] || '#6366f1';
  const levelColor = LEVEL_COLORS[level] || '#94a3b8';

  const args = [
    `%c${time}%c %c${scope.padEnd(7, ' ')}%c ${msg}`,
    'color: #64748b; font-weight: 500; font-family: monospace;',
    '',
    `background: ${scopeColor}; color: #fff; padding: 1px 6px; border-radius: 4px; font-weight: 700; font-size: 10px; font-family: monospace;`,
    `color: ${levelColor}; font-weight: 600;`
  ];
  if (safeMeta !== undefined) {
    args.push(safeMeta);
  }
  sink(...args);
};

export const createFrontendLogger = (scope = 'APP') => {
  const normalizedScope = String(scope || 'APP').trim().toUpperCase();
  return {
    debug: (msg, meta) => recordEvent('debug', normalizedScope, msg, meta),
    info: (msg, meta) => recordEvent('info', normalizedScope, msg, meta),
    warn: (msg, meta) => recordEvent('warn', normalizedScope, msg, meta),
    error: (msg, meta) => recordEvent('error', normalizedScope, msg, meta)
  };
};

const runtimeLog = createFrontendLogger('RUNTIME');

const exposeMonitorApi = () => {
  if (typeof window === 'undefined') return;
  if (!window.__EDUSTRIDE_MONITOR__) {
    window.__EDUSTRIDE_MONITOR__ = {
      enable() {
        try {
          localStorage.setItem(DEBUG_STORAGE_KEY, '1');
        } catch {
          // ignore
        }
        console.log('%cEduStride Monitor ENABLED%c — verbose API/Socket/Call logs active.', 'color:#10b981;font-weight:700;', '');
      },
      disable() {
        try {
          localStorage.removeItem(DEBUG_STORAGE_KEY);
        } catch {
          // ignore
        }
        console.log('%cEduStride Monitor DISABLED%c — only warnings and errors will print.', 'color:#f59e0b;font-weight:700;', '');
      },
      history(scope) {
        const targetScope = scope ? String(scope).trim().toUpperCase() : null;
        const rows = targetScope
          ? historyBuffer.filter(entry => entry.scope === targetScope)
          : historyBuffer.slice();
        console.table(formatRows(rows));
        return rows;
      },
      filter(query) {
        const q = String(query || '').trim().toLowerCase();
        const rows = q
          ? historyBuffer.filter(entry =>
              entry.msg.toLowerCase().includes(q) ||
              entry.scope.toLowerCase().includes(q) ||
              JSON.stringify(entry.meta || '').toLowerCase().includes(q)
            )
          : historyBuffer.slice();
        console.table(formatRows(rows));
        return rows;
      },
      errors() {
        const rows = historyBuffer.filter(entry => entry.level === 'warn' || entry.level === 'error');
        console.table(formatRows(rows));
        return rows;
      },
      summary() {
        const counts = {};
        let slowCount = 0;
        let errorCount = 0;
        for (const entry of historyBuffer) {
          if (!counts[entry.scope]) {
            counts[entry.scope] = { total: 0, info: 0, warn: 0, error: 0 };
          }
          counts[entry.scope].total += 1;
          if (counts[entry.scope][entry.level] !== undefined) {
            counts[entry.scope][entry.level] += 1;
          }
          if (entry.meta?.slow) slowCount += 1;
          if (entry.level === 'error') errorCount += 1;
        }
        console.table(counts);
        console.log(`Total buffered: ${historyBuffer.length}/${MAX_HISTORY} • Errors: ${errorCount} • Slow API calls: ${slowCount}`);
        return { total: historyBuffer.length, errorCount, slowCount, counts };
      },
      clear() {
        historyBuffer.length = 0;
        console.log('%cEduStride Monitor buffer cleared.', 'color:#94a3b8;');
      },
      help() {
        console.log(
          '%cEduStride Console Monitor Commands%c\n' +
          '  __EDUSTRIDE_MONITOR__.summary()        — counts by scope/level + slow/errors\n' +
          '  __EDUSTRIDE_MONITOR__.history(scope?)  — table of recent events (e.g. "API", "SOCKET")\n' +
          '  __EDUSTRIDE_MONITOR__.filter(text)     — search messages, scopes & metadata\n' +
          '  __EDUSTRIDE_MONITOR__.errors()         — warnings & errors only\n' +
          '  __EDUSTRIDE_MONITOR__.enable()/disable() — toggle verbose logs in production\n' +
          '  __EDUSTRIDE_MONITOR__.clear()          — reset ring buffer',
          'color:#6366f1;font-weight:700;font-size:12px;',
          'color:#cbd5e1;font-family:monospace;'
        );
      }
    };
  }

  if (!welcomePrinted && import.meta.env.DEV) {
    welcomePrinted = true;
    console.log(
      '%cEduStride Monitor%c active — run %c__EDUSTRIDE_MONITOR__.help()%c for commands.',
      'background:#6366f1;color:#fff;padding:1px 6px;border-radius:4px;font-weight:700;font-size:10px;',
      'color:#94a3b8;',
      'color:#38bdf8;font-family:monospace;font-weight:600;',
      'color:#94a3b8;'
    );
  }
};

export const installAxiosMonitor = (axiosInstance) => {
  if (axiosMonitorInstalled || !axiosInstance?.interceptors) return;
  axiosMonitorInstalled = true;
  exposeMonitorApi();

  axiosInstance.interceptors.request.use(
    (config) => {
      config._monitorStart = performance.now();
      return config;
    },
    (error) => {
      recordEvent('error', 'API', 'Request setup failed', { err: error });
      return Promise.reject(error);
    }
  );

  const formatDisplayUrl = (url, maxLen = 42) => {
    const str = String(url ?? '');
    if (str.length <= maxLen) return str.padEnd(maxLen, ' ');
    const prefixLen = Math.max(1, maxLen - 16);
    return `${str.slice(0, prefixLen)}…${str.slice(-15)}`;
  };

  const printApiLine = (level, method, url, statusLabel, ms, reqId, slow, extraMeta) => {
    const time = formatTime();
    const statusColor = !extraMeta?.networkError && statusLabel >= 200 && statusLabel < 300
      ? (slow ? '#f59e0b' : '#10b981')
      : (statusLabel >= 400 && statusLabel < 500 ? '#f59e0b' : '#f43f5e');
    const methodPad = method.padEnd(6, ' ');
    const urlPad = formatDisplayUrl(url, 42);
    const msPart = ms !== null ? ` (${ms}ms${slow ? ' SLOW' : ''})` : '';
    const reqPart = reqId ? `  [req:${reqId}]` : '';
    const msg = `${methodPad} ${urlPad} → ${statusLabel}${msPart}${reqPart}`;
    const args = [
      `%c${time}%c %cAPI    %c %c${methodPad}%c ${urlPad} → %c${statusLabel}%c${msPart}${reqPart}`,
      'color:#64748b;font-family:monospace;',
      '',
      'background:#6366f1;color:#fff;padding:1px 6px;border-radius:4px;font-weight:700;font-size:10px;font-family:monospace;',
      '',
      'font-weight:700;font-family:monospace;',
      'font-family:monospace;',
      `color:${statusColor};font-weight:700;font-family:monospace;`,
      'color:#94a3b8;font-family:monospace;'
    ];
    if (extraMeta?.message) {
      args.push(extraMeta.message);
    }
    recordEvent(level, 'API', msg, {
      status: statusLabel,
      ...(ms !== null ? { ms } : {}),
      ...(reqId ? { reqId } : {}),
      ...(slow ? { slow: true } : {}),
      ...(extraMeta || {})
    }, { customArgs: args });
  };

  axiosInstance.interceptors.response.use(
    (response) => {
      if (response?._deduped) return response;
      const cfg = response.config || {};
      const method = String(cfg.method || 'GET').toUpperCase();
      const url = cfg.url || '/';
      const status = response.status;
      const ms = typeof cfg._monitorStart === 'number'
        ? Math.round(performance.now() - cfg._monitorStart)
        : null;
      const reqId = response.headers?.['x-request-id'] || response.headers?.get?.('x-request-id') || undefined;
      const slow = typeof ms === 'number' && ms >= 1500;
      printApiLine(slow ? 'warn' : 'info', method, url, status, ms, reqId, slow);
      return response;
    },
    (error) => {
      if (error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError') {
        return Promise.reject(error);
      }
      const cfg = error?.config || {};
      const method = String(cfg.method || 'GET').toUpperCase();
      const url = cfg.url || '/';
      const status = error?.response?.status;
      const ms = typeof cfg._monitorStart === 'number'
        ? Math.round(performance.now() - cfg._monitorStart)
        : null;
      const reqId = error?.response?.headers?.['x-request-id'] || error?.response?.headers?.get?.('x-request-id') || undefined;
      const message = error?.response?.data?.message || error?.message || 'Network error';
      printApiLine(
        !status || status >= 500 ? 'error' : 'warn',
        method,
        url,
        status || 'ERR',
        ms,
        reqId,
        false,
        { ...(status ? {} : { networkError: true }), message }
      );
      return Promise.reject(error);
    }
  );
};

export const installGlobalErrorMonitor = () => {
  if (globalMonitorInstalled || typeof window === 'undefined') return;
  globalMonitorInstalled = true;
  exposeMonitorApi();

  window.addEventListener('error', (event) => {
    runtimeLog.error('Uncaught error', {
      message: event?.message || 'Unknown error',
      source: event?.filename || undefined,
      line: event?.lineno || undefined,
      col: event?.colno || undefined
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason;
    runtimeLog.error('Unhandled promise rejection', {
      err: reason instanceof Error ? reason : String(reason || 'Unknown rejection')
    });
  });
};
