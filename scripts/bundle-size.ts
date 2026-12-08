/**
 * First-visit size of the landing page from dist/: index.html, the entry
 * script and every chunk and stylesheet it loads up front (modulepreload and
 * stylesheet links), raw and gzip level 9. Lazy chunks are not counted.
 *
 *   npm run build && npx tsx scripts/bundle-size.ts
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(import.meta.dirname, '..', 'dist');
const html = readFileSync(join(DIST, 'index.html'), 'utf8');
const BASE = '/ilepot/';

const assets = new Set<string>();
for (const m of html.matchAll(/<(?:script[^>]+src|link[^>]+href)="([^"]+)"/g)) {
  const tag = m[0];
  const url = m[1]!;
  const isCode = /<script/.test(tag) || /rel="(modulepreload|stylesheet)"/.test(tag);
  if (isCode && url.startsWith(BASE)) assets.add(url.slice(BASE.length));
}

let raw = 0;
let gz = 0;
const rows: string[] = [];
for (const a of [...assets].sort()) {
  const buf = readFileSync(join(DIST, a));
  const g = gzipSync(buf, { level: 9 }).length;
  raw += buf.length;
  gz += g;
  rows.push(`${a.padEnd(44)} ${(buf.length / 1000).toFixed(2).padStart(9)} kB  ${(g / 1000).toFixed(2).padStart(8)} kB gz`);
}
console.log(rows.join('\n'));
console.log(`JS + CSS loaded up front: ${(raw / 1000).toFixed(2)} kB raw, ${(gz / 1000).toFixed(2)} kB gzip (${assets.size} files)`);
const htmlGz = gzipSync(readFileSync(join(DIST, 'index.html')), { level: 9 }).length;
console.log(`index.html: ${(statSync(join(DIST, 'index.html')).size / 1000).toFixed(2)} kB raw, ${(htmlGz / 1000).toFixed(2)} kB gzip`);
