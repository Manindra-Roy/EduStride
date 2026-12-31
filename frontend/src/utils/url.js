const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

/**
 * Resolves a backend-supplied file/avatar URL against VITE_API_URL when it is a relative
 * `/uploads/...` path so cross-origin Vercel -> Render deployments render assets properly.
 * Rejects dangerous protocols such as `javascript:` or `vbscript:`.
 */
export const resolveAssetUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('/uploads/')) {
    return API_BASE ? `${API_BASE}${trimmed}` : trimmed;
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return trimmed;
      }
    } catch {
      return '';
    }
  }

  return '';
};

/**
 * Validates that an external link (WhatsApp, handout, etc.) uses a safe protocol.
 */
export const isSafeExternalUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/uploads/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};
