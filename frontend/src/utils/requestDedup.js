const DEFAULT_TTL_MS = 1200;
const MAX_CACHE_ENTRIES = 60;

let installed = false;
let cacheEpoch = 0;
const inFlight = new Map();
const recentCache = new Map();

const extractHeader = (headers, key, fallback = '') => {
  if (!headers) return fallback;
  if (typeof headers.get === 'function') {
    return headers.get(key) || headers.get(key.toLowerCase()) || fallback;
  }
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower && v !== undefined && v !== null) {
      return v;
    }
  }
  return fallback;
};

const pruneCache = (now) => {
  for (const [k, entry] of recentCache.entries()) {
    if (entry.expiresAt <= now) {
      recentCache.delete(k);
    }
  }
  while (recentCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = recentCache.keys().next().value;
    if (oldestKey === undefined) break;
    recentCache.delete(oldestKey);
  }
};

export const clearGetDedupCache = () => {
  cacheEpoch++;
  recentCache.clear();
  inFlight.clear();
};

export const installAxiosDedup = (axiosInstance) => {
  if (installed || !axiosInstance?.defaults) return;
  installed = true;

  const baseAdapter = axiosInstance.getAdapter(axiosInstance.defaults.adapter);

  const buildKey = (config) => {
    const uri = axiosInstance.getUri(config);
    const fallbackAuth = axiosInstance.defaults.headers?.common?.Authorization || '';
    const auth = extractHeader(config.headers, 'Authorization', fallbackAuth);
    const fallbackInst = axiosInstance.defaults.headers?.common?.['X-Institution-Id'] || '';
    const instId = extractHeader(config.headers, 'X-Institution-Id', fallbackInst);
    return `${uri}||${auth}||${instId}`;
  };

  axiosInstance.defaults.adapter = async (config) => {
    const method = String(config.method || 'get').toLowerCase();

    if (method !== 'get') {
      cacheEpoch++;
      recentCache.clear();
      try {
        return await baseAdapter(config);
      } finally {
        cacheEpoch++;
        recentCache.clear();
      }
    }

    const bypass =
      config.skipDedup === true ||
      Boolean(config.signal) ||
      (config.responseType && config.responseType !== 'json' && config.responseType !== 'text');

    if (bypass) {
      return baseAdapter(config);
    }

    const key = buildKey(config);
    const startEpoch = cacheEpoch;
    const now = Date.now();
    const cached = recentCache.get(key);
    if (cached) {
      if (cached.expiresAt > now) {
        return { ...cached.response, config, _deduped: true };
      }
      recentCache.delete(key);
    }

    const pending = inFlight.get(key);
    if (pending && pending.epoch === startEpoch) {
      const res = await pending.promise;
      return { ...res, config, _deduped: true };
    }

    const promise = Promise.resolve()
      .then(() => baseAdapter(config))
      .then((res) => {
        if (startEpoch === cacheEpoch && res && res.status >= 200 && res.status < 400) {
          const ts = Date.now();
          pruneCache(ts);
          recentCache.set(key, {
            response: res,
            expiresAt: ts + DEFAULT_TTL_MS
          });
        }
        return res;
      })
      .finally(() => {
        const entry = inFlight.get(key);
        if (entry && entry.promise === promise) {
          inFlight.delete(key);
        }
      });

    inFlight.set(key, { epoch: startEpoch, promise });
    return promise;
  };
};
