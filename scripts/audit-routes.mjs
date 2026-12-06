// Shared route manifest for the accessibility and performance audits, plus the
// local static preview server the audits run against.
//
// Thresholds (documented here so both audits read one source):
//  - a11y: zero serious or critical axe-core violations on every route.
//  - perf: Lighthouse performance score >= 90 on every route (mobile preset).
//
// Routes (5): default-locale home, non-default-locale home, download page,
// architecture wiki guide in the default locale, and the same guide localized.
export const ROUTES = [
  '/en/',
  '/pt-BR/',
  '/en/download/',
  '/en/docs/architecture/',
  '/pt-BR/docs/architecture/',
];
export const A11Y_SEVERITY = ['serious', 'critical'];
export const PERF_MIN_SCORE = 90;

import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';

const TYPES = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
  '.mjs': 'application/javascript', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
};

// Serve `dist` (or a fixture directory) on a free localhost port. The audits stop
// the server in a finally block; nothing else is left running.
export function serve(dist) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
      if (p.includes('..')) { res.writeHead(400); res.end('bad'); return; }
      let file = join(dist, p);
      if (p.endsWith('/') || (existsSync(file) && statSync(file).isDirectory())) file = join(file, 'index.html');
      if (!existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(readFileSync(file));
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// Resolve the built site directory; audits require a fresh `astro build` first.
export function requireDist(dist = new URL('../dist', import.meta.url).pathname) {
  if (!existsSync(join(dist, 'en', 'index.html'))) {
    console.error(`FAIL: ${join(dist, 'en', 'index.html')} missing: run astro build first`);
    return null;
  }
  return dist;
}

export function routesPresent(dist, routes = ROUTES) {
  return routes.filter((r) => !existsSync(join(dist, r, 'index.html')));
}
