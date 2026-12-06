// api/etsy/config.js — public OAuth settings for the browser.
// The keystring (client_id) is public by design: it appears in Etsy's OAuth URL.
// The shared secret never leaves the server.
export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    clientId: process.env.ETSY_API_KEYSTRING || null,
    scopes: 'listings_r listings_w shops_r transactions_r',
  });
}
