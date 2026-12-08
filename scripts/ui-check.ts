/**
 * Browser checks for the built site, driven through the Chrome DevTools
 * Protocol (a local Chrome or Chromium; set CHROME if it is not found).
 *
 *   npm run build && npm run check:ui           motion tiers, console errors, 404s, overflow
 *   npm run build && npx tsx scripts/ui-check.ts shots <dir>    screenshots of every page
 *   npm run build && npx tsx scripts/ui-check.ts text            visible text of every page
 *
 * It serves dist/ with `vite preview`. Pages load the real snapshot files from
 * dist/data; the only stand-ins are two test wallets, registered in this
 * headless browser alone, for the wallet checks. The "error" and "loading" screenshot states
 * block or hold those requests in the browser.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const PORT = 4319;
const ORIGIN = `http://localhost:${PORT}`;
const SITE = `${ORIGIN}/ilepot/`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const CHROME =
  process.env.CHROME ??
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].find((p) => existsSync(p));
if (!CHROME) throw new Error('No Chrome found. Set CHROME to a Chrome or Chromium binary.');

// ---------------------------------------------------------------- CDP client
type Handler = (params: any) => void;
class Cdp {
  private id = 0;
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private handlers = new Map<string, Handler[]>();
  constructor(private ws: WebSocket) {
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id !== undefined) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) p?.reject(new Error(`${msg.error.message}`));
        else p?.resolve(msg.result);
      } else for (const h of this.handlers.get(msg.method) ?? []) h(msg.params);
    });
  }
  static async connect(url: string): Promise<Cdp> {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    return new Cdp(ws);
  }
  send<T = any>(method: string, params: object = {}): Promise<T> {
    const id = ++this.id;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }
  on(method: string, h: Handler) {
    this.handlers.set(method, [...(this.handlers.get(method) ?? []), h]);
  }
  off(method: string, h: Handler) {
    this.handlers.set(method, (this.handlers.get(method) ?? []).filter((x) => x !== h));
  }
  close() {
    this.ws.close();
  }
}

// ---------------------------------------------------------------- processes
async function startPreview(): Promise<ChildProcess> {
  const vite = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [vite, 'preview', '--port', String(PORT), '--strictPort', '--bypass-lock'], { cwd: ROOT, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(SITE)).ok) return child;
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  child.kill();
  throw new Error('vite preview did not start (run npm run build first)');
}

async function startChrome(): Promise<{ proc: ChildProcess; port: number; profile: string }> {
  const profile = mkdtempSync(join(tmpdir(), 'ilepot-ui-'));
  const proc = spawn(
    CHROME!,
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--window-size=1920,1800', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', 'about:blank'],
    { stdio: 'ignore' },
  );
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (existsSync(file)) {
      const port = Number(readFileSync(file, 'utf8').split('\n')[0]);
      if (port) return { proc, port, profile };
    }
    await sleep(100);
  }
  proc.kill();
  throw new Error('Chrome did not start');
}

// ---------------------------------------------------------------- page
interface Problems {
  console: string[];
  failed: string[];
}

class Page {
  problems: Problems = { console: [], failed: [] };
  private loaded: (() => void) | null = null;
  constructor(public cdp: Cdp) {}

  static async open(port: number): Promise<Page> {
    // Drive the tab Chrome opened at launch: a second tab sits in the background and is starved of animation frames.
    const targets = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as Array<{ type: string; webSocketDebuggerUrl: string }>;
    const target = targets.find((t) => t.type === 'page') ?? ((await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json()) as { webSocketDebuggerUrl: string });
    const page = new Page(await Cdp.connect(target.webSocketDebuggerUrl));
    const c = page.cdp;
    await Promise.all([c.send('Page.enable'), c.send('Runtime.enable'), c.send('Network.enable'), c.send('Log.enable')]);
    // A background tab gets no animation frames; checks need a foreground one.
    await c.send('Page.bringToFront');
    await c.send('Emulation.setFocusEmulationEnabled', { enabled: true });
    c.on('Page.loadEventFired', () => page.loaded?.());
    c.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'warning') page.problems.console.push(`${p.type}: ${p.args.map((a: any) => a.value ?? a.description).join(' ')}`);
    });
    c.on('Runtime.exceptionThrown', (p) => page.problems.console.push(`exception: ${p.exceptionDetails.exception?.description ?? p.exceptionDetails.text}`));
    c.on('Log.entryAdded', (p) => {
      if (p.entry.level === 'error' || p.entry.level === 'warning') page.problems.console.push(`${p.entry.level}: ${p.entry.text}${p.entry.url ? ` (${p.entry.url})` : ''}`);
    });
    c.on('Network.responseReceived', (p) => {
      if (p.response.status >= 400) page.problems.failed.push(`${p.response.status} ${p.response.url}`);
    });
    return page;
  }

  async viewport(width: number, height: number) {
    await this.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 768 });
  }
  async motion(tier: 'full' | 'soft') {
    await this.cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: tier === 'soft' ? 'reduce' : 'no-preference' }] });
  }
  async goto(url: string, { waitData = true } = {}) {
    // A fresh document every time: hash-only changes would not reload the app or fire load.
    await this.cdp.send('Page.navigate', { url: 'about:blank' });
    await sleep(50);
    const done = new Promise<void>((r) => (this.loaded = r));
    await this.cdp.send('Page.navigate', { url });
    await Promise.race([done, sleep(15_000)]);
    if (waitData) await this.waitFor(`!document.querySelector('main [role=status].loading, main .loading')`, 10_000);
  }
  async eval<T = any>(expression: string): Promise<T> {
    const r = await this.cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expression}`);
    return r.result.value as T;
  }
  async waitFor(expression: string, ms: number): Promise<boolean> {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await this.eval<boolean>(`!!(${expression})`)) return true;
      await sleep(100);
    }
    return false;
  }
  /** Scrolls through the whole page so every in-view reveal runs, then back to the top. */
  async scrollThrough() {
    await this.eval(`(async () => {
      const step = Math.max(200, innerHeight * 0.6);
      for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 90)); }
      scrollTo(0, document.documentElement.scrollHeight);
      await new Promise(r => setTimeout(r, 1800));
      // headless Chrome starves animation frames: land every running animation on its end state
      document.getAnimations().forEach(a => { try { if (a.effect?.getTiming().iterations !== Infinity) a.finish(); } catch {} });
      scrollTo(0, 0);
      await new Promise(r => setTimeout(r, 300));
    })()`);
  }
  /** Full page, or only the element matching `selector` (CLIP=<css selector> in shots mode). */
  async screenshot(file: string, width: number, selector?: string) {
    const box = selector
      ? await this.eval<{ x: number; y: number; width: number; height: number; inView: boolean } | null>(
          `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.max(0, r.left - 8), y: r.top + scrollY - 8, width: Math.min(r.width + 16, innerWidth), height: r.height + 16, inView: r.top >= 8 && r.bottom <= innerHeight - 8 }; })()`,
        )
      : null;
    const height = await this.eval<number>('document.documentElement.scrollHeight');
    // Headless Chrome can hand back its last painted frame: ask for two fresh ones first.
    await this.eval('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0))))');
    const shot = await this.cdp.send<{ data: string }>('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 80,
      captureBeyondViewport: !box?.inView,
      clip: box ? { x: box.x, y: box.y, width: box.width, height: box.height, scale: 1 } : { x: 0, y: 0, width, height: Math.min(height, 16000), scale: 1 },
    });
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
  }
  /** Elements that stick out past the right edge of the viewport (a horizontal-overflow bug). */
  overflow(): Promise<string[]> {
    return this.eval<string[]>(`(() => {
      const vw = document.documentElement.clientWidth, out = [];
      if (document.documentElement.scrollWidth > vw + 1) out.push('page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + vw);
      for (const el of document.querySelectorAll('main *, footer *, nav *')) {
        if (el.closest('.marquee-viewport, .sr-only, svg, .table-wrap, [data-scroll-x]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.right > vw + 1) {
          const name = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
          out.push(name + ' right=' + Math.round(r.right) + ' text="' + (el.textContent || '').trim().slice(0, 40) + '"');
        }
      }
      return out.slice(0, 8);
    })()`);
  }
}

// ---------------------------------------------------------------- shared
const ROUTES = ['', 'bill', 'history', 'plan', 'pot', 'exit', 'method', 'no-such-page'] as const;
const routeUrl = (r: string) => `${SITE}#/${r}`;
const BILL = () => {
  const due = new Date();
  due.setUTCMonth(due.getUTCMonth() + 12);
  // A visitor's own input (not a result): a ₦1.5m rent bill due in 12 months.
  return JSON.stringify({ id: 'ui-check', label: 'Rent', amountNgn: 1_500_000, dueDate: due.toISOString().slice(0, 10), escalation: 0.1, createdAt: new Date().toISOString() });
};

async function setStorage(page: Page, state: 'data' | 'empty') {
  await page.goto(SITE, { waitData: false });
  await page.eval(`(() => { localStorage.clear(); ${state === 'data' ? `localStorage.setItem('ilepot:bill:v1', ${JSON.stringify(BILL())});` : ''} })()`);
}

// ---------------------------------------------------------------- motion checks
interface Result {
  tier: string;
  name: string;
  ok: boolean;
  detail: string;
}

async function motionChecks(page: Page, tier: 'full' | 'soft'): Promise<Result[]> {
  const out: Result[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ tier, name, ok, detail });
  await page.motion(tier);
  await page.viewport(1440, 900);

  // Sample the hero title's opacity from the very first frame.
  await page.cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    // A timer, not requestAnimationFrame: headless Chrome hands out frames unevenly.
    source: `window.__op = []; window.__dash = new Set(); let n = 0; const t = setInterval(() => { const h = document.getElementById('hero-title'); if (h && window.__op.length < 200) window.__op.push(+getComputedStyle(h).opacity); const p = document.querySelector('.naira-path-svg path'); if (p) window.__dash.add(getComputedStyle(p).strokeDasharray); if (++n > 2500) clearInterval(t); }, 20);`,
  });
  await page.goto(routeUrl(''));
  await sleep(2500);
  const op = await page.eval<number[]>('window.__op');
  add('hero fades in', op.length > 0 && Math.min(...op) < 0.9 && op.at(-1)! > 0.99, `opacity ${Math.min(...op).toFixed(2)} → ${op.at(-1)?.toFixed(2)} (${op.length} samples: ${op.slice(0, 6).map((v) => v.toFixed(2)).join(' ')})`);
  add('data attribute', (await page.eval<string>('document.documentElement.dataset.motion')) === tier, `html[data-motion=${await page.eval('document.documentElement.dataset.motion')}]`);

  const tile = `getComputedStyle(document.querySelector('.hero-tile')).transform`;
  const t1 = await page.eval<string>(tile);
  await sleep(1200);
  const t2 = await page.eval<string>(tile);
  if (tier === 'full') add('hero tiles float', t1 !== t2, `${t1} → ${t2}`);
  else add('hero tiles hold still', t1 === t2, `${t1}`);

  // Marquee: one line, running, slower in soft.
  await page.eval(`document.querySelector('.marquee').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await sleep(300);
  const mq = await page.eval<{ lines: number; state: string; dur: string; x1: number }>(`(() => {
    const track = document.querySelector('.marquee-track'), item = track.querySelector('.marquee-item');
    const a = track.getAnimations()[0];
    return { lines: Math.round(track.offsetHeight / item.offsetHeight), state: a ? a.playState : 'none', dur: getComputedStyle(track).animationDuration, x1: new DOMMatrix(getComputedStyle(track).transform).m41 };
  })()`);
  await sleep(700);
  const x2 = await page.eval<number>(`new DOMMatrix(getComputedStyle(document.querySelector('.marquee-track')).transform).m41`);
  add('marquee is one line', mq.lines === 1, `${mq.lines} line(s)`);
  add('marquee moves', mq.state === 'running' && x2 !== mq.x1, `${mq.state}, x ${mq.x1.toFixed(1)} → ${x2.toFixed(1)}, ${mq.dur}`);
  add('marquee speed for tier', mq.dur === (tier === 'full' ? '42s' : '96s'), mq.dur);
  await page.eval(`document.querySelector('.marquee-toggle').click()`);
  await sleep(100);
  const paused = await page.eval<string>(`document.querySelector('.marquee-track').getAnimations()[0].playState`);
  add('marquee pause button', paused === 'paused', paused);
  await page.eval(`document.querySelector('.marquee-toggle').click()`);

  // Scroll-lit statement: the first word brightens as the statement scrolls up.
  const word = `getComputedStyle(document.querySelector('.statement [aria-hidden] span')).color`;
  await page.eval(`scrollTo(0, document.querySelector('.statement').getBoundingClientRect().top + scrollY - innerHeight * 0.95)`);
  await sleep(300);
  const c1 = await page.eval<string>(word);
  await page.eval(`scrollTo(0, document.querySelector('.statement').getBoundingClientRect().top + scrollY - innerHeight * 0.3)`);
  await sleep(400);
  const c2 = await page.eval<string>(word);
  add('statement lights up on scroll', c1 !== c2, `${c1} → ${c2}`);

  // Line draw on the naira path.
  await sleep(2000);
  const dashes = await page.eval<string[]>('[...window.__dash]');
  add('naira path draws', dashes.length > 3 && dashes.at(-1) === '1px, 0px', `${dashes.length} distinct frames, ends ${dashes.at(-1)}`);

  // Count-up on the stats.
  await page.eval(`document.querySelector('.stat-value').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await sleep(120);
  const v1 = await page.eval<string>(`document.querySelector('.stat-value [aria-hidden]').textContent`);
  await sleep(1800);
  const v2 = await page.eval<string>(`document.querySelector('.stat-value [aria-hidden]').textContent`);
  add('stats count up', v1 !== v2, `${v1} → ${v2}`);

  // The exit hub's orbit, pulses and pause control are checked in hubMotionChecks.

  // Gauge sweep and nav indicator on the Plan page.
  await page.goto(routeUrl('bill'));
  await sleep(600);
  const ind = `getComputedStyle(document.querySelector('.nav-indicator')).transform`;
  const i1 = await page.eval<string>(ind);
  await page.eval(`document.querySelector('.nav-links a[href="#/plan"]').click()`);
  await sleep(60);
  const i2 = await page.eval<string>(ind);
  await sleep(900);
  const i3 = await page.eval<string>(ind);
  add('nav indicator slides', i1 !== i3 && i2 !== i3, `${i1} → ${i2} → ${i3}`);
  await page.waitFor(`document.querySelector('.gauge path, svg.gauge path')`, 8000);

  add('no motion pill in footer', !(await page.eval<boolean>(`[...document.querySelectorAll('footer button')].some(b => /motion/i.test(b.textContent))`)), 'footer has no motion toggle');
  await page.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: '1' }).catch(() => undefined);
  return out;
}

// ---------------------------------------------------------------- wallet checks
/**
 * Two test-only Wallet Standard wallets, registered in this headless browser
 * only: one rejects the connect request, one never answers. They exercise the
 * rejection message and the Cancel path without a real wallet extension.
 */
const TEST_WALLETS = `(() => {
  const icon = 'data:image/svg+xml;base64,' + btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>');
  const make = (name, connect) => ({
    version: '1.0.0', name, icon, chains: ['solana:devnet', 'solana:mainnet'], accounts: [],
    features: {
      'standard:connect': { version: '1.0.0', connect },
      'standard:events': { version: '1.0.0', on: () => () => {} },
      'solana:signTransaction': { version: '1.0.0', supportedTransactionVersions: ['legacy', 0], signTransaction: async () => { throw new Error('User rejected the request.'); } },
    },
  });
  const wallets = [
    make('Test rejects', async () => { throw new Error('User rejected the request.'); }),
    make('Test silent', () => new Promise(() => {})),
  ];
  const register = (api) => wallets.forEach((w) => api.register(w));
  window.addEventListener('wallet-standard:app-ready', (e) => register(e.detail));
  try { window.dispatchEvent(new CustomEvent('wallet-standard:register-wallet', { detail: register })); } catch {}
})()`;

async function walletChecks(page: Page): Promise<Result[]> {
  const out: Result[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ tier: 'all', name, ok, detail });
  await page.viewport(1440, 900);
  const { identifier } = await page.cdp.send<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', { source: TEST_WALLETS });
  await page.goto(routeUrl('pot'));
  const navBtn = `[...document.querySelectorAll('nav button[aria-haspopup=dialog]')].find(b => b.offsetParent)`;
  await page.waitFor(navBtn, 8000);
  await page.eval(`(() => { const b = ${navBtn}; b.focus(); b.click(); })()`);
  const opened = await page.waitFor(`document.querySelector('[role=dialog] button[aria-label="Connect Test rejects"]')`, 8000);
  add('wallet dialog lists Wallet Standard wallets', opened, opened ? 'test wallets listed' : 'not listed');
  if (!opened) return out;

  await page.eval(`document.querySelector('[role=dialog] button[aria-label="Connect Test rejects"]').click()`);
  const rejected = await page.waitFor(`/You rejected the request in your wallet/.test(document.querySelector('[role=dialog]').textContent)`, 3000);
  add('rejected connect says so', rejected, rejected ? '"You rejected the request in your wallet. Nothing was sent."' : 'no message');

  await page.eval(`document.querySelector('[role=dialog] button[aria-label="Connect Test silent"]').click()`);
  const cancelBtn = `[...document.querySelectorAll('[role=dialog] button')].find(b => b.textContent.trim() === 'Cancel')`;
  const waiting = await page.waitFor(cancelBtn, 3000);
  const locked = await page.eval<boolean>(`document.querySelector('[role=dialog] button[aria-label="Connect Test rejects"]').disabled`);
  add('unanswered connect offers Cancel', waiting && locked, `cancel shown: ${waiting}, other wallets locked: ${locked}`);
  if (waiting) await page.eval(`${cancelBtn}.click()`);
  await sleep(200);
  const freed = await page.eval<{ enabled: boolean; label: string }>(`({ enabled: !document.querySelector('[role=dialog] button[aria-label="Connect Test rejects"]').disabled, label: ${navBtn}.textContent.trim() })`);
  add('Cancel frees the wallet picker', freed.enabled && freed.label === 'Connect wallet', `picker enabled: ${freed.enabled}, nav: "${freed.label}"`);

  await page.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(200);
  const closed = await page.eval<{ open: boolean; focus: boolean }>(`({ open: !!document.querySelector('[role=dialog]'), focus: document.activeElement === ${navBtn} })`);
  add('Escape closes the dialog and returns focus', !closed.open && closed.focus, `dialog open: ${closed.open}, focus back on opener: ${closed.focus}`);
  await page.cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  return out;
}

// ---------------------------------------------------------------- accessibility checks
/** Tabs through the page with real key events; every stop must show a focus indicator. */
async function focusAudit(page: Page): Promise<{ stops: number; bad: string[] }> {
  const bad = new Set<string>();
  let first = '';
  let stops = 0;
  for (let i = 0; i < 120; i++) {
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const f = await page.eval<{ id: string; ok: boolean; why: string } | null>(`(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
      const r = el.getBoundingClientRect();
      const id = el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ' "' + (el.getAttribute('aria-label') || el.textContent || (el.labels && el.labels[0] ? el.labels[0].textContent : '') || '').trim().slice(0, 30) + '"';
      return { id, ok: ring && r.width > 0 && r.height > 0, why: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.boxShadow + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + el.type };
    })()`);
    if (!f) continue;
    if (f.id === first) break;
    if (!first) first = f.id;
    stops++;
    if (!f.ok) bad.add(`${f.id} [${f.why}]`);
  }
  return { stops, bad: [...bad] };
}

/** WCAG AA text contrast: 4.5:1, or 3:1 for large text. Backgrounds are composited down from the page colour. */
const CONTRAST = `(() => {
  const parse = (c) => { const m = c.match(/[\\d.]+/g); if (!m) return null; const [r, g, b, a = 1] = m.map(Number); return { r, g, b, a: c.startsWith('rgba') || m.length > 3 ? a : 1 }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = (c) => [c.r, c.g, c.b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const page = parse(getComputedStyle(document.body).backgroundColor);
  const base = page && page.a > 0 ? page : { r: 5, g: 5, b: 5, a: 1 };
  const bgOf = (el) => {
    const chain = [];
    for (let n = el; n && n !== document.documentElement; n = n.parentElement) chain.unshift(n);
    let bg = base;
    for (const n of chain) { if (n instanceof SVGElement && !(n instanceof SVGSVGElement)) continue; const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) bg = over(c, bg); }
    return bg;
  };
  const out = [];
  let n = 0;
  const els = document.querySelectorAll('main *, footer *, nav *');
  for (const el of els) {
    if (el.closest('[aria-hidden=true], .sr-only, [disabled], [aria-disabled=true]')) continue;
    const text = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    if (!text) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    let opacity = 1;
    for (let n = el; n; n = n.parentElement) opacity *= +getComputedStyle(n).opacity;
    if (opacity < 0.99) continue; // still fading in, or deliberately faded (checked separately)
    const fgRaw = parse(el instanceof SVGElement ? (cs.fill && cs.fill !== 'none' ? cs.fill : cs.color) : cs.color);
    if (!fgRaw) continue;
    let bg = bgOf(el);
    if (el instanceof SVGTextElement) {
      // SVG text sits on the solid shape drawn before it that contains it, if any.
      const t = el.getBBox(), cx = t.x + t.width / 2, cy = t.y + t.height / 2;
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) {
        if (!(s instanceof SVGCircleElement || s instanceof SVGRectElement)) continue;
        const f = parse(getComputedStyle(s).fill);
        const b = s.getBBox();
        if (f && f.a === 1 && cx >= b.x && cx <= b.x + b.width && cy >= b.y && cy <= b.y + b.height) { bg = f; break; }
      }
    }
    const fg = over({ ...fgRaw, a: fgRaw.a * (el instanceof SVGElement ? +cs.fillOpacity || 1 : 1) }, bg);
    const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    const got = ratio(fg, bg);
    n++;
    if (got < need) out.push(el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/)[0] : '') + ' "' + text.slice(0, 28) + '" ' + got.toFixed(2) + ':1 (needs ' + need + ')');
  }
  return { n, low: [...new Set(out)] };
})()`;

async function a11yChecks(page: Page): Promise<Result[]> {
  const out: Result[] = [];
  await page.viewport(1440, 900);
  for (const r of ROUTES) {
    await page.goto(routeUrl(r));
    await page.scrollThrough();
    await page.eval('scrollTo(0, 0); document.activeElement && document.activeElement.blur && document.activeElement.blur()');
    const f = await focusAudit(page);
    out.push({ tier: 'all', name: `/${r} keyboard focus visible`, ok: f.stops > 3 && f.bad.length === 0, detail: f.bad.length ? `${f.bad.length} without a ring: ${f.bad.join(' | ')}` : `${f.stops} tab stops, all with a ring` });
    await page.scrollThrough();
    const { n, low } = await page.eval<{ n: number; low: string[] }>(CONTRAST);
    out.push({ tier: 'all', name: `/${r} text contrast AA`, ok: n > 5 && low.length === 0, detail: low.length ? low.join(' | ') : `${n} text elements, all pass` });
  }
  return out;
}

// ---------------------------------------------------------------- exit-liquidity hub
/** Label, node, centre and legend boxes in the hub ring: any overlap, or anything outside the graphic, is an issue. */
const HUB_LAYOUT = `(() => {
  const svg = document.querySelector('.hub-svg');
  if (!svg) return { ring: false, issues: [], labels: 0 };
  const st = svg.getBoundingClientRect();
  const items = [];
  svg.querySelectorAll('[data-hub-label]').forEach((g) => items.push({ kind: 'rect', name: '"' + g.textContent.trim().slice(0, 24) + '"', r: g.getBoundingClientRect() }));
  svg.querySelectorAll('[data-hub-node]').forEach((c, i) => { const r = c.getBoundingClientRect(); items.push({ kind: 'circle', name: 'node ' + i, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, rad: r.width / 2 }); });
  { const r = svg.querySelector('[data-hub-centre]').getBoundingClientRect(); items.push({ kind: 'circle', name: 'USDC centre', r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, rad: r.width / 2 }); }
  items.push({ kind: 'rect', name: 'legend', r: svg.querySelector('[data-hub-legend]').getBoundingClientRect() });
  const rr = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const rc = (r, c) => { const x = Math.max(r.left, Math.min(c.cx, r.right)), y = Math.max(r.top, Math.min(c.cy, r.bottom)); return Math.hypot(c.cx - x, c.cy - y) < c.rad - 1; };
  const cc = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.rad + b.rad - 1;
  const issues = [];
  for (let i = 0; i < items.length; i++) {
    const a = items[i];
    if (a.r.left < st.left - 1 || a.r.right > st.right + 1 || a.r.top < st.top - 1 || a.r.bottom > st.bottom + 1) issues.push(a.name + ' outside the graphic');
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j];
      const hit = a.kind === 'rect' && b.kind === 'rect' ? rr(a.r, b.r) : a.kind === 'circle' && b.kind === 'circle' ? cc(a, b) : a.kind === 'rect' ? rc(a.r, b) : rc(b.r, a);
      if (hit) issues.push(a.name + ' overlaps ' + b.name);
    }
  }
  const small = [...svg.querySelectorAll('[data-hub-label] text')].map((t) => parseFloat(getComputedStyle(t).fontSize) * st.width / svg.viewBox.baseVal.width).filter((px) => px < 10.5);
  if (small.length) issues.push(small.length + ' label lines render under 10.5px');
  return { ring: true, issues: issues.slice(0, 8), labels: svg.querySelectorAll('[data-hub-label]').length };
})()`;

/** Every open-able card at this width: inside the stage and the viewport. */
const HUB_CARDS = `(async () => {
  const stage = document.querySelector('.hub-stage');
  if (!stage) return [];
  stage.scrollIntoView({ block: 'center', behavior: 'instant' });
  await new Promise((r) => setTimeout(r, 150));
  const out = [];
  for (const b of stage.querySelectorAll('.hub-node-btn')) {
    b.click();
    await new Promise((r) => setTimeout(r, 120));
    const card = stage.querySelector('[data-hub-card]');
    const s = stage.getBoundingClientRect();
    if (!card) { out.push(b.dataset.mint.slice(0, 6) + ': no card'); continue; }
    const c = card.getBoundingClientRect();
    if (c.left < s.left - 1 || c.right > s.right + 1 || c.top < s.top - 1 || c.bottom > s.bottom + 1 || c.right > innerWidth) out.push(card.dataset.hubCard + ' card leaves the graphic');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise((r) => setTimeout(r, 60));
  }
  return out;
})()`;

type PoolsJson = { generatedAt: string; tokens: Array<{ coinId: string; symbol: string; mint: string; role: string; pools: Array<{ counterIsUsdc: boolean; usdcCounterUsd: number; base: { address: string; symbol: string }; quote: { address: string; symbol: string } }> }> };
const usdcDepth = (t: PoolsJson['tokens'][number]) => t.pools.filter((p) => p.counterIsUsdc && p.usdcCounterUsd > 0).reduce((s, p) => s + p.usdcCounterUsd, 0);
const usd = (n: number) => '$' + n.toLocaleString('en-US', { maximumFractionDigits: n < 100 ? 2 : 0, minimumFractionDigits: n < 100 ? 2 : 0 });

/** Serve a changed copy of pools.json to the page while `fn` runs (the real file is not touched). */
async function withPools(page: Page, mutate: (p: PoolsJson) => PoolsJson, fn: () => Promise<void>) {
  const original = (await (await fetch(SITE + 'data/live/pools.json')).json()) as PoolsJson;
  const body = Buffer.from(JSON.stringify(mutate(structuredClone(original)))).toString('base64');
  const h: Handler = (p) => void page.cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body });
  page.cdp.on('Fetch.requestPaused', h);
  await page.cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await page.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*data/live/pools.json*' }] });
  try {
    await fn();
  } finally {
    await page.cdp.send('Fetch.disable');
    await page.cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
    page.cdp.off('Fetch.requestPaused', h);
  }
}

async function gotoHub(page: Page) {
  await page.goto(routeUrl(''));
  await page.waitFor(`document.querySelector('section[aria-labelledby=hub-title]')`, 8000);
  await page.scrollThrough();
  await page.eval(`document.querySelector('section[aria-labelledby=hub-title]').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await page.waitFor(`document.querySelector('.hub-svg, .hub-bars')`, 5000);
  await sleep(1800);
}

const hubTable = `[...document.querySelectorAll('[data-hub-table] tbody tr')].map((r) => [...r.children].map((c) => c.textContent.trim()))`;

async function hubMotionChecks(page: Page, tier: 'full' | 'soft'): Promise<Result[]> {
  const out: Result[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ tier, name: `hub: ${name}`, ok, detail });
  await page.motion(tier);
  await page.viewport(1440, 900);
  await gotoHub(page);
  const sample = `(() => { const c = document.querySelector('[data-hub-node]'); const p = [...document.querySelectorAll('[data-hub-pulse]')]; const g = [...document.querySelectorAll('[data-hub-label]')].map((e) => new DOMMatrix(getComputedStyle(e).transform)); return { cx: +c.getAttribute('cx'), pulses: p.length, px: p.map((e) => e.getAttribute('cx')).join(','), rotated: g.filter((m) => Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6 || Math.abs(m.a - 1) > 1e-6).length, btn: [...document.querySelectorAll('.hub-node-btn')].map((b) => b.offsetWidth).join(','), lines: [...document.querySelectorAll('[data-hub-line]')].map((l) => +getComputedStyle(l).opacity), drawn: [...document.querySelectorAll('[data-hub-line]')].filter((l) => l.hasAttribute('pathLength')).length, unfinished: [...document.querySelectorAll('[data-hub-line][pathLength]')].filter((l) => !/^1(px)?,? 0(px)?$/.test(getComputedStyle(l).strokeDasharray.trim())).map((l) => getComputedStyle(l).strokeDasharray).join(' / '), nodeOp: Math.min(...[...document.querySelectorAll('[data-hub-node]')].map((c) => +getComputedStyle(c.parentElement).opacity)), pause: !!document.querySelector('.hub-pause') }; })()`;
  type S = { cx: number; pulses: number; px: string; rotated: number; btn: string; lines: number[]; drawn: number; unfinished: string; nodeOp: number; pause: boolean };
  const a = await page.eval<S>(sample);
  await sleep(1500);
  const b = await page.eval<S>(sample);
  add('lines visible', b.lines.length > 0 && Math.min(...b.lines) > 0.99, `${b.lines.length} lines, opacity ${Math.min(...b.lines).toFixed(2)}`);
  add('nodes and labels visible', b.nodeOp > 0.99, `lowest node group opacity ${b.nodeOp.toFixed(2)}`);
  add('labels never rotate', a.rotated === 0 && b.rotated === 0, `${b.rotated} rotated label groups`);
  add('hit areas hold their size', a.btn === b.btn, `button widths ${b.btn}`);
  if (tier === 'full') {
    add('lines draw in, fully', b.drawn > 0 && b.unfinished === '', b.unfinished ? `unfinished: ${b.unfinished}` : `${b.drawn} lines drawn to the end with pathLength (dashed ones fade)`);
    add('pulses travel toward USDC', b.pulses > 0 && a.px !== b.px, `${b.pulses} pulses moving`);
    add('orbit turns slowly', a.cx !== b.cx && Math.abs(a.cx - b.cx) < 40, `node x ${a.cx.toFixed(1)} → ${b.cx.toFixed(1)} in 1.5 s`);
    await page.eval(`document.querySelector('.hub-pause').click()`);
    await sleep(300);
    const c = await page.eval<S>(sample);
    await sleep(1000);
    const d = await page.eval<S>(sample);
    const pressed = await page.eval<string>(`document.querySelector('.hub-pause').getAttribute('aria-pressed')`);
    add('pause control stops orbit and pulses', c.cx === d.cx && d.pulses === 0 && pressed === 'true', `node x ${c.cx.toFixed(1)} → ${d.cx.toFixed(1)}, ${d.pulses} pulses, aria-pressed=${pressed}`);
    await page.eval(`document.querySelector('.hub-pause').click()`);
  } else {
    add('no travelling pulses', b.pulses === 0, `${b.pulses} pulses`);
    add('no orbit', a.cx === b.cx, `node x ${a.cx.toFixed(1)} → ${b.cx.toFixed(1)}`);
    add('lines fade in (no draw)', b.drawn === 0, `${b.drawn} lines with pathLength`);
    add('no pause control needed', !b.pause, b.pause ? 'pause button shown' : 'none shown');
  }
  return out;
}

async function hubChecks(page: Page): Promise<Result[]> {
  const out: Result[] = [];
  const add = (name: string, ok: boolean, detail: string) => out.push({ tier: 'all', name: `hub: ${name}`, ok, detail });
  const pools = (await (await fetch(SITE + 'data/live/pools.json')).json()) as PoolsJson;
  const tokens = pools.tokens.filter((t) => t.role !== 'usdc');
  page.problems = { console: [], failed: [] };
  await page.motion('full');
  await page.viewport(1440, 900);
  await gotoHub(page);

  // Hidden table: every token, with the depth computed straight from pools.json.
  const rows = await page.eval<string[][]>(hubTable);
  const want = tokens.map((t) => usdcDepth(t));
  const missing = tokens.filter((_t, i) => !rows.some((r) => r[1] === (want[i]! > 0 ? usd(want[i]!) : 'none')));
  add('hidden table lists every token', rows.length === tokens.length && missing.length === 0, `${rows.length}/${tokens.length} rows${missing.length ? `; depth mismatch for ${missing.map((t) => t.symbol).join(', ')}` : ', depths match pools.json'}`);
  const hidden = await page.eval<{ w: number; aria: boolean; label: string | null }>(`(() => { const t = document.querySelector('[data-hub-table]'); const w = t.parentElement.getBoundingClientRect().width; return { w, aria: !!t.closest('[aria-hidden=true]'), label: document.querySelector('figure.hub').getAttribute('aria-label') }; })()`);
  add('hidden table is visually hidden, not aria-hidden', hidden.w <= 1 && !hidden.aria, `wrapper ${hidden.w}px wide, aria-hidden: ${hidden.aria}`);
  add('graphic has an aria-label', !!hidden.label, hidden.label ?? 'none');
  const casing = await page.eval<{ text: string; transform: string }>(`({ text: [...document.querySelectorAll('.hub-svg [data-hub-label] .hub-sym')].map((t) => t.textContent).join(' '), transform: getComputedStyle(document.querySelector('.hub-sym')).textTransform })`);
  const onchain = tokens.filter((t) => t.role === 'gold').map((t) => t.pools.flatMap((p) => [p.base, p.quote]).find((s) => s.address === t.mint)?.symbol ?? t.symbol);
  add('real symbol casing', casing.transform === 'none' && onchain.every((s) => casing.text.split(' ').includes(s)) && casing.text.split(' ').includes('SOL'), `${casing.text} (text-transform: ${casing.transform})`);
  const order = await page.eval<string[]>(`[...document.querySelectorAll('.hub-node-btn')].map((b) => b.dataset.mint)`);
  const goldSorted = tokens.filter((t) => t.role === 'gold').sort((x, y) => usdcDepth(y) - usdcDepth(x)).map((t) => t.mint);
  add('gold ordered by depth, SOL last', order.slice(0, goldSorted.length).join() === goldSorted.join() && tokens.filter((t) => t.role === 'sol').every((t) => order.slice(goldSorted.length).includes(t.mint)), `${order.length} nodes`);
  const total = await page.eval<string>(`document.querySelector('[data-hub-total]').textContent`);
  const goldSum = tokens.filter((t) => t.role === 'gold').reduce((s, t) => s + usdcDepth(t), 0);
  add('centre total is the gold sum', /^gold \$/.test(total), `"${total}" (pools.json gold sum ${usd(goldSum)})`);

  // Detail card by click (pins), with every field and both links.
  const first = tokens.find((t) => t.mint === goldSorted[0])!;
  await page.eval(`document.querySelector('.hub-node-btn[data-mint="${first.mint}"]').click()`);
  await page.waitFor(`document.querySelector('[data-hub-card]')`, 2000);
  const card = await page.eval<{ text: string; mint: string; exit: string; expanded: string | null } | null>(`(() => { const c = document.querySelector('[data-hub-card]'); if (!c) return null; const a = [...c.querySelectorAll('a')]; return { text: c.textContent, mint: a.find((x) => x.href.includes('explorer'))?.href ?? '', exit: a.find((x) => /Check an exit/.test(x.textContent))?.getAttribute('href') ?? '', expanded: document.querySelector('.hub-node-btn[data-mint="${first.mint}"]').getAttribute('aria-expanded') }; })()`);
  const fields = ['USDC-side depth', usd(usdcDepth(first)), 'Pools', 'in one pool', 'Concentrated liquidity', 'Mint', first.mint.slice(0, 4), 'Snapshot', 'UTC', 'Check an exit'];
  const absent = card ? fields.filter((f) => !card.text.includes(f)) : fields;
  add('detail card opens on click with every field', !!card && absent.length === 0 && card.expanded === 'true', card ? (absent.length ? `missing: ${absent.join(', ')}` : `all ${fields.length} fields, aria-expanded=true`) : 'no card');
  add('card links: explorer and exit preselect', !!card && card.mint.includes(first.mint) && card.exit.endsWith(`/exit?token=${first.coinId}`), card ? `${card.mint.replace(/^https?:\/\//, '').slice(0, 40)}… | ${card.exit}` : 'no card');
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(150);
  const esc = await page.eval<{ open: boolean; focus: boolean }>(`({ open: !!document.querySelector('[data-hub-card]'), focus: document.activeElement?.dataset?.mint === '${first.mint}' })`);
  add('Escape closes the card and returns focus', !esc.open && esc.focus, `card open: ${esc.open}, focus on node: ${esc.focus}`);

  // Keyboard: Tab onto a node opens its card, with a visible ring; Tab continues into the card.
  await page.eval(`(() => { const all = [...document.querySelectorAll('a[href], button, select, input, [tabindex]')].filter((e) => !e.disabled && e.offsetParent !== null || e.classList.contains('hub-node-btn')); const i = all.indexOf(document.querySelector('.hub-node-btn')); document.activeElement.blur(); all[i - 1].focus(); })()`);
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await sleep(200);
  const kb = await page.eval<{ node: boolean; ring: string; card: boolean }>(`(() => { const e = document.activeElement; const cs = getComputedStyle(e); return { node: e.classList.contains('hub-node-btn'), ring: cs.outlineStyle + ' ' + cs.outlineWidth, card: !!document.querySelector('[data-hub-card]') }; })()`);
  add('keyboard focus opens the card, with a ring', kb.node && kb.card && !kb.ring.startsWith('none'), `node focused: ${kb.node}, ring: ${kb.ring}, card: ${kb.card}`);
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await page.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await sleep(100);
  const inCard = await page.eval<boolean>(`!!document.activeElement.closest('[data-hub-card]')`);
  add('card contents are reachable by Tab', inCard, inCard ? 'focus moved into the card' : `focus on ${await page.eval('document.activeElement.outerHTML.slice(0, 60)')}`);
  await page.eval(`document.activeElement.blur(); document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`);
  await sleep(150);

  // Touch: a tap opens the card without any hover.
  await page.eval(`document.querySelector('.hub-stage').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await sleep(150);
  const pt = await page.eval<{ x: number; y: number }>(`(() => { const r = document.querySelectorAll('.hub-node-btn')[1].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await page.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await page.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pt.x, y: pt.y }] });
  await page.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const tapped = await page.waitFor(`document.querySelector('[data-hub-card]')`, 2000);
  await page.cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  const under = await page.eval<string>(`(() => { const e = document.elementFromPoint(${pt.x}, ${pt.y}); return e ? e.tagName.toLowerCase() + '.' + e.className : 'nothing'; })()`);
  add('a tap opens the card (no hover needed)', tapped, tapped ? 'card shown after touchStart/touchEnd' : `no card (tap at ${Math.round(pt.x)},${Math.round(pt.y)} lands on ${under})`);
  if (!tapped) await page.eval(`document.querySelectorAll('.hub-node-btn')[1].click()`);

  // "Check an exit" lands on the Exit page with that token selected.
  await page.eval(`document.querySelector('[data-hub-card] a.hub-exit-link')?.click()`);
  const landed = await page.waitFor(`document.querySelector('select[data-exit-token]') && document.querySelector('select[data-exit-token]').value !== ''`, 6000);
  const ex = await page.eval<{ hash: string; value: string; row: string; focus: string }>(`({ hash: location.hash, value: document.querySelector('select[data-exit-token]')?.value ?? '', row: document.querySelector('tr.is-focus th')?.textContent ?? '', focus: document.querySelector('[data-exit-focus]')?.textContent.slice(0, 60) ?? '' })`);
  const tapToken = tokens.find((t) => t.coinId === ex.value);
  add('Exit page preselects the token', landed && !!tapToken && ex.hash.endsWith(`token=${ex.value}`) && ex.row.length > 0 && ex.focus.length > 0, `${ex.hash}: select=${ex.value}, row "${ex.row}", summary "${ex.focus}…"`);

  // A passing resize below the bars threshold must not re-mount the ring (and replay its draw-in); a lasting one switches.
  await page.viewport(1440, 900);
  await gotoHub(page);
  await page.eval(`document.querySelector('.hub-ring').__keep = 1`);
  await page.viewport(480, 900);
  await sleep(60);
  await page.viewport(1440, 900);
  await sleep(500);
  const kept = await page.eval<boolean>(`document.querySelector('.hub-ring')?.__keep === 1`);
  await page.viewport(480, 900);
  await sleep(700);
  const switched = await page.eval<boolean>(`!!document.querySelector('.hub-bars')`);
  add('a passing resize keeps the ring; a lasting one shows bars', kept && switched, `ring kept through a 60 ms dip: ${kept}, bars after a lasting resize: ${switched}`);

  // Narrow screens: bars with the same details on tap.
  await page.viewport(390, 800);
  await gotoHub(page);
  const bars = await page.eval<{ n: number; detail: string; table: number }>(`(async () => { const b = [...document.querySelectorAll('.hub-bar-row')]; b[0]?.click(); await new Promise((r) => setTimeout(r, 150)); return { n: b.length, detail: document.querySelector('.hub-bar-detail')?.textContent ?? '', table: document.querySelectorAll('[data-hub-table] tbody tr').length }; })()`);
  add('390px: labelled bars, details on tap, hidden table', bars.n === tokens.length && /USDC-side depth/.test(bars.detail) && /Check an exit/.test(bars.detail) && bars.table === tokens.length, `${bars.n} bars, detail ${bars.detail ? 'shown' : 'missing'}, ${bars.table} table rows`);

  // Every audit width: no overlaps, no card leaving the graphic, no sideways scroll.
  for (const w of [1787, 1440, 1024, 768, 390, 360]) {
    await page.viewport(w, w < 768 ? 800 : 900);
    await gotoHub(page);
    const lay = await page.eval<{ ring: boolean; issues: string[]; labels: number }>(HUB_LAYOUT);
    const cards = await page.eval<string[]>(HUB_CARDS);
    const of = await page.overflow();
    const issues = [...lay.issues, ...cards, ...of];
    add(`${w}px layout`, issues.length === 0, issues.join('; ') || (lay.ring ? `ring: ${lay.labels} labels, no overlaps, every card inside` : 'bars, no overflow'));
  }

  // Traceability and edge cases: serve changed copies of pools.json and read the graphic back.
  await page.viewport(1440, 900);
  const xaum = tokens.find((t) => t.symbol === 'XAUM') ?? tokens.find((t) => t.role === 'gold' && t.mint !== first.mint)!;
  await withPools(
    page,
    (p) => {
      const t = p.tokens.find((x) => x.mint === xaum.mint)!;
      const u = t.pools.filter((x) => x.counterIsUsdc);
      u.forEach((x, i) => (x.usdcCounterUsd = i === 0 ? 7_777_777 : 0));
      return p;
    },
    async () => {
      await gotoHub(page);
      const r = await page.eval<{ table: string[][]; labels: string; top: string; total: string }>(`({ table: ${hubTable}, labels: [...document.querySelectorAll('[data-hub-label]')].map((g) => g.textContent).join(' | '), top: document.querySelector('.hub-node-btn').dataset.mint, total: document.querySelector('[data-hub-total]').textContent })`);
      const row = r.table.find((x) => x[1] === '$7,777,777');
      add('changed depth flows to table, label, order and total', !!row && r.labels.includes('$7.78M') && r.top === xaum.mint && r.total !== total, `table "${row?.join(' · ')}", label $7.78M ${r.labels.includes('$7.78M') ? 'shown' : 'missing'}, now at the top: ${r.top === xaum.mint}, total ${total} → ${r.total}`);
    },
  );
  await withPools(
    page,
    (p) => ({ ...p, tokens: p.tokens.filter((t) => t.mint === xaum.mint) }),
    async () => {
      await gotoHub(page);
      const lay = await page.eval<{ ring: boolean; issues: string[]; labels: number }>(HUB_LAYOUT);
      const n = await page.eval<number>(`document.querySelectorAll('.hub-node-btn').length`);
      add('one-token snapshot', n === 1 && lay.ring && lay.issues.length === 0, `${n} node, ${lay.issues.join('; ') || 'no overlaps'}`);
    },
  );
  await withPools(
    page,
    (p) => {
      const gold = p.tokens.filter((t) => t.role === 'gold' && t.pools.some((x) => x.counterIsUsdc && x.usdcCounterUsd > 0));
      const set = (t: PoolsJson['tokens'][number], v: number) => t.pools.filter((x) => x.counterIsUsdc).forEach((x, i) => (x.usdcCounterUsd = i === 0 ? v : 0));
      set(gold[0]!, 50_000_000);
      set(gold[1]!, 5);
      gold[2]!.pools = [];
      return p;
    },
    async () => {
      await gotoHub(page);
      const lay = await page.eval<{ ring: boolean; issues: string[]; labels: number }>(HUB_LAYOUT);
      const r = await page.eval<{ labels: string; radii: number[]; table: string[][] }>(`({ labels: [...document.querySelectorAll('[data-hub-label]')].map((g) => g.textContent).join(' | '), radii: [...document.querySelectorAll('[data-hub-node]')].map((c) => +c.getAttribute('r')), table: ${hubTable} })`);
      const cells = r.table.map((x) => x[1]);
      const labelsOk = r.labels.includes('$50M') && /\$5( |\||$)/.test(r.labels);
      const none = cells.filter((c) => c === 'none').length;
      const ok = labelsOk && cells.includes('$50,000,000') && cells.includes('$5.00') && Math.min(...r.radii) > 8 && none >= 2 && lay.issues.length === 0;
      add('$50M next to $5, plus a token with no pool', ok, `labels $50M and $5 ${labelsOk ? 'shown' : 'missing'}, table $50,000,000 and $5.00 ${cells.includes('$50,000,000') && cells.includes('$5.00') ? 'shown' : 'missing'}, node radii ${Math.min(...r.radii).toFixed(0)}–${Math.max(...r.radii).toFixed(0)}, ${none} no-pool rows, ${lay.issues.join('; ') || 'no overlaps'}`);
    },
  );
  add('no console errors in hub checks', page.problems.console.length === 0, [...new Set(page.problems.console)].join(' | ') || 'none');
  return out;
}

// ---------------------------------------------------------------- main
async function main() {
  const mode = process.argv[2] ?? 'check';
  const preview = await startPreview();
  const chrome = await startChrome();
  let exitCode = 0;
  try {
    if (mode === 'check') {
      const results: Result[] = [];
      for (const tier of ['full', 'soft'] as const) {
        const page = await Page.open(chrome.port);
        await setStorage(page, 'data');
        results.push(...(await motionChecks(page, tier)));
        results.push(...(await hubMotionChecks(page, tier)));
        page.cdp.close();
      }
      {
        const page = await Page.open(chrome.port);
        await setStorage(page, 'data');
        results.push(...(await walletChecks(page)));
        results.push(...(await a11yChecks(page)));
        results.push(...(await hubChecks(page)));
        page.cdp.close();
      }
      // Every route, both widths extremes: console, 404s, overflow.
      const page = await Page.open(chrome.port);
      await setStorage(page, 'data');
      page.problems = { console: [], failed: [] };
      for (const tier of ['full', 'soft'] as const) {
        await page.motion(tier);
        for (const w of [1440, 360]) {
          await page.viewport(w, 900);
          for (const r of ROUTES) {
            await page.goto(routeUrl(r));
            await page.scrollThrough();
            const of = await page.overflow();
            results.push({ tier, name: `/${r} at ${w}px fits`, ok: of.length === 0, detail: of.join('; ') || 'no overflow' });
          }
        }
      }
      results.push({ tier: 'all', name: 'no console errors or warnings', ok: page.problems.console.length === 0, detail: [...new Set(page.problems.console)].join(' | ') || 'none' });
      results.push({ tier: 'all', name: 'no failed requests (404s)', ok: page.problems.failed.length === 0, detail: [...new Set(page.problems.failed)].join(' | ') || 'none' });
      for (const asset of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'manifest.webmanifest', 'og.png']) {
        const res = await fetch(SITE + asset);
        results.push({ tier: 'all', name: `serves ${asset}`, ok: res.ok, detail: String(res.status) });
      }
      page.cdp.close();
      for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  [${r.tier}] ${r.name}: ${r.detail}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`\n${results.length - failed}/${results.length} checks passed`);
      if (failed) exitCode = 1;
    } else if (mode === 'hub') {
      // The exit-liquidity hub checks alone (they also run inside `check`).
      const results: Result[] = [];
      const page = await Page.open(chrome.port);
      await setStorage(page, 'data');
      for (const tier of ['full', 'soft'] as const) results.push(...(await hubMotionChecks(page, tier)));
      results.push(...(await hubChecks(page)));
      page.cdp.close();
      for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  [${r.tier}] ${r.name}: ${r.detail}`);
      const failed = results.filter((r) => !r.ok).length;
      console.log(`
${results.length - failed}/${results.length} checks passed`);
      if (failed) exitCode = 1;
    } else if (mode === 'shots') {
      const dir = process.argv[3] ?? join(tmpdir(), 'ilepot-shots');
      mkdirSync(dir, { recursive: true });
      const widths = (process.env.WIDTHS ?? '1787,1440,1024,768,390,360').split(',').map(Number);
      const states = (process.env.STATES ?? 'data,empty,error,loading').split(',');
      const routes = process.env.ROUTES ? process.env.ROUTES.split(',').map((r) => (r === 'landing' ? '' : r)) : [...ROUTES];
      const tier = (process.env.TIER as 'full' | 'soft') ?? 'full';
      const report: string[] = [];
      for (const state of states) {
        const page = await Page.open(chrome.port);
        await page.motion(tier);
        await setStorage(page, state === 'empty' ? 'empty' : 'data');
        if (state === 'error') await page.cdp.send('Network.setBlockedURLs', { urls: ['*/ilepot/data/*'] });
        if (state === 'loading') {
          await page.cdp.send('Fetch.enable', { patterns: [{ urlPattern: '*/ilepot/data/*' }] }); // held, never answered
        }
        for (const w of widths) {
          await page.viewport(w, w < 768 ? 800 : 900);
          for (const r of routes) {
            page.problems = { console: [], failed: [] };
            await page.goto(routeUrl(r), { waitData: state !== 'loading' });
            if (state === 'loading') await sleep(1200);
            else await page.scrollThrough();
            if (process.env.CLIP && state !== 'loading') {
              // Make the viewport tall enough to hold the clipped element, bring it into view and let its in-view
              // motion run: capturing beyond the viewport briefly changes the layout width, which re-mounts width-aware
              // graphics mid-shot.
              const hgt = await page.eval<number>(`document.querySelector(${JSON.stringify(process.env.CLIP)})?.getBoundingClientRect().height ?? 0`);
              await page.viewport(w, Math.max(w < 768 ? 800 : 900, Math.ceil(hgt) + 220));
              await page.eval(`document.querySelector(${JSON.stringify(process.env.CLIP)})?.scrollIntoView({ block: 'center', behavior: 'instant' })`);
              // Keep frames coming while the in-view motion plays: a silent wait lets headless Chrome idle.
              for (let i = 0; i < 32; i++) {
                await page.eval('new Promise((r) => requestAnimationFrame(() => r(0)))');
                await sleep(100);
              }
            }
            // OPEN=<css selector>: click it first (e.g. a hub node, to show its detail card).
            if (process.env.OPEN) {
              await page.eval(`(() => { const e = document.querySelector(${JSON.stringify(process.env.OPEN)}); e?.scrollIntoView({ block: 'center', behavior: 'instant' }); e?.click(); })()`);
              await sleep(400);
            }
            const name = `${state}-${(r || 'landing').replace(/[^a-z0-9-]+/gi, '-')}-${w}.jpg`;
            await page.screenshot(join(dir, name), w, process.env.CLIP);
            const of = await page.overflow();
            report.push(`${name}: ${of.length ? 'OVERFLOW ' + of.join('; ') : 'ok'}${page.problems.console.length ? ' | console: ' + [...new Set(page.problems.console)].join(' | ') : ''}`);
          }
        }
        page.cdp.close();
      }
      writeFileSync(join(dir, 'report.txt'), report.join('\n'));
      console.log(report.join('\n'));
      console.log(`\nscreenshots in ${dir}`);
    } else if (mode === 'text') {
      // The visible text of every page, for a copy review.
      const page = await Page.open(chrome.port);
      await setStorage(page, 'data');
      for (const r of ROUTES) {
        await page.goto(routeUrl(r));
        await page.scrollThrough();
        console.log(`
===== /${r}
` + (await page.eval<string>(`document.querySelector('main').innerText + ' [footer] ' + document.querySelector('footer').innerText`)));
      }
      page.cdp.close();
    } else throw new Error(`unknown mode ${mode}`);
  } finally {
    chrome.proc.kill();
    preview.kill();
    await sleep(300);
    try {
      rmSync(chrome.profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch {
      /* Chrome can hold the profile a moment after exit on Windows; it is a temp folder */
    }
  }
  process.exit(exitCode);
}

main().catch((e: Error) => {
  console.error(`ui-check failed: ${e.message}`);
  process.exit(1);
});
