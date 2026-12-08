/**
 * Builds the favicon set and the Open Graph image into public/ from the
 * IléPot pot mark (the same paths as PotMark in src/components/Icons.tsx).
 *
 *   npx tsx scripts/build-icons.ts
 *
 * PNGs are rendered by a local headless Chrome (set CHROME to its path if it
 * is not found). favicon.ico packs 16, 32 and 48 px PNGs. The outputs are
 * committed, so the build and CI do not need Chrome.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..');
const PUBLIC = join(ROOT, 'public');
const BG = '#050505';
const FG = '#f5f5f5';

const CHROME =
  process.env.CHROME ??
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ].find((p) => existsSync(p));
if (!CHROME) throw new Error('No Chrome found. Set CHROME to a Chrome or Chromium binary.');

/**
 * The pot mark in a 28-unit box, shifted down 2.2 so the coin-to-bowl shape
 * sits in the optical centre. `w` is the stroke width: thicker for small sizes.
 */
function mark(color: string, w: number, base = true): string {
  return `<g transform="translate(0 ${base ? 1 : 2.2})" fill="none" stroke="${color}" stroke-width="${w}" stroke-linecap="round">
    <path d="M3.5 10.5h21"/>
    <path d="M6 10.5v2.2a8 8 0 0 0 16 0v-2.2"/>
    <circle cx="14" cy="5.2" r="${w > 2 ? 2.6 : 2.2}" fill="${color}" stroke="none"/>
    ${base ? `<path d="M10 23.5h8" opacity=".55"/>` : ''}
  </g>`;
}

/** Tab favicon: a tile that flips with the browser's colour scheme, readable at 16 px. */
const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28">
  <style>
    .tile { fill: ${BG}; } .ink { stroke: ${FG}; fill: ${FG}; }
    @media (prefers-color-scheme: dark) { .tile { fill: ${FG}; } .ink { stroke: ${BG}; fill: ${BG}; } }
  </style>
  <rect class="tile" width="28" height="28" rx="6.5"/>
  <g transform="translate(0 2.2)" fill="none" stroke-width="2.6" stroke-linecap="round">
    <path class="ink" fill="none" d="M3.8 10.5h20.4"/>
    <path class="ink" fill="none" d="M6.4 10.5v1.9a7.6 7.6 0 0 0 15.2 0v-1.9"/>
    <circle class="ink" cx="14" cy="4.9" r="2.6" stroke="none"/>
  </g>
</svg>
`;

/** App icon: full-bleed dark tile (platforms round the corners), mark at `scale` of the tile. */
function appIcon(px: number, scale: number, stroke: number): string {
  const s = (px * scale) / 28;
  const off = (px - 28 * s) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}">
  <rect width="${px}" height="${px}" fill="${BG}"/>
  <g transform="translate(${off} ${off}) scale(${s})">${mark(FG, stroke)}</g>
</svg>`;
}

/** Small ICO sizes: a rounded tile like the SVG favicon (light-scheme colours). */
function smallIcon(px: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 28 28">
  <rect width="28" height="28" rx="6.5" fill="${BG}"/>
  ${mark(FG, 2.6, false)}
</svg>`;
}

const font = (file: string) => pathToFileURL(join(ROOT, 'node_modules', file)).href;

/** 1200 x 630 Open Graph card: the wordmark, what the product does, and the hatched pot. */
const ogHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: 'Inter Tight'; font-weight: 500; src: url('${font('@fontsource/inter-tight/files/inter-tight-latin-500-normal.woff2')}'); }
@font-face { font-family: 'Inter Tight'; font-weight: 600; src: url('${font('@fontsource/inter-tight/files/inter-tight-latin-600-normal.woff2')}'); }
@font-face { font-family: 'Plex Mono'; src: url('${font('@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2')}'); }
html, body { margin: 0; width: 1200px; height: 630px; background: ${BG}; color: ${FG}; overflow: hidden; }
body { font-family: 'Inter Tight', sans-serif; position: relative;
  background-image: linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px);
  background-size: 48px 48px; }
.wrap { position: absolute; inset: 72px 80px; display: grid; grid-template-columns: 1fr 380px; gap: 56px; align-items: center; }
.brand { display: flex; align-items: center; gap: 18px; font-weight: 600; font-size: 44px; letter-spacing: -0.03em; }
h1 { margin: 44px 0 0; font-weight: 600; font-size: 68px; line-height: 1.02; letter-spacing: -0.045em; }
p { margin: 26px 0 0; font-weight: 500; font-size: 27px; line-height: 1.35; color: #b4b4b4; letter-spacing: -0.01em; max-width: 30ch; }
.url { position: absolute; left: 80px; bottom: 56px; font-family: 'Plex Mono', monospace; font-size: 20px; color: #8f8f8f; letter-spacing: .02em; }
.tag { position: absolute; right: 80px; bottom: 52px; font-family: 'Plex Mono', monospace; font-size: 17px; color: #b4b4b4;
  border: 1px solid rgba(255,255,255,.18); border-radius: 999px; padding: 7px 16px; text-transform: uppercase; letter-spacing: .08em; }
</style></head><body>
<div class="wrap">
  <div>
    <div class="brand"><svg width="60" height="60" viewBox="0 0 28 28">${mark(FG, 1.7)}</svg>IléPot</div>
    <h1>Plan a naira bill.<br>Test it on real history.</h1>
    <p>Cash, USDC, tokenized gold or SOL, backtested on CoinGecko NGN prices, then saved in a pot checked on Solana.</p>
  </div>
  <svg width="380" height="380" viewBox="0 0 28 28" aria-hidden="true">
    <defs>
      <pattern id="h" width="1.1" height="1.1" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width=".38" height="1.1" fill="rgba(245,245,245,.38)"/>
      </pattern>
      <clipPath id="bowl"><path d="M6 11.5v1.2a8 8 0 0 0 16 0v-1.2z"/></clipPath>
    </defs>
    <rect x="5" y="11.5" width="18" height="10" fill="url(#h)" clip-path="url(#bowl)"/>
    ${mark(FG, 0.55)}
  </svg>
</div>
<div class="url">ace-coderr.github.io/ilepot</div>
<div class="tag">Backtests, not forecasts</div>
</body></html>`;

const tmp = mkdtempSync(join(tmpdir(), 'ilepot-icons-'));

function render(html: string, w: number, h: number, out: string): Buffer {
  const page = join(tmp, `${w}x${h}-${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(page, html);
  const png = join(tmp, `${Math.random().toString(36).slice(2)}.png`);
  execFileSync(
    CHROME!,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--default-background-color=00000000',
      `--window-size=${w},${h}`,
      `--screenshot=${png}`,
      pathToFileURL(page).href,
    ],
    { stdio: 'ignore' },
  );
  const buf = readFileSync(png);
  const [pw, ph] = [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (pw !== w || ph !== h) throw new Error(`${out}: rendered ${pw}x${ph}, expected ${w}x${h}`);
  if (out) writeFileSync(join(PUBLIC, out), buf);
  return buf;
}

const svgPage = (svg: string) =>
  `<!doctype html><html><head><style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`;

/** An ICO file holding PNG images (supported by every current browser and by Windows). */
function ico(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const dir = Buffer.alloc(16 * images.length);
  let offset = 6 + dir.length;
  images.forEach(({ size, png }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...images.map((i) => i.png)]);
}

try {
  writeFileSync(join(PUBLIC, 'favicon.svg'), faviconSvg);
  const small = [16, 32, 48].map((size) => ({ size, png: render(svgPage(smallIcon(size)), size, size, '') }));
  writeFileSync(join(PUBLIC, 'favicon.ico'), ico(small));
  render(svgPage(appIcon(180, 0.62, 1.7)), 180, 180, 'apple-touch-icon.png');
  render(svgPage(appIcon(192, 0.62, 1.7)), 192, 192, 'icon-192.png');
  render(svgPage(appIcon(512, 0.62, 1.6)), 512, 512, 'icon-512.png');
  // Maskable: the mark inside the 80% safe zone.
  render(svgPage(appIcon(512, 0.5, 1.6)), 512, 512, 'icon-maskable-512.png');
  render(ogHtml, 1200, 630, 'og.png');
  console.log('icons written to public/');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
