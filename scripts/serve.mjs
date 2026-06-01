// Zero-dependency static file server for the cloth app (public/). No build
// step -- ships as plain JS. Binds 127.0.0.1 (a secure context for WebGPU);
// `make serve` layers a cloudflared tunnel on top for public access.
import { createServer } from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = process.env.SERVE_ROOT
  ? resolve(process.env.SERVE_ROOT)
  : resolve(fileURLToPath(new URL('../public/', import.meta.url)));
const ROOT_REAL = await realpath(ROOT);
const HOST = process.env.HOST || '127.0.0.1';
const PORT = process.env.PORT !== undefined
  ? Number(process.env.PORT)
  : 8000;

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

const server = createServer(async (req, res) => {
  const head = (code, type, length) => res.writeHead(code, {
    'Content-Type': type,
    'Content-Length': length,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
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
  const decoded = safeDecode(urlPath);
  if (decoded === null || decoded.includes('\0')) {
    fail(400, 'Bad Request');
    return;
  }
  // Lexical containment first (cheap reject of ../, encoded escapes).
  const lexical = resolve(ROOT, decoded.replace(/^\/+/, ''));
  if (lexical !== ROOT && !lexical.startsWith(ROOT + sep)) {
    fail(403, 'Forbidden');
    return;
  }

  try {
    // Resolve symlinks up front, then stat/read ONLY the canonical path so
    // the containment check and the read observe the same object (a symlink
    // swapped after the check cannot be followed -- no TOCTOU).
    let real = await realpath(lexical);
    if (real !== ROOT_REAL && !real.startsWith(ROOT_REAL + sep)) {
      fail(403, 'Forbidden');
      return;
    }
    if ((await stat(real)).isDirectory()) {
      real = await realpath(join(real, 'index.html'));
      if (real !== ROOT_REAL && !real.startsWith(ROOT_REAL + sep)) {
        fail(403, 'Forbidden');
        return;
      }
    }
    const body = await readFile(real);
    const type = MIME[extname(real).toLowerCase()] ||
      'application/octet-stream';
    head(200, type, body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
    log(req, 200);
  } catch {
    fail(404, 'Not Found');
  }
});

function log(req, code) {
  console.log(`${new Date().toISOString()} ${req.method} ${req.url} ${code}`);
}

// Bound resource use for the publicly-tunnelable server.
server.maxConnections = 256;
server.requestTimeout = 15000;
server.headersTimeout = 10000;
// Above cloudflared's ~90s upstream keep-alive so the origin never closes a
// socket the tunnel still deems usable (avoids intermittent 502 races).
server.keepAliveTimeout = 100000;
server.maxRequestsPerSocket = 100;
// headersTimeout/requestTimeout are only enforced on this sweep, so keep it
// short enough that slow-header sockets are actually cut near their nominal.
server.connectionsCheckingInterval = 2000;

server.listen(PORT, HOST, () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : PORT;
  console.log(`serving ${ROOT}`);
  console.log(`serving at http://${HOST}:${port}/`);
});
