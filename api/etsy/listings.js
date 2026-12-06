// api/etsy/listings.js — list the connected shop's listings with their photos.
//
// GET /api/etsy/listings?state=active&q=mug
// headers: X-Studio-Key, X-Etsy-Token: <oauth access token>
// → { shop_id, listings: [{ listing_id, title, url, state, images: [{ id, url_570, url_full }] }] }

import { cors, sendError, requireStudioKey, rateLimit } from '../_lib/http.js';
import { etsyFetch, etsyToken, getShopId } from '../_lib/etsy.js';

const STATES = new Set(['active', 'inactive', 'draft', 'expired', 'sold_out']);

export default async function handler(req, res) {
  cors(res, 'GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'GET') return sendError(res, 405, 'Method not allowed');
  if (!requireStudioKey(req, res)) return;
  if (!rateLimit(req, res, { limit: 60 })) return;

  const token = etsyToken(req);
  if (!token) return sendError(res, 401, 'Connect your Etsy shop first.', { code: 'NO_ETSY_TOKEN' });

  const url = new URL(req.url, 'http://x');
  const state = STATES.has(url.searchParams.get('state')) ? url.searchParams.get('state') : 'active';
  const q = (url.searchParams.get('q') || '').toLowerCase().trim();

  try {
    const shopId = await getShopId(token);
    const listings = [];
    // Pull up to 300 listings (3 pages). Plenty for a search box.
    for (let offset = 0; offset < 300; offset += 100) {
      const page = await etsyFetch(
        `/shops/${shopId}/listings?state=${state}&limit=100&offset=${offset}&includes=Images`,
        token
      );
      for (const l of page.results || []) {
        listings.push({
          listing_id: l.listing_id,
          title: l.title,
          url: l.url,
          state: l.state,
          images: (l.images || []).map((im) => ({
            id: im.listing_image_id,
            rank: im.rank,
            url_570: im.url_570xN,
            url_full: im.url_fullxfull,
          })),
        });
      }
      if (!page.results || page.results.length < 100) break;
    }
    const filtered = q ? listings.filter((l) => l.title.toLowerCase().includes(q)) : listings;
    return res.status(200).json({ shop_id: shopId, listings: filtered });
  } catch (err) {
    console.error('[etsy/listings]', err.message);
    return sendError(res, err.status === 401 ? 401 : (err.status || 500), err.message, err.status === 401 ? { code: 'ETSY_TOKEN_EXPIRED' } : {});
  }
}
