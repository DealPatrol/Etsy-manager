// api/sitemap.js — serves /sitemap.xml (rewrite in vercel.json).
// Built per request so it points at whichever domain serves the app.

const PAGES = [
  { path: '/', priority: '1.0' },
  { path: '/studio', priority: '0.8' },
];

export default function handler(req, res) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const origin = `https://${host}`;
  const urls = PAGES.map(
    (p) => `  <url><loc>${origin}${p.path}</loc><changefreq>weekly</changefreq><priority>${p.priority}</priority></url>`
  ).join('\n');
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.status(200).send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  );
}
