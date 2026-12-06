// api/_lib/http.js — shared helpers for the AI Studio + Etsy endpoints.
// Files inside api/_lib are not exposed as routes by Vercel (underscore prefix).

import crypto from 'crypto';

export function cors(res, methods = 'GET, POST, OPTIONS') {
  res.setHeader('Access-Control-Allow-Origin', process.env.STUDIO_ALLOWED_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', methods);
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Studio-Key, X-Etsy-Token'
  );
  res.setHeader('Cache-Control', 'no-store');
}

export function sendError(res, status, message, extra = {}) {
  return res.status(status).json({ error: message, ...extra });
}

/**
 * Every endpoint that spends money (image generation, Claude) or touches the
 * Etsy shop is locked behind STUDIO_ACCESS_KEY. If the env var is missing we
 * fail CLOSED so a fresh deploy can't be used by strangers to burn API credits.
 */
export function requireStudioKey(req, res) {
  const expected = process.env.STUDIO_ACCESS_KEY;
  if (!expected) {
    sendError(res, 503, 'STUDIO_ACCESS_KEY is not set on the server. Add it in Vercel → Settings → Environment Variables, then redeploy.', { code: 'NO_ACCESS_KEY' });
    return false;
  }
  const given = String(req.headers['x-studio-key'] || '');
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    sendError(res, 401, 'Wrong or missing studio access key.', { code: 'BAD_ACCESS_KEY' });
    return false;
  }
  return true;
}

// Best-effort per-IP rate limit. Serverless instances don't share memory, so
// this is a speed bump, not a wall — the access key is the real protection.
const HITS = new Map();
export function rateLimit(req, res, { limit = 30, windowMs = 60_000 } = {}) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const rec = HITS.get(ip) || { count: 0, start: now };
  if (now - rec.start > windowMs) { rec.count = 0; rec.start = now; }
  rec.count += 1;
  HITS.set(ip, rec);
  if (rec.count > limit) {
    sendError(res, 429, 'Too many requests — slow down for a minute.');
    return false;
  }
  return true;
}

export async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

/** "data:image/png;base64,AAAA" or raw base64 → { mime, data } */
export function parseDataUrl(input, fallbackMime = 'image/jpeg') {
  if (!input || typeof input !== 'string') return null;
  const m = input.match(/^data:([^;]+);base64,(.*)$/s);
  if (m) return { mime: m[1], data: m[2] };
  return { mime: fallbackMime, data: input };
}
