// scripts/dev-server.mjs — run the site + /api functions locally without the Vercel CLI.
//   npm run dev        (real APIs; needs env vars in your shell or a .env file)
//   npm run dev:mock   (free placeholder images, access key "dev")
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3000);

// Minimal .env loader
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };

function decorate(res) {
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res; };
  res.send = (b) => { res.end(b); return res; };
  return res;
}

http.createServer(async (req, res) => {
  decorate(res);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      const file = path.join(root, url.pathname.replace(/\/$/, '') + '.js');
      if (!file.startsWith(path.join(root, 'api')) || !fs.existsSync(file) || file.includes(`${path.sep}_lib${path.sep}`)) {
        return res.status(404).json({ error: 'Not found' });
      }
      if (req.method === 'POST' && (req.headers['content-type'] || '').includes('application/json')) {
        const chunks = []; for await (const c of req) chunks.push(c);
        const raw = Buffer.concat(chunks).toString('utf8');
        req.body = raw ? JSON.parse(raw) : {};
      }
      const mod = await import(pathToFileURL(file).href + `?t=${fs.statSync(file).mtimeMs}`);
      return await mod.default(req, res);
    }
    let p = url.pathname;
    if (p === '/studio' || p.startsWith('/studio/') && !path.extname(p)) p = '/studio.html';
    let file = path.join(root, p);
    if (!file.startsWith(root)) return res.status(403).send('no');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(500).json({ error: e.message });
  }
}).listen(PORT, () => console.log(`Etsy Manager running at http://localhost:${PORT}  (studio: /studio)${process.env.STUDIO_MOCK === '1' ? '  [MOCK MODE]' : ''}`));
