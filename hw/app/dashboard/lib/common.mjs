// Shared helpers for the Live Training Dashboard + evidence tools (B12).
// Only Node built-ins here so server.mjs runs without `npm install`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const DASH_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APP_DIR = path.resolve(DASH_DIR, '..');

// Optional env files (never override variables already set in the shell).
for (const f of [process.env.DASH_ENV_FILE, path.join(DASH_DIR, '.env'), path.join(APP_DIR, '.env')]) {
  if (!f) continue;
  try { if (fs.existsSync(f)) process.loadEnvFile(f); } catch { /* ignore malformed env file */ }
}

const env = (k, d = '') => (process.env[k] ?? '').trim() || d;

export const CFG = {
  // SSH to the rented Vast.ai machine (empty SSH_HOST = local mode: run the same probes with local bash)
  sshHost: env('SSH_HOST'),
  sshPort: env('SSH_PORT', '22'),
  sshUser: env('SSH_USER', 'root'),
  sshKey: env('SSH_KEY'),
  nonce: env('NONCE', 'efupa7ainn6r'),
  tag: env('STUDENT_TAG', 'hw-38b-efupa7'),
  remoteHw: env('REMOTE_HW', '~/hw'),
  remoteEvidence: env('REMOTE_EVIDENCE', '~/evidence'),
  remoteFrames: env('REMOTE_FRAMES_DIR', '~/evidence/evidence/live/timelapse/frames'),
  evalManifest: env('EVAL_MANIFEST'), // optional remote path to manifest.csv
  evalTotal: Number(env('EVAL_TOTAL', '0')) || 0,
  dashPort: Number(env('DASH_PORT', '3499')),
  dashUrl: env('DASH_URL', `http://127.0.0.1:${Number(env('DASH_PORT', '3499'))}/`),
  pollMs: Math.min(5000, Math.max(1000, Number(env('POLL_MS', '2000')))),
  outDir: path.resolve(env('DASH_OUT_DIR', path.join(DASH_DIR, '.out'))),
  vastState: env('VAST_STATE'),
  vastInstancesUrl: env('VAST_INSTANCES_URL', 'https://cloud.vast.ai/instances/'),
  vastBillingUrl: env('VAST_BILLING_URL', 'https://cloud.vast.ai/billing/'),
  blurSelectors: env('VAST_BLUR_SELECTORS'),
};
CFG.vastPng = path.resolve(env('VAST_PNG', path.join(CFG.outDir, 'vast.png')));

export const ts = () => new Date().toISOString();
export const log = (tag, ...a) => console.log(`[${ts()}] [${tag}]`, ...a);

export const sshTarget = () => `${CFG.sshUser}@${CFG.sshHost}`;

function sshCommon() {
  const a = [
    '-o', 'BatchMode=yes',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ConnectTimeout=8',
    '-o', 'ServerAliveInterval=10',
    '-o', 'ControlMaster=auto',
    '-o', `ControlPath=${path.join(os.tmpdir(), 'shopsnap-dash-%C')}`,
    '-o', 'ControlPersist=300',
    '-o', 'LogLevel=ERROR',
  ];
  if (CFG.sshKey) a.push('-i', CFG.sshKey.replace(/^~(?=\/)/, os.homedir()));
  return a;
}
export const sshArgs = () => [...sshCommon(), '-p', CFG.sshPort];
export const scpArgs = () => [...sshCommon(), '-q', '-P', CFG.sshPort];

/** Run a bash script on the rented machine (or locally when SSH_HOST is empty). Resolves {code, stdout(Buffer), stderr}. */
export function runRemote(script, { timeoutMs = 10000 } = {}) {
  return run(CFG.sshHost ? 'ssh' : 'bash', CFG.sshHost ? [...sshArgs(), sshTarget(), 'bash -s'] : ['-s'], { input: script, timeoutMs });
}

export function run(cmd, args, { input, timeoutMs = 60000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = []; const err = [];
    let done = false;
    const t = setTimeout(() => { if (!done) { p.kill('SIGKILL'); } }, timeoutMs);
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => err.push(d));
    p.on('error', (e) => { err.push(Buffer.from(String(e))); });
    p.on('close', (code, sig) => {
      done = true; clearTimeout(t);
      resolve({ code: sig ? -1 : code, signal: sig, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString() });
    });
    p.stdin.on('error', () => {});
    if (input !== undefined) p.stdin.end(input); else p.stdin.end();
  });
}

/** Shell-quote for bash, keeping a leading ~/ expandable by the remote shell. */
export function shq(s) {
  const m = /^~\/(.*)$/.exec(s);
  const q = (x) => `'${String(x).replace(/'/g, `'\\''`)}'`;
  return m ? `"$HOME"/${q(m[1])}` : s === '~' ? '"$HOME"' : q(s);
}

/**
 * The Playwright storage state must live OUTSIDE any git work tree (never committed, never copied to the rented box).
 * Exits the process if VAST_STATE is missing or sits inside a repository.
 */
export function requireVastState() {
  const p = CFG.vastState;
  if (!p) die('VAST_STATE is not set (path to a Playwright storageState JSON, logged in to cloud.vast.ai, kept outside the repo)');
  const abs = path.resolve(p.replace(/^~(?=\/)/, os.homedir()));
  if (!fs.existsSync(abs)) die(`VAST_STATE file not found: ${abs}`);
  const real = fs.realpathSync(abs);
  const inside = (root) => { const r = path.relative(root, real); return r && !r.startsWith('..') && !path.isAbsolute(r); };
  if (inside(APP_DIR) || inside(path.resolve(APP_DIR, '..'))) die(`VAST_STATE must not be inside the project folder (${real})`);
  for (let d = path.dirname(real); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.git'))) die(`VAST_STATE is inside a git work tree (${d}) — move it outside the repository`);
    if (d === path.dirname(d)) break;
  }
  return real;
}

export function die(msg) { console.error(`ERROR: ${msg}`); process.exit(2); }

export function sha256File(f) {
  return import('node:crypto').then(({ createHash }) => createHash('sha256').update(fs.readFileSync(f)).digest('hex'));
}

/**
 * In-page privacy filter (string, for addInitScript / evaluate). Blurs e-mail addresses, API keys / long tokens,
 * and account balance / credit amounts. Per-hour prices ($/hr) and per-instance charges stay readable.
 * Exposes window.__hwPrivacyScan() and window.__hwPrivacyLeaks() (count of visible unblurred e-mail/key text).
 */
export function privacyScript(extraSelectors = CFG.blurSelectors) {
  const extra = JSON.stringify(String(extraSelectors || '').split(',').map((s) => s.trim()).filter(Boolean));
  return `(() => {
  if (window.__hwPrivacyInstalled) return; window.__hwPrivacyInstalled = true;
  const EXTRA = ${extra};
  const SEL = ['input[type=email]','input[type=password]','input[name*=email i]','input[name*=key i]','input[name*=token i]',
    'a[href^="mailto:"]','[class*=email i]','[class*=balance i]','[class*=credit i]','[class*=api-key i]','[class*=apikey i]',
    '[data-testid*=email i]','[data-testid*=balance i]','[data-testid*=credit i]','[data-testid*=api i]', ...EXTRA];
  const CSS = '.__hw_blur{filter:blur(8px)!important;} ' + SEL.map(s => s + '{filter:blur(8px)!important;}').join(' ');
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i;
  const KEY = /(?:^|[^A-Za-z0-9_-])(?=[A-Za-z0-9_-]*\\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{32,}(?:$|[^A-Za-z0-9_-])|ssh-(?:rsa|ed25519)\\s|github_pat_|sk-[A-Za-z0-9]/;
  const MONEY = /\\$\\s?-?\\d[\\d,]*(?:\\.\\d+)?/;
  const PER_HOUR = /\\/\\s*h(?:r|our)?\\b|per\\s*hour|dph|\\/hr/i;
  const BAL = /\\b(balance|credit|credits|remaining|account\\s*funds|deposit)\\b/i;
  function addStyle() {
    if (document.getElementById('__hw_privacy_css')) return;
    const st = document.createElement('style'); st.id = '__hw_privacy_css'; st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
  }
  function blur(el) { if (el && el.classList && !el.classList.contains('__hw_blur')) el.classList.add('__hw_blur'); }
  function nearBalance(el) {
    for (let i = 0, e = el; e && i < 4; i++, e = e.parentElement) {
      const t = (e.innerText || e.textContent || '');
      if (t.length > 240) break;
      if (BAL.test(t)) return true;
    }
    return false;
  }
  function scan() {
    addStyle();
    if (!document.body) return;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.nodeValue; const el = n.parentElement;
      if (!t || !el || t.trim().length < 3) continue;
      if (el.closest('#__hw_overlay')) continue;
      if (EMAIL.test(t) || KEY.test(t)) { blur(el); continue; }
      if (MONEY.test(t) && !PER_HOUR.test(t) && nearBalance(el)) blur(el);
    }
    for (const i of document.querySelectorAll('input,textarea')) {
      const v = i.value || '';
      if (EMAIL.test(v) || KEY.test(v)) blur(i);
    }
  }
  function isBlurred(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const f = getComputedStyle(e).filter; if (f && f.includes('blur')) return true;
    }
    return false;
  }
  window.__hwPrivacyScan = scan;
  window.__hwPrivacyLeaks = () => {
    scan();
    let leaks = 0; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const el = n.parentElement; if (!el || el.closest('#__hw_overlay')) continue;
      if ((EMAIL.test(n.nodeValue) || KEY.test(n.nodeValue)) && el.getClientRects().length && !isBlurred(el)) leaks++;
    }
    return leaks;
  };
  let pending = false;
  const mo = new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; scan(); }); });
  const start = () => { scan(); mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();`;
}

/** Fixed corner overlay: UTC clock (seconds) + nonce + tag (for backcheck video). */
export function overlayScript({ nonce = CFG.nonce, tag = CFG.tag, label = '' } = {}) {
  return `(() => {
  if (window.__hwOverlay) return; window.__hwOverlay = true;
  const mk = () => {
    if (document.getElementById('__hw_overlay')) return;
    const d = document.createElement('div'); d.id = '__hw_overlay';
    d.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483647;pointer-events:none;background:rgba(0,0,0,.82);color:#fff;' +
      'font:600 15px/1.35 "DejaVu Sans Mono",Menlo,Consolas,monospace;padding:6px 10px;border-radius:6px;border:1px solid #fbb315;text-align:right';
    (document.body || document.documentElement).appendChild(d);
    const tick = () => { const s = new Date().toISOString().replace('T',' ').slice(0,19);
      d.textContent = ''; const a = document.createElement('div'); a.textContent = s + ' UTC';
      const b = document.createElement('div'); b.style.fontSize = '13px'; b.textContent = 'nonce ' + ${JSON.stringify(nonce)} + ' · ' + ${JSON.stringify(tag)} + ${JSON.stringify(label ? ' · ' + label : '')};
      d.append(a, b); };
    tick(); setInterval(tick, 250);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
  setInterval(mk, 1000);
})();`;
}

export async function loadPlaywright() {
  try { return await import('playwright'); } catch {
    die('playwright is not installed — run `npm install && npx playwright install chromium` inside app/dashboard/');
  }
}
