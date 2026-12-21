#!/usr/bin/env node
// ShopSnap · Live Training Dashboard (README "ระบบหลักฐาน" ขั้นที่ 4)
// One 1280x720 page with 4 panels + corner info, served on this machine (http://127.0.0.1:${DASH_PORT}/):
//   1 top-left    latest cloud.vast.ai/instances screenshot (vast.png written by vast_shot.mjs, already blurred)
//   2 top-right   nvidia-smi GPU 0/1 (util · memory · power · temp) polled over ssh every POLL_MS (<= 5 s)
//   3 bottom-left train loss · val loss · val_metric from ~/hw/results/train/{train-log,val-log}.csv (incremental over ssh)
//   4 bottom-right eval progress: answered/total · errors · answers per upstream of
//                  ~/hw/results/quality/{baseline_predictions,predictions}.jsonl
//   corner        UTC clock (seconds) · nonce · short sha of latest commit in ~/evidence · current phase (~/hw/PHASE)
// Built-ins only (no npm install needed). Config via env — see README.md.
import http from 'node:http';
import fs from 'node:fs';
import { CFG, runRemote, shq, log } from './lib/common.mjs';

const MAX_CHUNK = 4 * 1024 * 1024; // max bytes fetched per file per poll
const FILES = {
  train: 'results/train/train-log.csv',
  val: 'results/train/val-log.csv',
  baseline: 'results/quality/baseline_predictions.jsonl',
  trained: 'results/quality/predictions.jsonl',
};

// ---------------------------------------------------------------- incremental remote tail
class Tail {
  constructor(name, onLine, onReset) { this.name = name; this.onLine = onLine; this.onReset = onReset; this.reset(); }
  reset() { this.off = 0; this.partial = Buffer.alloc(0); this.exists = false; this.size = -1; this.onReset?.(); }
  apply(size, off, buf) {
    if (size < 0) { if (this.exists || this.off > 0) this.reset(); return; }
    if (size < this.off) { log('tail', `${this.name} shrank (${this.off} -> ${size}), re-reading`); this.reset(); return; }
    this.exists = true; this.size = size;
    if (off !== this.off || !buf.length) return;
    this.off += buf.length;
    const all = this.partial.length ? Buffer.concat([this.partial, buf]) : buf;
    const nl = all.lastIndexOf(0x0a);
    if (nl < 0) { this.partial = all; return; }
    this.partial = all.subarray(nl + 1);
    for (const line of all.subarray(0, nl).toString('utf8').split('\n')) {
      const l = line.replace(/\r$/, '');
      if (l.trim()) this.onLine(l);
    }
  }
}

// ---------------------------------------------------------------- parsed state
const S = {
  startedAt: Date.now(),
  ok: false, lastOkAt: 0, lastTryAt: 0, lastErr: 'not polled yet', pollMs: 0,
  remoteNow: 0, gpus: [], gpuHist: [], gpuErr: '', phase: '', evSha: '', evTime: '', manifestTotal: null,
};

function csvTable(defCols) {
  const t = { cols: null, rows: [], badLines: 0 };
  t.reset = () => { t.cols = null; t.rows = []; t.badLines = 0; };
  t.line = (l) => {
    const parts = l.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    if (!t.cols) {
      if (parts.some((p) => /loss|metric|step/i.test(p)) && parts.every((p) => isNaN(Number(p)) || p === '')) { t.cols = parts; return; }
      t.cols = defCols;
    }
    const o = {}; t.cols.forEach((c, i) => { o[c] = parts[i]; });
    t.rows.push(o);
  };
  return t;
}
const train = csvTable(['tag', 'ts_utc', 'step', 'epoch', 'train_loss', 'lr', 'gpu_mem_mb']);
const val = csvTable(['tag', 'ts_utc', 'epoch', 'step', 'val_loss', 'val_metric']);

function predAgg() {
  const a = {};
  a.reset = () => { a.lines = 0; a.ids = new Set(); a.dups = 0; a.errors = 0; a.badJson = 0; a.ups = new Map(); a.lastRecv = ''; a.recv = []; };
  a.line = (l) => {
    let o; try { o = JSON.parse(l); } catch { a.badJson++; return; }
    a.lines++;
    if (o.id != null) { if (a.ids.has(o.id)) a.dups++; else a.ids.add(o.id); }
    const isErr = (o.error != null && o.error !== '') || (o.status != null && Number(o.status) !== 200) || o.answer === null;
    if (isErr) a.errors++;
    const up = o.x_upstream == null || o.x_upstream === '' ? '(none)' : String(o.x_upstream);
    a.ups.set(up, (a.ups.get(up) || 0) + 1);
    if (o.t_recv) { a.lastRecv = o.t_recv; const t = Date.parse(o.t_recv); if (!isNaN(t)) a.recv.push(t); if (a.recv.length > 5000) a.recv.splice(0, a.recv.length - 5000); }
  };
  a.reset();
  return a;
}
const preds = { baseline: predAgg(), trained: predAgg() };

const tails = {
  train: new Tail('train-log.csv', train.line, train.reset),
  val: new Tail('val-log.csv', val.line, val.reset),
  baseline: new Tail('baseline_predictions.jsonl', preds.baseline.line, preds.baseline.reset),
  trained: new Tail('predictions.jsonl', preds.trained.line, preds.trained.reset),
};

// ---------------------------------------------------------------- one probe script per poll
function probeScript() {
  const lines = [
    'set +e',
    `HW=${shq(CFG.remoteHw)}; EV=${shq(CFG.remoteEvidence)}`,
    'printf "@@NOW %s\\n" "$(date -u +%s)"',
    'echo "@@GPU"',
    'if command -v nvidia-smi >/dev/null 2>&1; then nvidia-smi --query-gpu=index,name,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu --format=csv,noheader,nounits 2>&1 | head -16 | sed "s/^/G /"; else echo "G ERR nvidia-smi not found"; fi',
    'printf "@@PHASE %s\\n" "$(head -c 64 "$HW/PHASE" 2>/dev/null | tr -d "\\r\\n")"',
    'printf "@@SHA %s\\n" "$(git -C "$EV" log -1 --format="%h %cI" 2>/dev/null)"',
    `M=""; for f in ${CFG.evalManifest ? shq(CFG.evalManifest) : ''} "$HW/results/quality/manifest.csv" "$HW/hidden_eval/manifest.csv" "$HOME/hidden_eval/manifest.csv"; do [ -f "$f" ] && { M="$f"; break; }; done`,
    'if [ -n "$M" ]; then printf "@@MANIFEST %s\\n" "$(awk \'NR==1 && tolower($0) ~ /^"?id/ {next} NF{n++} END{print n+0}\' "$M")"; else echo "@@MANIFEST -1"; fi',
    `emit() { p="$HW/$2"; if [ -f "$p" ]; then s=$(stat -c %s "$p" 2>/dev/null || wc -c < "$p"); else s=-1; fi; n=0;
  if [ "$s" -gt "$3" ]; then n=$((s-$3)); [ "$n" -gt ${MAX_CHUNK} ] && n=${MAX_CHUNK}; fi
  printf "@@FILE %s %s %s " "$1" "$s" "$3"; if [ "$n" -gt 0 ]; then tail -c +$(($3+1)) "$p" | head -c "$n" | base64 | tr -d "\\n"; fi; echo; }`,
  ];
  for (const [k, rel] of Object.entries(FILES)) lines.push(`emit ${k} ${shq(rel)} ${tails[k].off}`);
  lines.push('echo "@@END"');
  return lines.join('\n') + '\n';
}

function parseProbe(out) {
  const gpus = []; let gpuErr = '';
  let sawEnd = false;
  for (const line of out.split('\n')) {
    if (line.startsWith('@@NOW ')) S.remoteNow = Number(line.slice(6)) * 1000 || 0;
    else if (line.startsWith('G ')) {
      const p = line.slice(2).split(',').map((s) => s.trim());
      if (p.length >= 5 && !isNaN(Number(p[0]))) {
        const num = (x) => (x == null || x === '' || /N\/A|Not Supported/i.test(x) ? null : Number(x));
        gpus.push({ index: Number(p[0]), name: p[1], util: num(p[2]), memUsed: num(p[3]), memTotal: num(p[4]), power: num(p[5]), temp: num(p[6]) });
      } else gpuErr = (gpuErr ? gpuErr + ' ' : '') + line.slice(2).trim();
    } else if (line.startsWith('@@PHASE')) S.phase = line.slice(8).trim();
    else if (line.startsWith('@@SHA')) { const [h, t] = line.slice(6).trim().split(/\s+/); S.evSha = h || ''; S.evTime = t || ''; }
    else if (line.startsWith('@@MANIFEST ')) { const n = Number(line.slice(11)); S.manifestTotal = n >= 0 ? n : null; }
    else if (line.startsWith('@@FILE ')) {
      const [, name, size, off, b64 = ''] = line.split(' ');
      tails[name]?.apply(Number(size), Number(off), Buffer.from(b64, 'base64'));
    } else if (line === '@@END') sawEnd = true;
  }
  S.gpus = gpus.sort((a, b) => a.index - b.index); S.gpuErr = gpus.length ? '' : gpuErr || 'no GPU rows';
  if (gpus.length) { S.gpuHist.push([Date.now(), gpus[0]?.util ?? null, gpus[1]?.util ?? null]); while (S.gpuHist.length && S.gpuHist[0][0] < Date.now() - 300000) S.gpuHist.shift(); }
  return sawEnd;
}

let polling = false;
async function poll() {
  if (polling) return;
  polling = true;
  const t0 = Date.now(); S.lastTryAt = t0;
  try {
    const r = await runRemote(probeScript(), { timeoutMs: 15000 });
    const complete = parseProbe(r.stdout.toString('utf8'));
    if (complete) { S.ok = true; S.lastOkAt = Date.now(); S.lastErr = ''; }
    else { S.ok = false; S.lastErr = (r.stderr || `exit ${r.code}`).trim().split('\n').slice(-2).join(' ').slice(0, 200); }
  } catch (e) { S.ok = false; S.lastErr = String(e).slice(0, 200); }
  S.pollMs = Date.now() - t0;
  polling = false;
}

// ---------------------------------------------------------------- API payload
const num = (x) => { const n = Number(x); return x === '' || x == null || !isFinite(n) ? null : n; };

function trainSeries() {
  const pts = [];
  for (const r of train.rows) { const s = num(r.step), l = num(r.train_loss); if (s != null && l != null) pts.push([s, l]); }
  // EMA over full resolution, then bucket-average to <= 480 points for drawing
  const ema = []; let e = null; const alpha = pts.length > 200 ? 0.05 : 0.2;
  for (const [s, l] of pts) { e = e == null ? l : alpha * l + (1 - alpha) * e; ema.push([s, e]); }
  const down = (arr, n = 480) => {
    if (arr.length <= n) return arr;
    const out = []; const k = arr.length / n;
    for (let i = 0; i < n; i++) {
      const a = Math.floor(i * k), b = Math.max(a + 1, Math.floor((i + 1) * k));
      let sx = 0, sy = 0; for (let j = a; j < b; j++) { sx += arr[j][0]; sy += arr[j][1]; }
      out.push([sx / (b - a), sy / (b - a)]);
    }
    out[out.length - 1] = arr[arr.length - 1];
    return out;
  };
  const last = train.rows.length ? train.rows[train.rows.length - 1] : null;
  return {
    n: train.rows.length, pts: down(pts), ema: down(ema),
    last: last && { step: num(last.step), epoch: num(last.epoch), loss: num(last.train_loss), lr: num(last.lr), mem: num(last.gpu_mem_mb), ts: last.ts_utc },
  };
}

function predSummary(a, nowMs) {
  const since = nowMs - 60000; let lastMin = 0;
  for (let i = a.recv.length - 1; i >= 0 && a.recv[i] >= since; i--) lastMin++;
  return {
    lines: a.lines, answered: a.ids.size || a.lines, dups: a.dups, errors: a.errors, badJson: a.badJson,
    upstreams: [...a.ups.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1)), lastRecv: a.lastRecv, perMin: lastMin,
  };
}

function vastInfo() {
  try { const st = fs.statSync(CFG.vastPng); return { exists: true, mtime: st.mtimeMs }; } catch { return { exists: false, mtime: 0 }; }
}

function payload() {
  const now = Date.now();
  return {
    now, nonce: CFG.nonce, tag: CFG.tag,
    remote: CFG.sshHost ? `${CFG.sshUser}@${CFG.sshHost}:${CFG.sshPort}` : 'local',
    ok: S.ok, ageMs: S.lastOkAt ? now - S.lastOkAt : null, err: S.lastErr, pollMs: S.pollMs, pollEveryMs: CFG.pollMs,
    remoteNow: S.remoteNow, gpus: S.gpus, gpuHist: S.gpuHist, gpuErr: S.gpuErr, phase: S.phase, evSha: S.evSha, evTime: S.evTime,
    train: trainSeries(),
    val: val.rows.map((r) => ({ epoch: num(r.epoch), step: num(r.step), loss: num(r.val_loss), metric: num(r.val_metric) })),
    files: Object.fromEntries(Object.entries(tails).map(([k, t]) => [k, { exists: t.exists, bytes: t.size }])),
    eval: {
      total: CFG.evalTotal || S.manifestTotal,
      baseline: predSummary(preds.baseline, S.remoteNow || now),
      trained: predSummary(preds.trained, S.remoteNow || now),
    },
    vast: vastInfo(),
  };
}

// ---------------------------------------------------------------- page
const PAGE = /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>ShopSnap · Live Training Dashboard</title>
<style>
:root{--bg:#101010;--panel:#191919;--line:#2c2c2c;--grid:#2a2a2a;--t1:#efefef;--t2:#9c9c9c;
 --s1:#338ced;--s2:#e76624;--s3:#00a888;--good:#0aac23;--warn:#fbb315;--crit:#dc3c3d;}
*{box-sizing:border-box}
html,body{margin:0;width:1280px;height:720px;overflow:hidden;background:var(--bg);color:var(--t1);
 font:13px/1.3 "DejaVu Sans","Liberation Sans",Arial,sans-serif}
.mono{font-family:"DejaVu Sans Mono","Liberation Mono",Menlo,monospace}
header{height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid var(--line)}
header .title{font-size:17px;font-weight:700}
header .sub{color:var(--t2);font-size:12px;margin-top:2px}
#corner{text-align:right}
#clock{font-size:20px;font-weight:700;letter-spacing:.5px}
#cornerInfo{font-size:12.5px;color:var(--t2)}
#cornerInfo b{color:var(--t1);font-weight:600}
.pill{display:inline-block;padding:0 7px;border-radius:9px;border:1px solid var(--t2);color:var(--t1);font-weight:700}
.pill.train{border-color:var(--s1)} .pill.eval{border-color:var(--s3)}
main{display:grid;grid-template-columns:640px 640px;grid-template-rows:334px 334px;gap:0;height:668px}
section{border-right:1px solid var(--line);border-bottom:1px solid var(--line);padding:8px 10px;position:relative;overflow:hidden;background:var(--panel)}
section h2{margin:0 0 6px;font-size:13px;font-weight:700;display:flex;justify-content:space-between;color:var(--t1)}
section h2 span{font-weight:400;color:var(--t2);font-size:12px}
.status{display:inline-flex;align-items:center;gap:5px}
.dot{width:9px;height:9px;border-radius:50%;display:inline-block}
.ok .dot{background:var(--good)} .stale .dot{background:var(--warn)} .bad .dot{background:var(--crit)}
#vastBox{position:absolute;left:10px;right:10px;top:30px;bottom:24px;background:#000;display:flex;align-items:center;justify-content:center}
#vastImg{max-width:100%;max-height:100%;object-fit:contain}
#vastMissing{color:var(--t2)}
.caption{position:absolute;left:10px;right:10px;bottom:5px;font-size:11.5px;color:var(--t2)}
.gpu{border:1px solid var(--line);border-radius:6px;padding:5px 9px;margin-bottom:6px}
.gpu .name{font-weight:700;font-size:13px;display:flex;justify-content:space-between}
.gpu .name span{font-weight:400;color:var(--t2)}
.row{display:flex;align-items:center;gap:8px;margin-top:3px}
.row .lbl{width:46px;color:var(--t2)}
.bar{flex:1;height:14px;background:#262626;border-radius:4px;overflow:hidden}
.bar > i{display:block;height:100%;background:var(--s1);border-radius:0 4px 4px 0}
.row .val{width:200px;text-align:right}
.big{font-size:22px;font-weight:700}
.stats{display:flex;gap:9px;flex-wrap:nowrap;white-space:nowrap;font-size:11.5px;color:var(--t2);margin-bottom:4px}
.stats b{color:var(--t1)}
.charts{display:flex;gap:8px}
.chart{flex:none}
.legend{font-size:11.5px;color:var(--t2);display:flex;gap:10px;height:16px}
.sw{display:inline-block;width:12px;height:3px;vertical-align:middle;margin-right:4px;border-radius:2px}
svg text{fill:var(--t2);font-size:10.5px;font-family:"DejaVu Sans Mono",monospace}
.ev{border:1px solid var(--line);border-radius:6px;padding:7px 9px;margin-bottom:8px}
.ev .head{display:flex;justify-content:space-between;align-items:baseline}
.ev .head b{font-size:13px}
.ev .bar{height:14px;margin:5px 0}
.ev .bar > i{background:var(--s3)}
.ups{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px}
.ups span{color:var(--t2)}
.err0{color:var(--t1)} .errN{color:var(--crit);font-weight:700}
.muted{color:var(--t2)}
</style></head><body>
<header>
 <div><div class="title">ShopSnap · Live Training Dashboard</div>
  <div class="sub mono" id="sub">Qwen/Qwen3-VL-2B-Instruct LoRA · DDP 2 GPU · remote …</div></div>
 <div id="corner" class="mono"><div id="clock">----</div>
  <div id="cornerInfo">nonce <b id="cNonce"></b> · evidence <b id="cSha">-------</b> · phase <span class="pill" id="cPhase">?</span></div></div>
</header>
<main>
 <section id="p1"><h2>1 · Vast.ai Instances <span>cloud.vast.ai/instances (private data blurred)</span></h2>
  <div id="vastBox"><img id="vastImg" alt="" style="display:none"><div id="vastMissing">waiting for vast_shot.mjs → vast.png</div></div>
  <div class="caption mono" id="vastCap">—</div></section>
 <section id="p2"><h2>2 · nvidia-smi (rented machine via ssh) <span class="status" id="sshStatus"><i class="dot"></i><em>…</em></span></h2>
  <div id="gpus"></div>
  <div class="legend" id="utilLegend"><span><i class="sw" style="background:var(--s1)"></i>GPU 0 util %</span><span><i class="sw" style="background:var(--s2)"></i>GPU 1 util %</span><span>last 5 min</span></div>
  <svg id="utilSvg" width="618" height="58"></svg>
  <div class="caption mono" id="gpuCap">—</div></section>
 <section id="p3"><h2>3 · Training (train-log.csv · val-log.csv) <span id="trainCap">—</span></h2>
  <div class="stats mono" id="trainStats"></div>
  <div class="charts">
   <div class="chart"><div class="legend"><span><i class="sw" style="background:var(--s1)"></i>train loss (EMA; raw faded)</span><span><i class="sw" style="background:var(--s2)"></i>val loss</span></div><svg id="lossSvg" width="372" height="226"></svg></div>
   <div class="chart"><div class="legend"><span><i class="sw" style="background:var(--s3)"></i>val_metric (validation)</span></div><svg id="metricSvg" width="236" height="226"></svg></div>
  </div></section>
 <section id="p4"><h2>4 · Eval progress (hidden eval via NGINX) <span id="evalCap">—</span></h2>
  <div id="evals"></div><div class="caption mono" id="evalFoot">—</div></section>
</main>
<script>
const $ = (id) => document.getElementById(id);
const fmt = (x, d = 4) => x == null ? '—' : (Math.abs(x) >= 1000 ? x.toFixed(0) : Math.abs(x) < 0.001 && x !== 0 ? x.toExponential(2) : x.toFixed(d));
const utc = (ms) => new Date(ms).toISOString().slice(11, 19);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let D = null, vastM = 0;
window.__dashReady = false;

function tickClock() {
  $('clock').textContent = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}
setInterval(tickClock, 200); tickClock();

function niceTicks(lo, hi, n = 4) {
  if (!(hi > lo)) { hi = lo + 1; }
  const span = hi - lo, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || 10 * mag;
  const t = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-12; v += step) t.push(+v.toFixed(10));
  return t;
}
function drawChart(svg, series, opt = {}) {
  const W = +svg.getAttribute('width'), H = +svg.getAttribute('height');
  const L = 46, R = 8, T = 8, B = opt.noX ? 4 : 22;
  let xs = [], ys = [];
  for (const s of series) for (const [x, y] of s.pts) { if (x != null && y != null) { xs.push(x); ys.push(y); } }
  if (!xs.length) { svg.innerHTML = '<text x="' + (W/2) + '" y="' + (H/2) + '" text-anchor="middle">no rows yet</text>'; return; }
  let x0 = opt.x0 != null ? opt.x0 : Math.min(...xs), x1 = opt.x1 != null ? opt.x1 : Math.max(...xs); if (x1 === x0) x1 = x0 + 1;
  let y0 = opt.y0 != null ? opt.y0 : Math.min(...ys), y1 = opt.y1 != null ? opt.y1 : Math.max(...ys);
  if (opt.y0 == null) { const pad = (y1 - y0) * 0.08 || Math.abs(y1) * 0.1 || 0.1; y0 -= pad; y1 += pad; if (opt.floor0 && y0 < 0) y0 = 0; }
  const sx = (x) => L + (x - x0) / (x1 - x0) * (W - L - R), sy = (y) => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  let h = '';
  for (const t of niceTicks(y0, y1, opt.noX ? 2 : 4)) h += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + sy(t) + '" y2="' + sy(t) + '" stroke="#2a2a2a"/><text x="' + (L - 4) + '" y="' + (sy(t) + 3.5) + '" text-anchor="end">' + (+t.toPrecision(3)) + '</text>';
  if (!opt.noX) for (const t of niceTicks(x0, x1, 4)) h += '<text x="' + sx(t) + '" y="' + (H - 6) + '" text-anchor="middle">' + (+t.toPrecision(4)) + '</text>';
  h += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" stroke="#444"/>';
  for (const s of series) {
    const p = s.pts.filter(([x, y]) => x != null && y != null);
    if (!p.length) continue;
    if (s.line !== false && p.length > 1) h += '<path d="' + p.map(([x, y], i) => (i ? 'L' : 'M') + sx(x).toFixed(1) + ' ' + sy(y).toFixed(1)).join('') + '" fill="none" stroke="' + s.color + '" stroke-width="' + (s.w || 2) + '" stroke-opacity="' + (s.op || 1) + '" stroke-linejoin="round"/>';
    if (s.dots) for (const [x, y] of p) h += '<circle cx="' + sx(x) + '" cy="' + sy(y) + '" r="4" fill="' + s.color + '" stroke="#191919" stroke-width="2"/>';
  }
  if (!opt.noX) h += '<text x="' + (W - R) + '" y="' + (T + 10) + '" text-anchor="end">x = step</text>';
  svg.innerHTML = h;
}

function render() {
  if (!D) return;
  $('cNonce').textContent = D.nonce;
  $('cSha').textContent = D.evSha || '-------';
  const ph = $('cPhase'); ph.textContent = D.phase || '?'; ph.className = 'pill ' + (D.phase || '');
  $('sub').textContent = D.tag + ' · Qwen/Qwen3-VL-2B-Instruct LoRA · DDP 2 GPU · remote ' + D.remote;

  // panel 1
  if (D.vast.exists) {
    if (D.vast.mtime !== vastM) { vastM = D.vast.mtime; const img = $('vastImg'); img.src = '/vast.png?m=' + vastM; img.style.display = ''; $('vastMissing').style.display = 'none'; }
    const age = Math.round((D.now - D.vast.mtime) / 1000);
    $('vastCap').textContent = 'captured ' + utc(D.vast.mtime) + ' UTC · age ' + age + ' s' + (age > 120 ? '  (STALE — is vast_shot.mjs running?)' : '');
  } else $('vastCap').textContent = 'no screenshot yet';

  // panel 2
  const st = $('sshStatus'); const age = D.ageMs == null ? null : Math.round(D.ageMs / 1000);
  st.className = 'status ' + (D.ok && age != null && age <= 5 ? 'ok' : age != null && age <= 15 ? 'stale' : 'bad');
  st.querySelector('em').textContent = age == null ? 'no data · ' + (D.err || '') : (D.ok ? 'live' : 'retrying') + ' · ' + age + ' s ago';
  let g = '';
  for (const x of D.gpus) {
    const memPct = x.memTotal ? 100 * x.memUsed / x.memTotal : 0;
    g += '<div class="gpu"><div class="name"><b>GPU ' + x.index + ' · ' + esc(x.name) + '</b><span class="mono">' + (x.power == null ? '—' : x.power.toFixed(0)) + ' W · ' + (x.temp == null ? '—' : x.temp) + ' °C</span></div>' +
      '<div class="row"><span class="lbl">util</span><div class="bar"><i style="width:' + (x.util || 0) + '%"></i></div><span class="val mono"><span class="big">' + (x.util == null ? '—' : x.util) + '</span> %</span></div>' +
      '<div class="row"><span class="lbl">mem</span><div class="bar"><i style="width:' + memPct.toFixed(1) + '%"></i></div><span class="val mono">' + (x.memUsed ?? '—').toLocaleString('en-US') + ' / ' + (x.memTotal ?? '—').toLocaleString('en-US') + ' MiB</span></div></div>';
  }
  if (!D.gpus.length) g = '<div class="muted mono">' + esc(D.gpuErr || 'waiting for nvidia-smi…') + '</div>';
  $('gpus').innerHTML = g;
  const H = D.gpuHist || [], t0h = D.now - 300000;
  drawChart($('utilSvg'), [0, 1].map((i) => ({ pts: H.map((h) => [(h[0] - t0h) / 1000, h[1 + i]]), color: i ? '#e76624' : '#338ced', w: 2 })), { y0: 0, y1: 100, x0: 0, x1: 300, noX: true });
  $('gpuCap').textContent = 'nvidia-smi every ' + (D.pollEveryMs / 1000) + ' s · probe ' + D.pollMs + ' ms' + (D.remoteNow ? ' · remote clock ' + utc(D.remoteNow) + ' UTC' : '') + (D.err ? ' · ' + D.err : '');

  // panel 3
  const T = D.train, V = D.val, lv = V.length ? V[V.length - 1] : null, l = T.last;
  $('trainCap').textContent = T.n + ' train rows · ' + V.length + ' val rows' + (l && l.ts ? ' · last ' + String(l.ts).replace('T', ' ').slice(11, 19) : '');
  $('trainStats').innerHTML = l ? 'step <b>' + l.step + '</b> epoch <b>' + fmt(l.epoch, 2) + '</b> train_loss <b>' + fmt(l.loss) + '</b> lr <b>' + (l.lr == null ? '—' : l.lr.toExponential(2)) + '</b>' +
    ' val_loss <b>' + fmt(lv && lv.loss) + '</b> val_metric <b>' + fmt(lv && lv.metric) + '</b>' + '' :
    (D.files.train.exists ? 'train-log.csv has no data rows yet' : 'waiting for ~/hw/results/train/train-log.csv');
  drawChart($('lossSvg'), [
    { pts: T.pts, color: '#338ced', w: 1, op: 0.35 },
    { pts: T.ema, color: '#338ced', w: 2 },
    { pts: V.map((r) => [r.step, r.loss]), color: '#e76624', w: 2, dots: true },
  ], { floor0: true });
  const mvals = V.map((r) => r.metric).filter((v) => v != null);
  const in01 = mvals.length && mvals.every((v) => v >= 0 && v <= 1);
  drawChart($('metricSvg'), [{ pts: V.map((r) => [r.step, r.metric]), color: '#00a888', w: 2, dots: true }], in01 ? { y0: 0, y1: 1 } : {});

  // panel 4
  const tot = D.eval.total;
  let e = '';
  for (const [k, lab] of [['baseline', 'Baseline (base model, no adapter) · baseline_predictions.jsonl'], ['trained', 'Trained (LoRA adapter) · predictions.jsonl']]) {
    const a = D.eval[k]; const f = D.files[k];
    const pct = tot ? Math.min(100, 100 * a.answered / tot) : 0;
    e += '<div class="ev"><div class="head"><b>' + lab + '</b><span class="mono">' + (f.exists ? a.perMin + '/min' : 'not started') + '</span></div>' +
      '<div class="row" style="margin-top:2px"><span class="mono"><span class="big">' + a.answered + '</span> / ' + (tot ?? '?') + '</span><div class="bar"><i style="width:' + pct.toFixed(1) + '%"></i></div><span class="mono" style="width:64px;text-align:right">' + (tot ? pct.toFixed(1) + '%' : '') + '</span></div>' +
      '<div class="ups mono"><span>errors</span><b class="' + (a.errors ? 'errN' : 'err0') + '">' + a.errors + '</b>' + (a.dups ? '<span>dup ids</span><b class="errN">' + a.dups + '</b>' : '') + (a.badJson ? '<span>bad json</span><b class="errN">' + a.badJson + '</b>' : '') +
      '<span>· per upstream:</span>' + (a.upstreams.length ? a.upstreams.map(([u, n]) => '<span>' + esc(u) + '</span><b>' + n + '</b>').join('') : '<span>—</span>') + '</div></div>';
  }
  $('evals').innerHTML = e;
  $('evalCap').textContent = tot ? 'total ' + tot + ' (manifest.csv)' : 'manifest.csv not found';
  $('evalFoot').textContent = 'last answer ' + (D.eval.trained.lastRecv || D.eval.baseline.lastRecv || '—') + ' · source ~/hw/results/quality/';
  window.__dashReady = true;
}

async function refresh() {
  try { const r = await fetch('/api/state', { cache: 'no-store' }); D = await r.json(); render(); window.__dashData = D; }
  catch (e) { $('sshStatus').className = 'status bad'; $('sshStatus').querySelector('em').textContent = 'dashboard server unreachable'; }
}
refresh(); setInterval(refresh, 1000);
</script></body></html>`;

// ---------------------------------------------------------------- http
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); return res.end(PAGE);
  }
  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(payload()));
  }
  if (url.pathname === '/vast.png') {
    fs.readFile(CFG.vastPng, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('no vast.png'); }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); res.end(buf);
    });
    return;
  }
  if (url.pathname === '/healthz') {
    res.writeHead(S.ok ? 200 : 503, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: S.ok, lastErr: S.lastErr, phase: S.phase }));
  }
  res.writeHead(404); res.end('not found');
});

server.listen(CFG.dashPort, '127.0.0.1', () => {
  log('dashboard', `http://127.0.0.1:${CFG.dashPort}/  remote=${CFG.sshHost ? `${CFG.sshUser}@${CFG.sshHost}:${CFG.sshPort}` : 'LOCAL (SSH_HOST empty)'}  hw=${CFG.remoteHw}  evidence=${CFG.remoteEvidence}  poll=${CFG.pollMs}ms  vast.png=${CFG.vastPng}`);
});
poll();
setInterval(poll, CFG.pollMs);
let lastLogged = '';
setInterval(() => { const m = S.ok ? '' : S.lastErr; if (m !== lastLogged) { if (m) log('poll', 'error:', m); else log('poll', 'ok'); lastLogged = m; } }, 5000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); process.exit(0); });
