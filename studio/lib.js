// studio/lib.js — API client, Etsy OAuth (PKCE), local library (IndexedDB), image helpers.

const KEY_STORE = 'studio_key';
const ETSY_STORE = 'studio_etsy';

const ls = {
  get(k, fallback = null) { try { const v = localStorage.getItem(k); return v == null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

// ---------------------------------------------------------------- access key
export const accessKey = {
  get: () => ls.get(KEY_STORE, ''),
  set: (v) => ls.set(KEY_STORE, v),
  clear: () => ls.del(KEY_STORE),
};

let askForKey = async () => null; // set by app.js (opens a modal)
export function onNeedKey(fn) { askForKey = fn; }

export class ApiError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

async function call(path, { method = 'GET', body, etsy = false, raw = false, retry = true } = {}) {
  let key = accessKey.get();
  if (!key) { key = await askForKey(); if (!key) throw new ApiError('Studio access key required', 401, 'BAD_ACCESS_KEY'); }
  const headers = { 'X-Studio-Key': key };
  if (body) headers['Content-Type'] = 'application/json';
  if (etsy) {
    const t = etsyAuth.token();
    if (!t) throw new ApiError('Connect your Etsy shop first.', 401, 'NO_ETSY_TOKEN');
    headers['X-Etsy-Token'] = t;
  }
  const r = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (raw && r.ok) return r;
  const data = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) {
    if (data.code === 'BAD_ACCESS_KEY' && retry) {
      accessKey.clear();
      return call(path, { method, body, etsy, raw, retry: false });
    }
    if (data.code === 'ETSY_TOKEN_EXPIRED' && retry && etsy) {
      if (await etsyAuth.refresh()) return call(path, { method, body, etsy, raw, retry: false });
    }
    throw new ApiError(data.error || `HTTP ${r.status}`, r.status, data.code);
  }
  return data;
}

export const api = {
  generate: (payload) => call('/api/studio/generate', { method: 'POST', body: payload }),
  listings: (q = '') => call(`/api/etsy/listings?q=${encodeURIComponent(q)}`, { etsy: true }),
  pushMedia: (payload) => call('/api/etsy/listing-media', { method: 'POST', body: payload, etsy: true }),
  async etsyImage(url) {
    const r = await call(`/api/etsy/image?url=${encodeURIComponent(url)}`, { raw: true });
    return blobToDataUrl(await r.blob());
  },
};

// ---------------------------------------------------------------- Etsy OAuth (PKCE S256)
function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomString(n = 64) {
  const bytes = crypto.getRandomValues(new Uint8Array(n));
  return b64url(bytes).slice(0, n);
}
const redirectUri = () => `${location.origin}/studio`;

export const etsyAuth = {
  token() {
    const s = ls.get(ETSY_STORE);
    if (s?.accessToken) return s.accessToken;
    const dash = ls.get('etsy_mgr_v2'); // shared with the main dashboard
    return dash?.accessToken || '';
  },
  connected() { return !!this.token(); },
  disconnect() { ls.del(ETSY_STORE); },
  async connect() {
    const cfg = await fetch('/api/etsy/config').then((r) => r.json());
    if (!cfg.clientId) throw new Error('ETSY_API_KEYSTRING is not set on the server.');
    const verifier = randomString(64);
    const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const state = randomString(24);
    sessionStorage.setItem('studio_pkce', JSON.stringify({ verifier, state, back: location.hash }));
    const u = new URL('https://www.etsy.com/oauth/connect');
    u.search = new URLSearchParams({
      response_type: 'code', client_id: cfg.clientId, redirect_uri: redirectUri(),
      scope: cfg.scopes, state, code_challenge: challenge, code_challenge_method: 'S256',
    }).toString();
    location.href = u.toString();
  },
  /** Call once on page load; finishes the OAuth round-trip if we're on the callback. */
  async handleCallback() {
    const p = new URLSearchParams(location.search);
    const code = p.get('code');
    if (!code && !p.get('error')) return null;
    const saved = JSON.parse(sessionStorage.getItem('studio_pkce') || 'null');
    sessionStorage.removeItem('studio_pkce');
    history.replaceState({}, '', `/studio${saved?.back || ''}`);
    if (p.get('error')) throw new Error(p.get('error_description') || p.get('error'));
    if (!saved || saved.state !== p.get('state')) throw new Error('Etsy login expired — try Connect again.');
    const r = await fetch('/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'exchange', code, code_verifier: saved.verifier, redirect_uri: redirectUri() }),
    });
    const d = await r.json();
    if (!d.access_token) throw new Error(d.details || d.error || 'Etsy connection failed');
    ls.set(ETSY_STORE, { accessToken: d.access_token, refreshToken: d.refresh_token, at: Date.now() });
    return true;
  },
  async refresh() {
    const s = ls.get(ETSY_STORE) || {};
    const rt = s.refreshToken || ls.get('etsy_mgr_v2')?.refreshToken;
    if (!rt) return false;
    const r = await fetch('/api/token', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'refresh', refresh_token: rt }),
    });
    const d = await r.json().catch(() => ({}));
    if (!d.access_token) { this.disconnect(); return false; }
    ls.set(ETSY_STORE, { accessToken: d.access_token, refreshToken: d.refresh_token || rt, at: Date.now() });
    return true;
  },
};

// ---------------------------------------------------------------- Library (IndexedDB)
const DB_NAME = 'ai-studio';
let dbPromise;
function db() {
  dbPromise ||= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('items', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction('items', mode);
    const out = fn(t.objectStore('items'));
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  });
}
export const library = {
  async add(item) {
    const rec = { id: crypto.randomUUID(), createdAt: Date.now(), ...item };
    await tx('readwrite', (s) => s.put(rec));
    return rec;
  },
  async all() {
    const items = await tx('readonly', (s) => s.getAll());
    return (items || []).sort((a, b) => b.createdAt - a.createdAt);
  },
  remove: (id) => tx('readwrite', (s) => s.delete(id)),
};

// ---------------------------------------------------------------- image helpers
export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
export async function dataUrlToBlob(dataUrl) { return (await fetch(dataUrl)).blob(); }

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = src;
  });
}

/** Downscale any uploaded photo so requests stay small (Vercel caps bodies at 4.5 MB). */
export async function prepareImage(fileOrDataUrl, maxSide = 1600, quality = 0.9) {
  const src = typeof fileOrDataUrl === 'string' ? fileOrDataUrl : await blobToDataUrl(fileOrDataUrl);
  const img = await loadImage(src);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return c.toDataURL('image/jpeg', quality);
}

/** Center-crop ("cover") an image to exact pixel dimensions. */
export async function cropTo(src, w, h, type = 'image/jpeg') {
  const img = await loadImage(src);
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * s, dh = img.naturalHeight * s;
  ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  return c.toDataURL(type, 0.92);
}

/** Small "AI-generated" tag in the corner (Options → AI label). */
export async function stampLabel(src, text = 'AI-generated') {
  const img = await loadImage(src);
  const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const fs = Math.max(12, Math.round(c.width / 55));
  ctx.font = `600 ${fs}px system-ui, sans-serif`;
  const pad = fs * 0.6, tw = ctx.measureText(text).width;
  const bw = tw + pad * 2, bh = fs + pad * 1.2;
  const x = c.width - bw - fs, y = c.height - bh - fs;
  ctx.fillStyle = 'rgba(0,0,0,.55)';
  ctx.beginPath(); ctx.roundRect(x, y, bw, bh, bh / 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
  ctx.fillText(text, x + pad, y + bh / 2 + 1);
  return c.toDataURL('image/jpeg', 0.92);
}

export async function download(dataUrlOrBlob, filename) {
  const blob = typeof dataUrlOrBlob === 'string' ? await dataUrlToBlob(dataUrlOrBlob) : dataUrlOrBlob;
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function slug(s, n = 40) {
  return String(s || 'studio').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, n) || 'studio';
}
