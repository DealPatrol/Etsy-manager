// api/_lib/etsy.js — tiny Etsy Open API v3 client.
// Etsy requires the x-api-key header to be "keystring:shared_secret".
// https://developer.etsy.com/documentation/essentials/requests

const BASE = 'https://openapi.etsy.com/v3/application';

export function etsyApiKey() {
  const ks = process.env.ETSY_API_KEYSTRING;
  const secret = process.env.ETSY_SHARED_SECRET;
  if (!ks || !secret) throw Object.assign(new Error('ETSY_API_KEYSTRING / ETSY_SHARED_SECRET not set on the server'), { status: 503 });
  return `${ks}:${secret}`;
}

/** Pull the user's OAuth access token from the request headers. */
export function etsyToken(req) {
  const h = String(req.headers['x-etsy-token'] || '');
  if (h) return h;
  const auth = String(req.headers.authorization || '');
  return auth.toLowerCase().startsWith('bearer ') ? auth.slice(7) : '';
}

/** Etsy access tokens are prefixed with the numeric user id: "12345678.abcdef..." */
export function userIdFromToken(token) {
  const id = String(token).split('.')[0];
  return /^\d+$/.test(id) ? id : null;
}

export async function etsyFetch(path, token, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'x-api-key': etsyApiKey(),
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  const text = await res.text();
  let data;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  if (!res.ok) {
    const msg = data.error_description || data.error || `Etsy HTTP ${res.status}`;
    throw Object.assign(new Error(msg), { status: res.status, etsy: data });
  }
  return data;
}

export async function getShopId(token) {
  const me = await etsyFetch('/users/me', token);
  if (!me.shop_id) throw Object.assign(new Error('This Etsy account has no shop.'), { status: 404 });
  return me.shop_id;
}
