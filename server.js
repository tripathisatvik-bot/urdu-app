// Run on your own computer:  node server.js   then open http://localhost:3000
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import feed from './api/feed.js';
import tts from './api/tts.js';
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
const files = ['index.html', 'styles.css', 'app.js', 'sw.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png'];
http.createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname.slice(1) || 'index.html';
  if (path === 'api/feed') return feed(req, res);
  if (path === 'api/tts') return tts(req, res);
  if (!files.includes(path)) { res.statusCode = 404; return res.end('not found'); }
  res.setHeader('content-type', types[path.split('.').pop()]);
  res.end(await readFile(new URL(path, import.meta.url)));
}).listen(process.env.PORT || 3000, () => console.log('Open http://localhost:' + (process.env.PORT || 3000)));
