// api/etsy/image.js — fetch an Etsy listing photo server-side so the Studio
// can use it as a reference image (browsers can't always read etsystatic
// images into a canvas because of CORS).
//
// GET /api/etsy/image?url=https://i.etsystatic.com/...
// headers: X-Studio-Key

import { cors, sendError, requireStudioKey, rateLimit } from '../_lib/http.js';

export default async function handler(req, res) {
  cors(res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return sendError(res, 405, 'Method not allowed');
  if (!requireStudioKey(req, res)) return;
  if (!rateLimit(req, res, { limit: 120 })) return;

  let target;
  try { target = new URL(new URL(req.url, 'http://x').searchParams.get('url') || ''); } catch { return sendError(res, 400, 'Bad url'); }
  // Only Etsy's image CDN — this must never become an open proxy.
  if (target.protocol !== 'https:' || !/(^|\.)etsystatic\.com$/.test(target.hostname)) {
    return sendError(res, 400, 'Only i.etsystatic.com images are allowed');
  }

  try {
    const r = await fetch(target.toString());
    if (!r.ok) return sendError(res, 502, `Etsy image HTTP ${r.status}`);
    const type = r.headers.get('content-type') || 'image/jpeg';
    if (!type.startsWith('image/')) return sendError(res, 502, 'Not an image');
    const buf = Buffer.from(await r.arrayBuffer());
    res.setHeader('Content-Type', type);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    return res.status(200).send(buf);
  } catch (err) {
    return sendError(res, 502, err.message);
  }
}
