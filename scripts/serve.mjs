// Zero-dependency static file server for the cloth app (public/). No build
// step -- ships as plain JS. Binds 127.0.0.1 (a secure context for WebGPU);
// `make serve` layers a cloudflared tunnel on top for public access.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../public/', import.meta.url)));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 8000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.wgsl': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Fully percent-decode (defeats double/triple encoding) with a bounded loop;
// return null on malformed escapes or suspiciously deep nesting.
function safeDecode(s) {
  let prev = s;
  for (let i = 0; i < 8; i++) {
    let next;
    try {
      next = decodeURIComponent(prev);
    } catch {
      return null;
    }
    if (next === prev) return next;
    prev = next;
  }
  return null;
}

// Map a request path to an absolute path proven to stay within ROOT.
function resolveWithinRoot(urlPath) {
  const decoded = safeDecode(urlPath);
  if (decoded === null || decoded.includes('\0')) return null;
  const rel = decoded.replace(/^\/+/, '');
  const full = resolve(ROOT, rel);
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null;
  return full;
}

const server = createServer(async (req, res) => {
  const head = (code, type, length) => res.writeHead(code, {
    'Content-Type': type,
    'Content-Length': length,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  const fail = (code, msg) => {
    const body = msg + '\n';
    head(code, 'text/plain; charset=utf-8', Buffer.byteLength(body));
    res.end(req.method === 'HEAD' ? undefined : body);
    log(req, code);
  };

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    fail(405, 'Method Not Allowed');
    return;
  }

  const urlPath = (req.url || '/').split(/[?#]/)[0];
  const full = resolveWithinRoot(urlPath);
  if (full === null) {
    fail(400, 'Bad Request');
    return;
  }

  try {
    let target = full;
    let info = await stat(target);
    if (info.isDirectory()) {
      target = join(target, 'index.html');
      info = await stat(target);
    }
    const body = await readFile(target);
    const type = MIME[extname(target).toLowerCase()] ||
      'application/octet-stream';
    head(200, type, info.size);
    res.end(req.method === 'HEAD' ? undefined : body);
    log(req, 200);
  } catch {
    fail(404, 'Not Found');
  }
});

function log(req, code) {
  console.log(`${new Date().toISOString()} ${req.method} ${req.url} ${code}`);
}

server.listen(PORT, HOST, () => {
  console.log(`serving ${ROOT}`);
  console.log(`serving at http://${HOST}:${PORT}/`);
});
