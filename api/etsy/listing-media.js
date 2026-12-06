// api/etsy/listing-media.js — push a Studio image or video onto an Etsy listing.
//
// POST /api/etsy/listing-media
// headers: X-Studio-Key, X-Etsy-Token
// body: { listingId, kind: 'image' | 'video', file: dataUrl, altText?, rank?, name? }
//
// Needs the listings_w OAuth scope. Etsy limits: 10 photos per listing,
// 1 video (5–15 s). Vercel caps the request at ~4.5 MB, so keep videos short.

import { cors, sendError, requireStudioKey, rateLimit, readJson, parseDataUrl } from '../_lib/http.js';
import { etsyFetch, etsyToken, getShopId } from '../_lib/etsy.js';

export default async function handler(req, res) {
  cors(res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return sendError(res, 405, 'Method not allowed');
  if (!requireStudioKey(req, res)) return;
  if (!rateLimit(req, res, { limit: 20 })) return;

  const token = etsyToken(req);
  if (!token) return sendError(res, 401, 'Connect your Etsy shop first.', { code: 'NO_ETSY_TOKEN' });

  let body;
  try { body = await readJson(req); } catch { return sendError(res, 400, 'Invalid JSON body'); }

  const listingId = String(body.listingId || '').replace(/\D/g, '');
  const kind = body.kind === 'video' ? 'video' : 'image';
  const file = parseDataUrl(body.file, kind === 'video' ? 'video/mp4' : 'image/jpeg');
  if (!listingId) return sendError(res, 400, 'Pick a listing.');
  if (!file) return sendError(res, 400, 'No file attached.');

  try {
    const shopId = await getShopId(token);
    const bytes = Buffer.from(file.data, 'base64');
    const ext = (file.mime.split('/')[1] || 'bin').replace('jpeg', 'jpg').split(';')[0];
    const form = new FormData();

    if (kind === 'image') {
      form.append('image', new Blob([bytes], { type: file.mime }), `studio-${Date.now()}.${ext}`);
      if (body.altText) form.append('alt_text', String(body.altText).slice(0, 500));
      if (body.rank) form.append('rank', String(Math.max(1, Math.min(10, Number(body.rank) || 1))));
    } else {
      form.append('video', new Blob([bytes], { type: file.mime }), `studio-${Date.now()}.${ext}`);
      form.append('name', String(body.name || `listing-video-${Date.now()}.${ext}`).slice(0, 100));
    }

    const path = `/shops/${shopId}/listings/${listingId}/${kind === 'video' ? 'videos' : 'images'}`;
    const result = await etsyFetch(path, token, { method: 'POST', body: form });
    return res.status(200).json({ ok: true, kind, result });
  } catch (err) {
    console.error('[etsy/listing-media]', err.message, err.etsy);
    return sendError(res, err.status || 500, err.message, err.status === 401 ? { code: 'ETSY_TOKEN_EXPIRED' } : {});
  }
}
