// ADDRESS-CHECK rehearsal, on a builder's machine only: serves a build (the one going out with the main address) over HTTPS on
// 127.0.0.1, as Cloudflare Pages would (its _redirects, then index.html for every other address), so address-check.mjs can run
// its `after` list against it before the morning:
//   node scripts/go-live/address-check-local.mjs dist 8443 &
//   ADDRESS_CHECK_LOCAL=127.0.0.1:8443 node scripts/go-live/address-check.mjs after
// The certificate is made for the run and thrown away; it's never trusted outside that browser.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';

const [dir = 'dist', port = '8443'] = process.argv.slice(2);
const keys = mkdtempSync(join(tmpdir(), 'address-check-'));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=wemovetomorrow.com',
  '-keyout', join(keys, 'key.pem'), '-out', join(keys, 'cert.pem')], { stdio: 'ignore' });
const rules = (existsSync(join(dir, '_redirects')) ? readFileSync(join(dir, '_redirects'), 'utf8') : '').split('\n')
  .map((line) => line.trim()).filter((line) => line && !line.startsWith('#')).map((line) => line.split(/\s+/));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml', '.txt': 'text/plain', '.woff2': 'font/woff2' };
const send = (res, file) => { res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file)); };

createServer({ key: readFileSync(join(keys, 'key.pem')), cert: readFileSync(join(keys, 'cert.pem')) }, (req, res) => {
  const url = new URL(req.url ?? '/', `https://${req.headers.host}`);
  for (const [from, to, status = '301'] of rules) {
    if (from === url.pathname && status !== '200') { res.writeHead(Number(status), { location: to }); return res.end(); }
  }
  const file = normalize(join(dir, decodeURIComponent(url.pathname)));
  if (file.startsWith(normalize(dir)) && existsSync(file) && statSync(file).isFile()) return send(res, file);
  return send(res, join(dir, 'index.html'));
}).listen(Number(port), '127.0.0.1', () => console.log(`serving ${dir} on https://127.0.0.1:${port}`));
