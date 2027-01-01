import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from '../../backend/node_modules/dotenv/lib/main.js';
import mongoose from '../../backend/node_modules/mongoose/index.js';
import bcrypt from '../../backend/node_modules/bcryptjs/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(FRONTEND_DIR, '..');
const BACKEND_DIR = path.join(ROOT_DIR, 'backend');

dotenv.config({ path: path.join(BACKEND_DIR, '.env') });

const BACKEND_PORT = Number(process.env.UI_AUDIT_BACKEND_PORT || 5000);
const VITE_PORT = Number(process.env.UI_AUDIT_VITE_PORT || 3099);
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const APP_URL = `http://127.0.0.1:${VITE_PORT}`;
const SCREENSHOT_DIR = process.env.UI_AUDIT_SCREENSHOT_DIR ? path.resolve(process.env.UI_AUDIT_SCREENSHOT_DIR) : '';

const TEST_EMAIL = 'technet0110@gmail.com';
const TEST_PHONE = '8436438750';
const TS = Date.now();
const SHORT_TS = String(TS).slice(-8);
const DUMMY_CODE = `UIQA_${SHORT_TS}`;
const PLATFORM_EMAIL = `uiqa.platform.${TS}@dummy.edustride.local`;
const PLATFORM_PASS = 'UiQaPlatform@123';
const ADMIN_EMAIL = `uiqa.admin.${TS}@dummy.edustride.local`;
const ADMIN_PASS = 'UiQaAdmin@123';
const TEACHER_EMAIL = `uiqa.teacher.${TS}@dummy.edustride.local`;
const TEACHER_PASS = 'UiQaTeacher@123';
const STUDENT1_EMAIL = `uiqa.student1.${TS}@dummy.edustride.local`;
const STUDENT1_PASS = 'UiQaStudent@123';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];
const VALID_PDF = Buffer.from('%PDF-1.7\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n%%EOF\n', 'utf8');

const ACCENT_PALETTES = {
  indigo: {
    50: '#f4f5ff', 100: '#ebeeff', 200: '#dbe0ff', 300: '#bfcbff', 400: '#9baaff',
    500: '#6366f1', 600: '#4f46e5', 700: '#4338ca', 800: '#3730a3', 900: '#312e81', 950: '#1e1b4b'
  },
  emerald: {
    50: '#ecfdf5', 100: '#d1fae5', 200: '#a7f3d0', 300: '#6ee7b7', 400: '#34d399',
    500: '#10b981', 600: '#059669', 700: '#047857', 800: '#065f46', 900: '#064e3b', 950: '#022c22'
  },
  amber: {
    50: '#fffbeb', 100: '#fef3c7', 200: '#fde68a', 300: '#fcd34d', 400: '#fbbf24',
    500: '#f59e0b', 600: '#d97706', 700: '#b45309', 800: '#92400e', 900: '#78350f', 950: '#451a03'
  },
  rose: {
    50: '#fff1f2', 100: '#ffe4e6', 200: '#fecdd3', 300: '#fda4af', 400: '#fb7185',
    500: '#f43f5e', 600: '#e11d48', 700: '#be123c', 800: '#9f1239', 900: '#881337', 950: '#4c0519'
  },
  violet: {
    50: '#f5f3ff', 100: '#ede9fe', 200: '#ddd6fe', 300: '#c4b5fd', 400: '#a78bfa',
    500: '#8b5cf6', 600: '#7c3aed', 700: '#6d28d9', 800: '#5b21b6', 900: '#4c1d95', 950: '#2e1065'
  },
  cyan: {
    50: '#ecfeff', 100: '#cffafe', 200: '#a5f3fc', 300: '#67e8f9', 400: '#22d3ee',
    500: '#06b6d4', 600: '#0891b2', 700: '#0e7490', 800: '#155e75', 900: '#164e63', 950: '#083344'
  }
};

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const getIST = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'long'
  }).formatToParts(new Date());
  const p = (t) => parts.find(x => x.type === t)?.value || '';
  const monthIdx = Number(p('month')) - 1;
  return {
    year: Number(p('year')),
    monthIdx,
    monthName: MONTH_NAMES[monthIdx],
    dateStr: `${p('year')}-${p('month')}-${p('day')}`,
    weekday: p('weekday')
  };
};

const findBrowserBinary = () => {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ].filter(Boolean);
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return null;
};

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('CDP WebSocket connect timeout')), 10000);
      this.ws.addEventListener('open', () => { clearTimeout(t); resolve(); }, { once: true });
      this.ws.addEventListener('error', (e) => { clearTimeout(t); reject(new Error(`CDP WS error: ${e.message || 'failed'}`)); }, { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      let msg;
      try { msg = JSON.parse(String(evt.data)); } catch { return; }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) {
          try { fn(msg.params); } catch { /* ignore listener error */ }
        }
      }
    });
  }

  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(fn);
  }

  send(method, params = {}, timeoutMs = 20000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async setViewport(width, height, mobile = false) {
    await this.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: mobile ? 2 : 1,
      mobile
    });
  }

  async navigate(url, timeoutMs = 20000) {
    let loaded = false;
    const onLoad = new Promise((resolve) => {
      const timer = setTimeout(() => { if (!loaded) resolve(false); }, timeoutMs);
      const handler = () => {
        loaded = true;
        clearTimeout(timer);
        resolve(true);
      };
      this.on('Page.loadEventFired', handler);
    });
    await this.send('Page.navigate', { url });
    await onLoad;
  }

  async evalJS(expression, { awaitPromise = true } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise
    });
    if (res?.exceptionDetails) {
      const desc = res.exceptionDetails.exception?.description || res.exceptionDetails.text || 'JS error';
      throw new Error(`Page eval failed: ${desc}`);
    }
    return res?.result?.value;
  }

  async captureScreenshot(filePath) {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const res = await this.send('Page.captureScreenshot', { format: 'png' }, 30000);
    fs.writeFileSync(filePath, Buffer.from(res.data, 'base64'));
  }

  close() {
    try { this.ws?.close(); } catch { /* ignore */ }
  }
}

const api = async (method, apiPath, { token, body, formData, headers = {} } = {}) => {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  const opts = { method, headers: h };
  if (formData) opts.body = formData;
  else if (body !== undefined) {
    opts.body = JSON.stringify(body);
    h['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${BACKEND_URL}${apiPath}`, opts);
  const ct = res.headers.get('content-type') || '';
  const json = ct.includes('application/json') ? await res.json().catch(() => null) : null;
  return { status: res.status, json };
};

const makeForm = (fields = {}, fileField = null) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  if (fileField) fd.append(fileField.name, new Blob([fileField.buffer], { type: fileField.type }), fileField.filename);
  return fd;
};

const launchChrome = async (binaryPath, userDataDir) => {
  const proc = spawn(binaryPath, [
    '--headless=new',
    '--remote-debugging-port=0',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--disable-background-networking',
    '--disable-extensions',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let debugPort = null;
  let stderrBuf = '';
  proc.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString();
    const m = stderrBuf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (m) debugPort = Number(m[1]);
  });

  const activePortFile = path.join(userDataDir, 'DevToolsActivePort');
  for (let i = 0; i < 60; i++) {
    if (!debugPort && fs.existsSync(activePortFile)) {
      const firstLine = fs.readFileSync(activePortFile, 'utf8').split(/\r?\n/)[0].trim();
      if (/^\d+$/.test(firstLine)) debugPort = Number(firstLine);
    }
    if (debugPort) {
      try {
        const listResp = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        if (listResp.ok) {
          const targets = await listResp.json();
          const page = targets.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
          if (page) return { proc, debugPort, pageWsUrl: page.webSocketDebuggerUrl };
        }
      } catch { /* wait */ }
    }
    await sleep(250);
  }
  proc.kill('SIGKILL');
  throw new Error(`Failed to launch headless browser CDP. stderr:\n${stderrBuf.slice(0, 600)}`);
};

const isServerUp = async (url) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(1500) });
    return r.ok;
  } catch {
    return false;
  }
};

// In-page WCAG 2.1 contrast, theme, overflow, image, clipping & placeholder auditor
const IN_PAGE_AUDIT_FN = `(expectedMode) => {
  const parseSingleColor = (raw) => {
    if (!raw || typeof raw !== 'string') return null;
    const s = raw.trim().toLowerCase();
    if (s === 'transparent') return [0, 0, 0, 0];
    if (s === 'white') return [255, 255, 255, 1];
    if (s === 'black') return [0, 0, 0, 1];
    const mRgb = s.match(/^rgba?\\(([^)]+)\\)$/);
    if (mRgb) {
      const inner = mRgb[1].trim();
      if (inner.includes('/')) {
        const [rgbPart, alphaPart] = inner.split('/');
        const nums = rgbPart.trim().split(/\\s+/).map(Number);
        const a = alphaPart.trim().endsWith('%') ? parseFloat(alphaPart) / 100 : parseFloat(alphaPart);
        if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
          return [nums[0], nums[1], nums[2], Number.isFinite(a) ? Math.max(0, Math.min(1, a)) : 1];
        }
      } else {
        const nums = inner.split(',').map(x => parseFloat(x.trim()));
        if (nums.length >= 3 && nums.slice(0, 3).every(Number.isFinite)) {
          return [nums[0], nums[1], nums[2], nums.length >= 4 && Number.isFinite(nums[3]) ? Math.max(0, Math.min(1, nums[3])) : 1];
        }
      }
    }
    const mHex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (mHex) {
      let h = mHex[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
    }
    return null;
  };

  const parseGradientColor = (bgImage) => {
    if (!bgImage || bgImage === 'none') return null;
    if (!/gradient\\(/i.test(bgImage)) return null;
    const matches = bgImage.match(/rgba?\\([^)]+\\)|#[0-9a-fA-F]{3,6}/g) || [];
    const stops = matches.map(parseSingleColor).filter(c => c && c[3] > 0.05);
    if (stops.length === 0) return null;
    let r = 0, g = 0, b = 0, a = 0;
    for (const st of stops) { r += st[0]; g += st[1]; b += st[2]; a += st[3]; }
    return [r / stops.length, g / stops.length, b / stops.length, Math.min(1, a / stops.length)];
  };

  const blendOver = (fg, bg) => {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1
    ];
  };

  const relLum = ([r, g, b]) => {
    const toLin = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
  };

  const contrastRatio = (c1, c2) => {
    const l1 = relLum(c1);
    const l2 = relLum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const toHex = ([r, g, b]) => '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

  const htmlEl = document.documentElement;
  const bodyEl = document.body;
  const htmlCs = getComputedStyle(htmlEl);
  const bodyCs = getComputedStyle(bodyEl);
  const htmlBg = parseSingleColor(htmlCs.backgroundColor) || (expectedMode === 'light' ? [239, 244, 251, 1] : [7, 8, 10, 1]);
  const bodyBgRaw = parseSingleColor(bodyCs.backgroundColor) || [0, 0, 0, 0];
  const rootBg = blendOver(bodyBgRaw, [htmlBg[0], htmlBg[1], htmlBg[2], 1]);
  const rootLum = relLum(rootBg);

  const isLightClass = htmlEl.classList.contains('light');
  const isDarkClass = htmlEl.classList.contains('dark');
  const dataTheme = htmlEl.dataset.theme || '';
  const bodyText = (bodyEl.innerText || '').trim();
  const hasErrorBoundary = bodyText.includes('Something went wrong') && bodyText.includes('Reload Portal');
  const blankPage = bodyText.length < 20;

  // Effective background cache by walking ancestors bottom-up
  const bgCache = new WeakMap();
  const getEffectiveBg = (el) => {
    if (!el || el.nodeType !== 1) return rootBg;
    if (bgCache.has(el)) return bgCache.get(el);
    const chain = [];
    let cur = el;
    while (cur && cur.nodeType === 1) {
      chain.push(cur);
      cur = cur.parentElement;
    }
    let acc = rootBg;
    for (let i = chain.length - 1; i >= 0; i--) {
      const node = chain[i];
      const cs = getComputedStyle(node);
      const op = Number(cs.opacity);
      const opFactor = Number.isFinite(op) ? Math.max(0, Math.min(1, op)) : 1;
      const bgCol = parseSingleColor(cs.backgroundColor);
      if (bgCol && bgCol[3] > 0.01) {
        acc = blendOver([bgCol[0], bgCol[1], bgCol[2], bgCol[3] * opFactor], acc);
      }
      const gradCol = parseGradientColor(cs.backgroundImage);
      if (gradCol && gradCol[3] > 0.01) {
        acc = blendOver([gradCol[0], gradCol[1], gradCol[2], gradCol[3] * opFactor], acc);
      }
    }
    bgCache.set(el, acc);
    return acc;
  };

  const getAccumulatedOpacity = (el) => {
    let op = 1;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const v = Number(getComputedStyle(cur).opacity);
      if (Number.isFinite(v)) op *= v;
      cur = cur.parentElement;
    }
    return Math.max(0, Math.min(1, op));
  };

  const isVisibleEl = (el, rect) => {
    if (!rect || rect.width < 1 || rect.height < 1) return false;
    if (rect.width <= 1 && rect.height <= 1) return false;
    if (rect.bottom < 0 || rect.right < 0) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
      if (Number(cs.opacity) <= 0.05) return false;
      if (cur.getAttribute('aria-hidden') === 'true' && cur.tagName.toLowerCase() !== 'svg') {
        // decorative aria-hidden elements still skipped for text checks
        return false;
      }
      cur = cur.parentElement;
    }
    return true;
  };

  const makeSelector = (el) => {
    const tag = el.tagName.toLowerCase();
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).slice(0, 4).join('.') : '';
    return cls ? tag + '.' + cls : tag;
  };

  const criticalIssues = [];
  const warnings = [];
  const seenKeys = new Set();
  const clippingWarnings = [];
  const microFontWarnings = [];
  const placeholderWarnings = [];
  let checkedCount = 0;

  const isFormControl = (el) => ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);

  const hasDirectText = (el) => {
    for (const child of el.childNodes) {
      if (child.nodeType === 3 && child.nodeValue && child.nodeValue.trim().length > 0) {
        return true;
      }
    }
    return false;
  };

  const checkElement = (el) => {
    const tag = el.tagName.toUpperCase();
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'META', 'LINK', 'HEAD', 'TITLE', 'OPTION'].includes(tag)) return;
    if (tag === 'INPUT' && ['hidden', 'checkbox', 'radio', 'file', 'range', 'color'].includes((el.type || '').toLowerCase())) return;

    const isSvgText = tag === 'TEXT' || tag === 'TSPAN';
    const formCtrl = isFormControl(el);
    const directTxt = formCtrl || isSvgText ? Boolean((el.textContent || '').trim() || el.value || el.placeholder) : hasDirectText(el);
    if (!directTxt) return;

    const rect = el.getBoundingClientRect();
    if (!isVisibleEl(el, rect)) return;

    // Skip elements fully offscreen horizontally if inside overflow-hidden/scroll
    if (el.closest('.sr-only')) return;

    const cs = getComputedStyle(el);
    const fontSize = parseFloat(cs.fontSize) || 14;
    const fontWeight = parseInt(cs.fontWeight, 10) || 400;
    const isLargeText = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const bg = getEffectiveBg(el);
    const accOp = getAccumulatedOpacity(el);

    // Check placeholder separately for empty inputs/textareas
    if ((tag === 'INPUT' || tag === 'TEXTAREA') && !el.value && el.placeholder) {
      const phCs = getComputedStyle(el, '::placeholder');
      const phRaw = parseSingleColor(phCs.color);
      if (phRaw && phRaw[3] > 0.05) {
        const phFg = blendOver([phRaw[0], phRaw[1], phRaw[2], phRaw[3] * accOp], bg);
        const phRatio = contrastRatio(phFg, bg);
        checkedCount++;
        if (phRatio < 2.2) {
          const key = 'ph|' + makeSelector(el) + '|' + el.placeholder.slice(0, 20);
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            placeholderWarnings.push({
              selector: makeSelector(el),
              text: el.placeholder.slice(0, 35),
              contrast: Number(phRatio.toFixed(2)),
              fg: toHex(phFg),
              bg: toHex(bg),
              fontSize
            });
          }
        }
      }
      return;
    }

    const textSample = (formCtrl ? String(el.value || '') : Array.from(el.childNodes).filter(n => n.nodeType === 3).map(n => n.nodeValue).join(' ')).replace(/\\s+/g, ' ').trim();
    if (!textSample) return;

    // Skip disabled controls from hard contrast failure (mark as checked)
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;

    // Skip elements whose text is clipped by bg-clip-text gradient text
    if (cs.webkitBackgroundClip === 'text' || cs.backgroundClip === 'text') return;

    const rawFg = isSvgText ? parseSingleColor(cs.fill) : parseSingleColor(cs.color);
    if (!rawFg) return;

    // If foreground is practically transparent, it's invisible!
    const effFg = blendOver([rawFg[0], rawFg[1], rawFg[2], rawFg[3] * accOp], bg);
    const ratio = contrastRatio(effFg, bg);
    checkedCount++;

    const critThresh = formCtrl ? 3.0 : (isLargeText ? 2.5 : 3.0);
    const warnThresh = isLargeText ? 3.0 : 4.5;

    const fgHex = toHex(effFg);
    const bgHex = toHex(bg);
    const key = tag + '|' + makeSelector(el) + '|' + fgHex + '|' + bgHex;

    if (ratio < critThresh) {
      if (!seenKeys.has('crit|' + key)) {
        seenKeys.add('crit|' + key);
        criticalIssues.push({
          selector: makeSelector(el),
          text: textSample.slice(0, 40),
          contrast: Number(ratio.toFixed(2)),
          fg: fgHex,
          bg: bgHex,
          fontSize: Number(fontSize.toFixed(1)),
          isLargeText
        });
      }
    } else if (ratio < warnThresh) {
      if (!seenKeys.has('warn|' + key)) {
        seenKeys.add('warn|' + key);
        warnings.push({
          selector: makeSelector(el),
          text: textSample.slice(0, 40),
          contrast: Number(ratio.toFixed(2)),
          fg: fgHex,
          bg: bgHex,
          fontSize: Number(fontSize.toFixed(1)),
          isLargeText
        });
      }
    }

    // Micro-font check
    if (fontSize < 9 && !isSvgText && textSample.length >= 2) {
      const mk = 'micro|' + makeSelector(el) + '|' + fontSize;
      if (!seenKeys.has(mk)) {
        seenKeys.add(mk);
        microFontWarnings.push({ selector: makeSelector(el), text: textSample.slice(0, 30), fontSize: Number(fontSize.toFixed(1)) });
      }
    }

    // Clipping check on buttons & headings
    if ((tag === 'BUTTON' || /^H[1-6]$/.test(tag)) && cs.overflow === 'hidden' && cs.textOverflow !== 'ellipsis') {
      if (el.clientWidth > 20 && el.scrollWidth > el.clientWidth + 6) {
        const ck = 'clip|' + makeSelector(el) + '|' + textSample.slice(0, 20);
        if (!seenKeys.has(ck)) {
          seenKeys.add(ck);
          clippingWarnings.push({ selector: makeSelector(el), text: textSample.slice(0, 35), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth });
        }
      }
    }
  };

  const allEls = document.querySelectorAll('*');
  for (let i = 0; i < allEls.length; i++) {
    checkElement(allEls[i]);
  }

  // Horizontal overflow check
  const overflowPx = Math.round(htmlEl.scrollWidth - window.innerWidth);
  const overflowingEls = [];
  if (overflowPx > 2) {
    for (let i = 0; i < allEls.length; i++) {
      const el = allEls[i];
      if (el === htmlEl || el === bodyEl) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > window.innerWidth + 4 && getComputedStyle(el).position !== 'fixed') {
        overflowingEls.push({ selector: makeSelector(el), right: Math.round(r.right), vpWidth: window.innerWidth });
        if (overflowingEls.length >= 5) break;
      }
    }
  }

  // Broken images check
  const brokenImages = [];
  const imgs = document.querySelectorAll('img');
  for (const img of imgs) {
    const r = img.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (!img.complete || img.naturalWidth === 0) {
      brokenImages.push({ src: img.getAttribute('src') || '(empty)', alt: img.alt || '' });
    }
  }

  // Sort worst contrast first
  criticalIssues.sort((a, b) => a.contrast - b.contrast);
  warnings.sort((a, b) => a.contrast - b.contrast);

  return {
    pathname: window.location.pathname + window.location.search,
    themeState: { isLightClass, isDarkClass, dataTheme, rootBgHex: toHex(rootBg), rootLum: Number(rootLum.toFixed(3)) },
    hasErrorBoundary,
    blankPage,
    checkedCount,
    overflowPx,
    overflowingEls,
    brokenImages,
    criticalCount: criticalIssues.length,
    criticalIssues: criticalIssues.slice(0, 12),
    warningCount: warnings.length,
    warnings: warnings.slice(0, 8),
    placeholderWarnings: placeholderWarnings.slice(0, 5),
    clippingWarnings: clippingWarnings.slice(0, 5),
    microFontWarnings: microFontWarnings.slice(0, 5)
  };
}`;

let backendProc = null;
let viteProc = null;
let chromeProc = null;
let cdp = null;
let tmpChromeDir = '';
let dbConnected = false;
let dummyPlatformAdminId = null;
let dummyInstId = null;
let platformToken = null;

const consoleErrors = [];
const pageExceptions = [];
const failedApiResponses = [];
const auditResults = [];

const waitForAppReady = async (client, expectedPath = null, timeoutMs = 15000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const ready = await client.evalJS(`(() => {
        const preloader = document.querySelector('div.fixed.inset-0.z-\\\\[9999\\\\]');
        const routeSpinner = document.querySelector('main .animate-spin');
        const bodyLen = (document.body?.innerText || '').trim().length;
        return {
          path: window.location.pathname,
          hasPreloader: Boolean(preloader),
          hasSpinner: Boolean(routeSpinner),
          bodyLen
        };
      })()`);
      const pathOk = !expectedPath || ready.path === expectedPath.split('?')[0];
      if (!ready.hasPreloader && !ready.hasSpinner && ready.bodyLen > 10 && pathOk) {
        await sleep(450);
        return true;
      }
    } catch { /* navigating */ }
    await sleep(250);
  }
  await sleep(400);
  return false;
};

const setSessionAndNavigate = async (client, { url, token = null, instId = null, themeMode = 'dark', accentColor = null }) => {
  await client.evalJS(`(() => {
    localStorage.setItem('edustride_theme_mode', ${JSON.stringify(themeMode)});
    if (${JSON.stringify(accentColor)}) {
      localStorage.setItem('edustride_theme_color', ${JSON.stringify(accentColor)});
    }
    if (${JSON.stringify(token)}) {
      localStorage.setItem('token', ${JSON.stringify(token)});
    } else {
      localStorage.removeItem('token');
    }
    if (${JSON.stringify(instId)}) {
      localStorage.setItem('edustride_active_institution_id', ${JSON.stringify(instId)});
    } else {
      localStorage.removeItem('edustride_active_institution_id');
    }
    if (${JSON.stringify(themeMode)} === 'light') {
      document.documentElement.classList.add('light');
      document.documentElement.classList.remove('dark');
      document.documentElement.dataset.theme = 'light';
    } else {
      document.documentElement.classList.add('dark');
      document.documentElement.classList.remove('light');
      document.documentElement.dataset.theme = 'dark';
    }
  })()`);
  await client.navigate(url);
  await waitForAppReady(client, new URL(url).pathname);
};

const sanitizeFile = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

try {
  const chromeBin = findBrowserBinary();
  if (!chromeBin) {
    throw new Error('No Chromium-based browser (Chrome/Edge) found. Set CHROME_PATH env var.');
  }
  console.log(`=== EduStride UI/UX & Light/Dark Theme Audit ===`);
  console.log(`Browser: ${chromeBin}`);
  if (SCREENSHOT_DIR) {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    console.log(`Screenshots: ${SCREENSHOT_DIR}`);
  }

  // 1. Ensure backend is up on BACKEND_PORT (Vite proxies /api, /uploads, /socket.io there)
  if (!(await isServerUp(`${BACKEND_URL}/healthz`))) {
    console.log(`Starting backend server on port ${BACKEND_PORT}...`);
    backendProc = spawn(process.execPath, ['server.js'], {
      cwd: BACKEND_DIR,
      env: { ...process.env, PORT: String(BACKEND_PORT), NODE_ENV: 'development' },
      stdio: 'ignore'
    });
    let up = false;
    for (let i = 0; i < 50; i++) {
      if (await isServerUp(`${BACKEND_URL}/healthz`)) { up = true; break; }
      await sleep(500);
    }
    if (!up) throw new Error(`Backend failed to start on ${BACKEND_URL}`);
  } else {
    console.log(`Using existing healthy backend on ${BACKEND_URL}`);
  }

  // 2. Start Vite dev server on VITE_PORT
  console.log(`Starting Vite frontend on port ${VITE_PORT}...`);
  const viteBin = path.join(FRONTEND_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  viteProc = spawn(process.execPath, [viteBin, '--port', String(VITE_PORT), '--strictPort', '--host', '127.0.0.1'], {
    cwd: FRONTEND_DIR,
    stdio: 'ignore'
  });
  let viteUp = false;
  for (let i = 0; i < 40; i++) {
    if (await isServerUp(`${APP_URL}/`)) { viteUp = true; break; }
    await sleep(400);
  }
  if (!viteUp) throw new Error(`Vite failed to start on ${APP_URL}`);

  // 3. Seed isolated dummy institution + realistic data (zero email spam!)
  await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
  dbConnected = true;

  const pwHash = await bcrypt.hash(PLATFORM_PASS, 10);
  const pIns = await mongoose.connection.collection('users').insertOne({
    institution: null, email: PLATFORM_EMAIL, password: pwHash, role: 'PlatformAdmin',
    studentProfile: null, profile_pic: null, theme_color: null, tokenVersion: 0,
    createdAt: new Date(), updatedAt: new Date()
  });
  dummyPlatformAdminId = pIns.insertedId;

  platformToken = (await api('POST', '/api/auth/login', {
    body: { email: PLATFORM_EMAIL, password: PLATFORM_PASS, institution_code: 'PLATFORM' }
  })).json?.token;

  const ist = getIST();
  const instRes = await api('POST', '/api/platform/institutions', {
    token: platformToken,
    body: {
      code: DUMMY_CODE,
      name: 'EduStride UI Audit Academy',
      tagline: 'Light & Dark Theme Verification Sandbox',
      contact_email: TEST_EMAIL,
      contact_phone: TEST_PHONE,
      admin_email: ADMIN_EMAIL,
      admin_password: ADMIN_PASS,
      starter_classes: ['IX', 'X']
    }
  });
  dummyInstId = instRes.json?.data?.id;
  if (!dummyInstId) throw new Error(`Failed to provision dummy institution: ${JSON.stringify(instRes.json)}`);

  const adminToken = (await api('POST', '/api/auth/login', {
    body: { email: ADMIN_EMAIL, password: ADMIN_PASS, institution_code: DUMMY_CODE }
  })).json?.token;

  const teacherReg = await api('POST', '/api/auth/register', {
    token: adminToken,
    body: { email: TEACHER_EMAIL, password: TEACHER_PASS, role: 'Teacher' }
  });
  const teacherToken = teacherReg.json?.token;

  await api('POST', '/api/subjects', { token: adminToken, body: { name: 'Mathematics', class_level: 'IX', total_chapters: 10 } });
  const ttGet = await api('GET', '/api/timetable', { token: adminToken });
  const ttData = (ttGet.json?.data || []).map(d =>
    d.day === ist.weekday ? { ...d, slots: [{ time: '09:00 AM - 10:00 AM', subject: 'Mathematics', grade: 'IX' }] } : d
  );
  await api('PUT', '/api/timetable', { token: adminToken, body: { data: ttData } });

  const s1 = (await api('POST', '/api/students', {
    token: adminToken,
    body: { name: 'Aarav Dummy One', class_level: 'IX', parent_name: 'Dummy Parent One', parent_email: TEST_EMAIL, primary_contact: TEST_PHONE, monthly_fee: 1500 }
  })).json?.data;
  const s2 = (await api('POST', '/api/students', {
    token: adminToken,
    body: { name: 'Diya Dummy Two', class_level: 'IX', parent_name: 'Dummy Parent Two', parent_email: TEST_EMAIL, primary_contact: TEST_PHONE, monthly_fee: 1200 }
  })).json?.data;

  const s1Reg = await api('POST', '/api/auth/register', {
    token: adminToken,
    body: { email: STUDENT1_EMAIL, password: STUDENT1_PASS, role: 'Student', student_id: s1._id }
  });
  const student1Token = s1Reg.json?.token;

  await api('POST', '/api/students/attendance/bulk', {
    token: adminToken,
    body: {
      class_level: 'IX', date: ist.dateStr, session_name: 'Session 1',
      attendance_list: [{ student_id: s1._id, status: 'Present' }, { student_id: s2._id, status: 'Absent' }]
    }
  });
  await api('POST', `/api/students/${s1._id}/test-scores`, {
    token: adminToken,
    body: { subject: 'Mathematics', test_name: 'Unit Test 1', marks_obtained: 88, total_marks: 100 }
  });
  await api('PUT', '/api/fees/manual', {
    token: adminToken,
    body: { student_id: s2._id, month_name: ist.monthName, status: 'Paid', amount_paid: 1200, transaction_method: 'UI QA Cash' }
  });

  // LMS materials (Drafting + Notes Distributed)
  await api('POST', '/api/study-materials/upload', {
    token: adminToken,
    formData: makeForm({ class_level: 'IX', subject: 'Mathematics', chapter_name: 'Draft Algebra', status: 'Drafting' }, { name: 'file', buffer: VALID_PDF, filename: 'draft.pdf', type: 'application/pdf' })
  });
  await api('POST', '/api/study-materials/upload', {
    token: adminToken,
    formData: makeForm({ class_level: 'IX', subject: 'Mathematics', chapter_name: 'Quadratic Equations', status: 'Notes Distributed' }, { name: 'file', buffer: VALID_PDF, filename: 'quad.pdf', type: 'application/pdf' })
  });

  // Special Batch owned by Teacher
  const sb = (await api('POST', '/api/special-batches', {
    token: teacherToken,
    body: { name: 'Olympiad Prep Batch', subject: 'Mathematics', description: 'Weekly advanced problem solving', status: 'Active' }
  })).json?.data;
  await api('POST', `/api/special-batches/${sb._id}/students`, { token: teacherToken, body: { studentIds: [s1._id] } });
  await api('POST', `/api/special-batches/${sb._id}/extra-lessons`, {
    token: teacherToken,
    formData: makeForm({ title: 'Mock Set 1', subject: 'Mathematics', workflow_stage: 'Notes Distributed' }, { name: 'file', buffer: VALID_PDF, filename: 'mock.pdf', type: 'application/pdf' })
  });
  await api('POST', `/api/special-batches/${sb._id}/attendance`, {
    token: teacherToken, body: { date: ist.dateStr, session_name: 'Batch Session 1', records: [{ student: s1._id, status: 'Present' }] }
  });
  await api('POST', `/api/special-batches/${sb._id}/test-scores`, {
    token: teacherToken, body: { test_name: 'Mock Exam 1', subject: 'Mathematics', total_marks: 50, passing_marks: 20, scores: [{ student: s1._id, marks_obtained: 44 }] }
  });

  // Biometric device + template + ENTRY log (parent_alerts_enabled: false => zero emails sent!)
  const devId = `UIQA_GATE_${SHORT_TS}`;
  const devRes = await api('POST', '/api/biometric/devices', { token: adminToken, body: { device_id: devId, name: 'Main Gate UI Scanner' } });
  const devHeaders = { 'x-device-id': devId, 'x-device-key': devRes.json?.data?.api_key };
  await api('PUT', `/api/biometric/devices/${devId}/toggle`, { token: adminToken, body: { cooldown_seconds: 5, parent_alerts_enabled: false, auto_mark_attendance: false } });
  const enr = await api('POST', `/api/biometric/devices/${devId}/enroll`, { token: adminToken, body: { student_id: s1._id, finger_index: 1 } });
  const { command_id, slot_id } = enr.json.data.pending_command;
  await api('POST', '/api/biometric/device/command-ack', { headers: devHeaders, body: { command_id, action: 'ENROLL', status: 'COMPLETED', slot_id } });
  await api('POST', '/api/biometric/device/scan', { headers: devHeaders, body: { slot_id, scan_id: `uiqa-scan-${TS}` } });

  // Seed 2 chat messages (sent + received) directly into dummy institution
  await mongoose.connection.collection('chatmessages').insertMany([
    {
      institution: new mongoose.Types.ObjectId(String(dummyInstId)),
      class_level: 'IX',
      sender_id: new mongoose.Types.ObjectId(String(s1Reg.json.user.id)),
      sender_name: s1.name,
      sender_role: 'Student',
      message_text: 'Hello sir, could you share the homework sheet for Quadratic Equations?',
      reactions: [],
      created_at: new Date(Date.now() - 120000)
    },
    {
      institution: new mongoose.Types.ObjectId(String(dummyInstId)),
      class_level: 'IX',
      sender_id: new mongoose.Types.ObjectId(String((await api('GET', '/api/auth/me', { token: adminToken })).json.user.id)),
      sender_name: 'Admin',
      sender_role: 'SuperAdmin',
      message_text: 'Sure! It has been uploaded to the LMS portal under Mathematics.',
      reactions: [{ emoji: '👍', sender_name: s1.name, sender_id: String(s1Reg.json.user.id) }],
      created_at: new Date(Date.now() - 60000)
    }
  ]);

  console.log(`Seeded dummy institution ${DUMMY_CODE} (${dummyInstId}). Launching headless browser...`);

  // 4. Launch headless Chrome/Edge via CDP
  tmpChromeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'edustride-ui-audit-'));
  const { proc, pageWsUrl } = await launchChrome(chromeBin, tmpChromeDir);
  chromeProc = proc;
  cdp = new CDPClient(pageWsUrl);
  await cdp.connect();

  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');

  cdp.on('Runtime.exceptionThrown', (params) => {
    const msg = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'Uncaught exception';
    pageExceptions.push(msg.slice(0, 200));
  });
  cdp.on('Log.entryAdded', (params) => {
    if (params.entry?.level === 'error' && !String(params.entry.text || '').includes('favicon')) {
      consoleErrors.push(`[${params.entry.source}] ${String(params.entry.text || '').slice(0, 180)}`);
    }
  });
  cdp.on('Network.responseReceived', (params) => {
    const status = params.response?.status || 0;
    const url = params.response?.url || '';
    if (url.includes('/api/') && status >= 500) {
      failedApiResponses.push(`${status} ${url}`);
    }
  });

  // Prime origin so localStorage is accessible
  await cdp.setViewport(1440, 900, false);
  await cdp.navigate(`${APP_URL}/login`);
  await waitForAppReady(cdp, '/login');

  // =========================================================================
  // TEST 1: Interactive ThemeToggle Tests (Login corner + Sidebar pill)
  // =========================================================================
  console.log('\n--- Interactive ThemeToggle Checks ---');
  {
    await setSessionAndNavigate(cdp, { url: `${APP_URL}/login`, token: null, themeMode: 'dark' });
    const clickedLight = await cdp.evalJS(`(() => {
      const btn = document.querySelector('button[aria-label*="Switch to light"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await sleep(150);
    const toggledLight = await cdp.evalJS(`(() => ({
      found: ${JSON.stringify(clickedLight)},
      isLight: document.documentElement.classList.contains('light'),
      saved: localStorage.getItem('edustride_theme_mode')
    }))()`);
    const clickedDark = await cdp.evalJS(`(() => {
      const btn = document.querySelector('button[aria-label*="Switch to dark"]');
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await sleep(150);
    const toggledDark = await cdp.evalJS(`(() => ({
      found: ${JSON.stringify(clickedDark)},
      isDark: document.documentElement.classList.contains('dark'),
      saved: localStorage.getItem('edustride_theme_mode')
    }))()`);
    const pass = Boolean(toggledLight.found && toggledLight.isLight && toggledLight.saved === 'light' && toggledDark.found && toggledDark.isDark && toggledDark.saved === 'dark');
    auditResults.push({ label: 'Toggle: /login corner switcher (Dark <-> Light)', status: pass ? 'PASS' : 'FAIL', critical: pass ? 0 : 1, detail: JSON.stringify({ toggledLight, toggledDark }) });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] Toggle: /login corner switcher (Dark <-> Light)`);
  }

  {
    await setSessionAndNavigate(cdp, { url: `${APP_URL}/`, token: adminToken, themeMode: 'dark' });
    const clickedPillLight = await cdp.evalJS(`(() => {
      const grp = document.querySelector('[aria-label="Color theme mode"]');
      if (!grp) return false;
      const btn = Array.from(grp.querySelectorAll('button')).find(b => /light/i.test(b.textContent || ''));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await sleep(150);
    const pillLight = await cdp.evalJS(`(() => ({
      found: ${JSON.stringify(clickedPillLight)},
      isLight: document.documentElement.classList.contains('light'),
      saved: localStorage.getItem('edustride_theme_mode')
    }))()`);
    const clickedPillDark = await cdp.evalJS(`(() => {
      const grp = document.querySelector('[aria-label="Color theme mode"]');
      if (!grp) return false;
      const btn = Array.from(grp.querySelectorAll('button')).find(b => /dark/i.test(b.textContent || ''));
      if (!btn) return false;
      btn.click();
      return true;
    })()`);
    await sleep(150);
    const pillDark = await cdp.evalJS(`(() => ({
      found: ${JSON.stringify(clickedPillDark)},
      isDark: document.documentElement.classList.contains('dark'),
      saved: localStorage.getItem('edustride_theme_mode')
    }))()`);
    const pass = Boolean(pillLight.found && pillLight.isLight && pillLight.saved === 'light' && pillDark.found && pillDark.isDark && pillDark.saved === 'dark');
    auditResults.push({ label: 'Toggle: Sidebar pill switcher (Dark <-> Light)', status: pass ? 'PASS' : 'FAIL', critical: pass ? 0 : 1, detail: JSON.stringify({ pillLight, pillDark }) });
    console.log(`[${pass ? 'PASS' : 'FAIL'}] Toggle: Sidebar pill switcher (Dark <-> Light)`);
  }

  // =========================================================================
  // TEST 2: Full Route × Theme × Viewport Sweep
  // =========================================================================
  const routes = [
    { name: 'Login', path: '/login', token: null, shot: true },
    { name: 'Branded Login', path: `/login?code=${DUMMY_CODE}`, token: null, shot: false },
    { name: 'PlatformAdmin', path: '/platform', token: platformToken, shot: true },
    { name: 'Dashboard (Admin)', path: '/', token: adminToken, shot: true },
    { name: 'ClassGrid IX', path: '/class/IX', token: adminToken, shot: true },
    { name: 'Fees', path: '/fees', token: adminToken, shot: true },
    { name: 'LMS', path: '/lms', token: adminToken, shot: true },
    { name: 'SpecialBatches', path: '/special-batches', token: adminToken, shot: true },
    { name: 'Timetable', path: '/timetable', token: adminToken, shot: false },
    { name: 'BiometricGate', path: '/biometric-gate', token: adminToken, shot: true },
    { name: 'ClassChat', path: '/chats', token: adminToken, shot: true },
    { name: 'Register', path: '/register', token: adminToken, shot: false },
    { name: 'Automations', path: '/automations', token: adminToken, shot: true },
    { name: 'Dashboard (Student)', path: '/', token: student1Token, shot: false }
  ];

  const viewports = [
    { name: 'Desktop', width: 1440, height: 900, mobile: false },
    { name: 'Mobile', width: 390, height: 844, mobile: true }
  ];

  const modes = ['dark', 'light'];

  console.log('\n--- Route x Theme x Viewport Audit ---');
  for (const vp of viewports) {
    await cdp.setViewport(vp.width, vp.height, vp.mobile);
    for (const mode of modes) {
      for (const route of routes) {
        const label = `${vp.name} | ${mode.toUpperCase()} | ${route.name}`;
        await setSessionAndNavigate(cdp, {
          url: `${APP_URL}${route.path}`,
          token: route.token,
          themeMode: mode,
          accentColor: 'indigo'
        });

        const audit = await cdp.evalJS(`(${IN_PAGE_AUDIT_FN})(${JSON.stringify(mode)})`);
        const themeLumOk = mode === 'light'
          ? (audit.themeState.isLightClass && audit.themeState.rootLum >= 0.70)
          : (audit.themeState.isDarkClass && audit.themeState.rootLum <= 0.15);
        const overflowFail = audit.overflowPx > 2;
        const criticalCount =
          audit.criticalCount +
          (audit.hasErrorBoundary ? 1 : 0) +
          (audit.blankPage ? 1 : 0) +
          (!themeLumOk ? 1 : 0) +
          audit.brokenImages.length +
          (overflowFail ? 1 : 0);
        const status = criticalCount > 0 ? 'FAIL' : (audit.warningCount > 0 || audit.placeholderWarnings.length > 0 || audit.clippingWarnings.length > 0 ? 'WARN' : 'PASS');

        auditResults.push({
          label,
          status,
          critical: criticalCount,
          warnings: audit.warningCount,
          checked: audit.checkedCount,
          overflowPx: audit.overflowPx,
          audit
        });

        const summary = `checked=${audit.checkedCount}, crit=${audit.criticalCount}, warn=${audit.warningCount}, overflow=${audit.overflowPx}px, lum=${audit.themeState.rootLum}`;
        console.log(`[${status}] ${label} — ${summary}`);
        if (audit.criticalIssues.length > 0) {
          for (const iss of audit.criticalIssues.slice(0, 4)) {
            console.log(`   CRIT ${iss.contrast}:1 (${iss.fg} on ${iss.bg}, ${iss.fontSize}px) ${iss.selector} "${iss.text}"`);
          }
        }
        if (overflowFail) {
          console.log(`   OVERFLOW +${audit.overflowPx}px: ${audit.overflowingEls.map(e => `${e.selector}(r=${e.right})`).join(', ')}`);
        }
        if (audit.brokenImages.length > 0) {
          console.log(`   BROKEN IMGS: ${audit.brokenImages.map(i => i.src).join(', ')}`);
        }

        if (SCREENSHOT_DIR && (route.shot || criticalCount > 0)) {
          const fname = `${sanitizeFile(vp.name)}_${mode}_${sanitizeFile(route.name)}.png`;
          await cdp.captureScreenshot(path.join(SCREENSHOT_DIR, fname)).catch(() => {});
        }
      }
    }
  }

  // =========================================================================
  // TEST 3: All 6 Accent Colors in Light Mode (Desktop Dashboard)
  // =========================================================================
  console.log('\n--- Accent Color Matrix (Desktop | LIGHT | Dashboard) ---');
  await cdp.setViewport(1440, 900, false);
  for (const [accentKey, palette] of Object.entries(ACCENT_PALETTES)) {
    const varsEntries = Object.entries(palette).map(([k, hex]) => {
      const c = hex.replace('#', '');
      return [`--color-primary-${k}`, `${parseInt(c.slice(0, 2), 16)} ${parseInt(c.slice(2, 4), 16)} ${parseInt(c.slice(4, 6), 16)}`];
    });
    await setSessionAndNavigate(cdp, { url: `${APP_URL}/`, token: adminToken, themeMode: 'light', accentColor: accentKey });
    await cdp.evalJS(`(() => {
      const pairs = ${JSON.stringify(varsEntries)};
      for (const [k, v] of pairs) document.documentElement.style.setProperty(k, v);
    })()`);
    await sleep(250);
    const audit = await cdp.evalJS(`(${IN_PAGE_AUDIT_FN})('light')`);
    const status = audit.criticalCount > 0 ? 'FAIL' : (audit.warningCount > 0 ? 'WARN' : 'PASS');
    auditResults.push({ label: `Accent | LIGHT | ${accentKey}`, status, critical: audit.criticalCount, warnings: audit.warningCount, checked: audit.checkedCount, overflowPx: audit.overflowPx, audit });
    console.log(`[${status}] Accent | LIGHT | ${accentKey} — checked=${audit.checkedCount}, crit=${audit.criticalCount}, warn=${audit.warningCount}`);
    if (audit.criticalIssues.length > 0) {
      for (const iss of audit.criticalIssues.slice(0, 3)) {
        console.log(`   CRIT ${iss.contrast}:1 (${iss.fg} on ${iss.bg}, ${iss.fontSize}px) ${iss.selector} "${iss.text}"`);
      }
    }
    if (SCREENSHOT_DIR && (accentKey === 'amber' || accentKey === 'emerald' || audit.criticalCount > 0)) {
      await cdp.captureScreenshot(path.join(SCREENSHOT_DIR, `accent_light_${accentKey}.png`)).catch(() => {});
    }
  }
} finally {
  console.log('\n=== Teardown & Zero-Residue Verification ===');
  try { cdp?.close(); } catch { /* ignore */ }
  if (chromeProc && !chromeProc.killed) {
    chromeProc.kill('SIGTERM');
    await sleep(300);
    if (!chromeProc.killed) chromeProc.kill('SIGKILL');
  }
  if (tmpChromeDir && fs.existsSync(tmpChromeDir)) {
    try { fs.rmSync(tmpChromeDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  if (dummyInstId && platformToken) {
    try {
      const r = await api('DELETE', `/api/platform/institutions/${dummyInstId}`, { token: platformToken, body: { confirm_code: DUMMY_CODE } });
      console.log(`[${r.status === 200 ? 'PASS' : 'FAIL'}] Cleanup institution ${DUMMY_CODE} — ${r.json?.message || r.status}`);
    } catch (e) {
      console.log(`[FAIL] Cleanup institution — ${e.message}`);
    }
  }
  if (dbConnected) {
    try {
      if (dummyPlatformAdminId) {
        await mongoose.connection.collection('users').deleteOne({ _id: dummyPlatformAdminId });
      }
      const oid = dummyInstId ? new mongoose.Types.ObjectId(String(dummyInstId)) : null;
      let residue = 0;
      if (oid) {
        for (const col of ['users','students','classlevels','attendances','feeledgers','subjects','studymaterials','timetables','chatmessages','specialbatches','biometricdevices','fingerprinttemplates','gateentrylogs','systemsettings']) {
          residue += await mongoose.connection.collection(col).countDocuments({ institution: oid });
        }
        residue += await mongoose.connection.collection('institutions').countDocuments({ _id: oid });
      }
      residue += await mongoose.connection.collection('users').countDocuments({ email: PLATFORM_EMAIL });
      console.log(`[${residue === 0 ? 'PASS' : 'FAIL'}] Zero-residue MongoDB verification — ${residue} dummy docs remaining`);
    } finally {
      await mongoose.connection.close().catch(() => {});
    }
  }
  if (viteProc && !viteProc.killed) {
    viteProc.kill('SIGTERM');
    await sleep(300);
    if (!viteProc.killed) viteProc.kill('SIGKILL');
  }
  if (backendProc && !backendProc.killed) {
    backendProc.kill('SIGTERM');
    await sleep(300);
    if (!backendProc.killed) backendProc.kill('SIGKILL');
  }

  const passed = auditResults.filter(r => r.status === 'PASS').length;
  const warned = auditResults.filter(r => r.status === 'WARN').length;
  const failed = auditResults.filter(r => r.status === 'FAIL').length;

  console.log('\n=================================================');
  console.log(`UI/THEME AUDIT SUMMARY: ${passed} PASS, ${warned} WARN (AA 3.0-4.49), ${failed} FAIL (Critical <3.0 / Layout)`);
  console.log(`Runtime Exceptions: ${pageExceptions.length}, Console Errors: ${consoleErrors.length}, API 5xx: ${failedApiResponses.length}`);
  if (pageExceptions.length) console.log('Exceptions:', pageExceptions.slice(0, 5));
  if (consoleErrors.length) console.log('Console Errors:', consoleErrors.slice(0, 5));
  if (failedApiResponses.length) console.log('API 5xx:', failedApiResponses.slice(0, 5));
  if (failed > 0) {
    console.log('\nFAILED CHECKS:');
    for (const f of auditResults.filter(r => r.status === 'FAIL')) {
      console.log(`  - ${f.label} (critical=${f.critical}, overflow=${f.overflowPx ?? 0}px)`);
    }
    process.exitCode = 1;
  }
  console.log('=================================================');
}
