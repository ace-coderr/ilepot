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
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', 'about:blank'],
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
  async screenshot(file: string, width: number) {
    const height = await this.eval<number>('document.documentElement.scrollHeight');
    const shot = await this.cdp.send<{ data: string }>('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 72,
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height: Math.min(height, 16000), scale: 1 },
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
  await page.eval(`document.querySelector('.marquee').scrollIntoView({ block: 'center' })`);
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
  await page.eval(`document.querySelector('.stat-value').scrollIntoView({ block: 'center' })`);
  await sleep(120);
  const v1 = await page.eval<string>(`document.querySelector('.stat-value [aria-hidden]').textContent`);
  await sleep(1800);
  const v2 = await page.eval<string>(`document.querySelector('.stat-value [aria-hidden]').textContent`);
  add('stats count up', v1 !== v2, `${v1} → ${v2}`);

  // Hub orbit: large travel, so it runs only in full.
  await page.eval(`document.querySelector('#hub-title').scrollIntoView({ block: 'start' })`);
  await sleep(600);
  const node = `(() => { const g = document.querySelector('section[aria-labelledby=hub-title] svg.chart g g'); return g ? getComputedStyle(g).transform : 'none'; })()`;
  const n1 = await page.eval<string>(node);
  await sleep(1500);
  const n2 = await page.eval<string>(node);
  if (tier === 'full') add('hub orbits', n1 !== 'none' && n1 !== n2, `${n1} → ${n2}`);
  else add('hub holds still', n1 !== 'none' && n1 === n2, `${n1}`);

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
        page.cdp.close();
      }
      {
        const page = await Page.open(chrome.port);
        await setStorage(page, 'data');
        results.push(...(await walletChecks(page)));
        results.push(...(await a11yChecks(page)));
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
    } else if (mode === 'shots') {
      const dir = process.argv[3] ?? join(tmpdir(), 'ilepot-shots');
      mkdirSync(dir, { recursive: true });
      const widths = (process.env.WIDTHS ?? '1787,1440,1024,768,390,360').split(',').map(Number);
      const states = (process.env.STATES ?? 'data,empty,error,loading').split(',');
      const routes = process.env.ROUTES ? process.env.ROUTES.split(',') : [...ROUTES];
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
            const name = `${state}-${r || 'landing'}-${w}.jpg`;
            await page.screenshot(join(dir, name), w);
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
