import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4173);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.csv': 'text/csv; charset=utf-8',
};

async function handleApiProxy(req, res, url) {
  const upstreamPath = url.pathname.replace(/^\/api\/intervals/, '/api/v1') + url.search;
  const upstreamUrl = `https://intervals.icu${upstreamPath}`;

  try {
    const headers = {
      Accept: 'application/json',
    };
    if (req.headers.authorization) {
      headers.Authorization = req.headers.authorization;
    }

    const upstreamRes = await fetch(upstreamUrl, {
      method: req.method || 'GET',
      headers,
    });

    const body = await upstreamRes.text();
    res.writeHead(upstreamRes.status, {
      'Content-Type': upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch (err) {
    res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: 'Nepodařilo se spojit se serverem Intervals.icu.',
        detail: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

async function handleStatic(req, res, url) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  const resolved = path.resolve(__dirname, `.${cleanPath}`);

  if (resolved !== __dirname && !resolved.startsWith(__dirname + path.sep)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  try {
    const stat = await fs.stat(resolved);
    const filePath = stat.isDirectory() ? path.join(resolved, 'index.html') : resolved;
    const ext = path.extname(filePath).toLowerCase();
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 Not Found');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/intervals/')) {
    await handleApiProxy(req, res, url);
    return;
  }
  await handleStatic(req, res, url);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Intervals Wrapped running at http://localhost:${PORT}`);
});
