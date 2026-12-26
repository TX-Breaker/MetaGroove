#!/usr/bin/env node
// Zero-dependency static server for the manual harnesses: serves the repo root
// so harness pages can load the real src/ files over HTTP.
// Usage: node test/manual/serve.js [port]   (default 8765)

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const PORT = Number(process.argv[2]) || 8765;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    // ?mock=1 on an extension page runs it against ui-mock.js (the real
    // background behind a chrome.* mock), for browsers without init scripts.
    if (url.searchParams.has('mock') && file.endsWith('.html')) {
      data = Buffer.from(String(data).replace('<head>', '<head><script src="/test/manual/ui-mock.js"></script>'));
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, '127.0.0.1', () => process.stdout.write(`[serve] http://localhost:${PORT}/ -> ${ROOT}\n`));
