{
const $ = id => document.getElementById(id), stage = $('stage'), cv = $('c'), ctx = cv.getContext('2d');
const M = 9, EDGE = 5, HOLE = 8.5;               // paper strip at the spiral, tear line inside it, hole step (mm)
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const PENS = ['#1f1b16', '#c92f24', '#1f5fc4', '#1d8a4a'], MARKS = ['#ffe14d', '#ff9ec4', '#9be27a', '#8fd6ff'];
const SIZES = { pen: [.7, 1.4, 2.8], marker: [4, 7, 12] };

/* ---------- state ---------- */
// spine: -1 = binding on the right (Hebrew), 1 = on the left. sheets: torn pages, last one on top.
// A sheet's x,y is the centre of the page content on the desk; ink is kept in page coordinates.
// order = pages still in the notebook, front to back; a page that was put back can stand anywhere.
let S = { cur: 0, spine: -1, order: [], sheets: [], ink: {}, tore: false };
let src = SAMPLE, file = null, fileName = '', gen = 0;
let sizes = [], bits = {}, past = [], sel = null;
let view = { x: 0, y: 0, z: 1 }, vw = 0, vh = 0, dpr = 1;
let tool = 'hand', col = { pen: 1, marker: 0 }, wid = { pen: 1, marker: 1 };
let flip = null, rip = null, busy = false, live = null;   // page being turned, page being torn, stroke being drawn

const size = i => sizes[i] || sizes.find(Boolean) || { w: 210, h: 297 };
const step = (i, d) => S.order[S.order.indexOf(i) + d] ?? -1;
const pagePose = (i, side) => {
  const p = size(i);
  return { x: side * (M + p.w / 2), y: p.h / 2, r: 0 };
};
// In the open spread the current page sits beside the spiral; every other page
// of the notebook lies on the facing side until it is turned or torn.
const bookPose = i => pagePose(i, i === S.cur ? S.spine : -S.spine);
const rot = (x, y, r) => [x * Math.cos(r) - y * Math.sin(r), x * Math.sin(r) + y * Math.cos(r)];
const snap = () => ({ ...S, sheets: S.sheets.map(s => ({ ...s })), ink: { ...S.ink } });
const mark = (was = snap()) => { past.push(was); if (past.length > 80) past.shift(); };
const changed = () => { ui(); dirty(); save(); };

/* ---------- leafing / tear helpers ---------- */
const fwd = () => S.spine < 0 ? 1 : -1;
const bwd = () => S.spine < 0 ? -1 : 1;

const leafQueue = [];
let leafRunning = false;
function queueLeaf(d) {
  if (S.order.length < 2) return;
  if (leafQueue.length > 20) return;
  leafQueue.push(d);
  runLeaf();
}
async function runLeaf() {
  if (leafRunning) return;
  leafRunning = true;
  try {
    while (leafQueue.length) {
      const d = leafQueue.shift();
      if (busy || flip || rip) { leafQueue.unshift(d); await new Promise(r => setTimeout(r, 30)); continue; }
      const to = step(S.cur, d);
      if (to < 0) continue;
      busy = true;
      flip = d > 0 ? { i: S.cur, under: to, t: 0 } : { i: to, under: S.cur, t: 1 };
      await endFlip(d, true, true);
    }
  } finally { leafRunning = false; }
}

function jumpToPage(pageIdx) {
  if (pageIdx < 0 || pageIdx >= src.n) return;
  if (busy || flip || rip) return;
  if (S.order.indexOf(pageIdx) >= 0) {
    if (pageIdx === S.cur) return;
    mark();
    S.cur = pageIdx;
    sel = null;
    focusBook();
    changed();
  } else {
    const sh = S.sheets.find(s => s.i === pageIdx);
    if (sh) { sel = pageIdx; focus(sh, pageIdx); changed(); }
  }
}

let lastPointerWorld = { x: 0, y: 0 };
async function tearPage(target, cursorPos) {
  if (busy || flip || rip || target < 0) return;
  busy = true; const g = gen;
  if (!sizes[target]) { sizes[target] = await src.size(target).catch(() => size(target)); if (g !== gen) { busy = false; return; } }
  rip = { i: target, p: 0, dir: 1 };
  await tween(420, t => { if (rip) rip.p = t; });
  if (!rip) { busy = false; return; }
  const s = pull(ripPose());
  const a = { ...s }, p = size(s.i);
  const rest = cursorPos || { x: S.spine * (M + p.w / 2 + 40), y: p.h / 2 };
  await tween(380, t => {
    s.x = lerp(a.x, rest.x, t);
    s.y = lerp(a.y, rest.y, t);
    s.r = lerp(a.r, 0, t);
    s.lift = 1 - t;
  });
  busy = false; changed();
  focus(s, target);
}
function tearLeft() {
  if (S.cur < 0) return;
  const target = S.spine === -1 ? S.cur : step(S.cur, -1);
  if (target >= 0) tearPage(target, lastPointerWorld);
}
function tearRight() {
  if (S.cur < 0) return;
  const target = S.spine === 1 ? S.cur : step(S.cur, -1);
  if (target >= 0) tearPage(target, lastPointerWorld);
}

/* ---------- page jump ---------- */
function makeSpinner(input, min, maxFn, onChange) {
  let drag = null, lpTimer = null, lastTap = 0;
  const getMax = () => typeof maxFn === 'function' ? maxFn() : maxFn;

  input.readOnly = true;
  input.inputMode = 'none';

  input.addEventListener('pointerdown', e => {
    if (e.button > 0 || input.disabled) return;
    drag = {
      id: e.pointerId,
      startY: e.clientY,
      startVal: parseFloat(input.value) || min,
      moved: false,
      value: parseFloat(input.value) || min
    };
    try { input.setPointerCapture(e.pointerId); } catch {}
    clearTimeout(lpTimer);
    lpTimer = setTimeout(() => {
      if (drag && !drag.moved) { enterEdit(); drag = null; }
    }, 500);
  });

  input.addEventListener('pointermove', e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dy) < 10) return;
    drag.moved = true;
    clearTimeout(lpTimer);
    const steps = Math.round(dy / 30);
    const max = getMax();
    let v = clamp(drag.startVal - steps, min, max);
    if (v !== drag.value) { drag.value = v; input.value = v; }
  });

  const endDrag = e => {
    if (!drag || drag.id !== e.pointerId) return;
    clearTimeout(lpTimer);
    const wasMoved = drag.moved, finalVal = drag.value;
    drag = null;
    try { input.releasePointerCapture(e.pointerId); } catch {}
    if (wasMoved) {
      onChange(finalVal);
      ui();   // sync display in case onChange bailed (busy/flip/rip)
    } else {
      const now = performance.now();
      if (now - lastTap < 350) { enterEdit(); lastTap = 0; }
      else lastTap = now;
    }
  };

  input.addEventListener('pointerup', endDrag);
  input.addEventListener('pointercancel', endDrag);

  function enterEdit() {
    input.readOnly = false;
    input.inputMode = 'numeric';
    input.focus();
    input.select();
  }

  input.addEventListener('blur', () => {
    if (!input.readOnly) {
      input.readOnly = true;
      input.inputMode = 'none';
      const v = parseInt(input.value, 10);
      if (!isNaN(v)) {
        const c = clamp(v, min, getMax());
        input.value = c;
        onChange(c);
      }
    }
  });

  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
  });

  let pendingVal = null, wheelTimer = null;
  input.addEventListener('wheel', e => {
    if (input.disabled) return;
    e.preventDefault();
    if (!input.readOnly) return;                     // editing → ignore wheel
    const dir = e.deltaY > 0 ? 1 : -1;               // down = forward (increment)
    if (pendingVal === null) pendingVal = parseInt(input.value, 10) || min;
    pendingVal = clamp(pendingVal + dir, min, getMax());
    input.value = pendingVal;                        // visible immediately, per notch
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      if (pendingVal !== null) {
        const v = pendingVal; pendingVal = null;
        onChange(v);
      }
    }, 200);
  }, { passive: false });
}

let whereBuilt = false;
function buildWhere() {
  if (whereBuilt) return;
  const where = $('where');
  if (!where) return;
  where.innerHTML = 'עמוד <input id="pgNum" type="text" inputmode="none" aria-label="עמוד" style="width:3em;text-align:center"> מתוך <span id="pgTotal"></span><span id="dafWrap" style="display:none"> · דף <input id="dafNum" type="text" inputmode="none" aria-label="דף" style="width:3em;text-align:center"> מתוך <span id="dafTotal"></span></span>';
  whereBuilt = true;

  const pg = $('pgNum'), daf = $('dafNum');
  makeSpinner(pg, 1, () => Math.max(1, src.n), v => { const idx = v - 1; if (idx >= 0 && idx < src.n) jumpToPage(idx); });
  makeSpinner(daf, 1, () => Math.max(1, S.order.length), v => { if (v >= 1 && v <= S.order.length) jumpToPage(S.order[v - 1]); });
}
  
/* ---------- small helpers ---------- */
let asked = false;
const dirty = () => { if (!asked) { asked = true; requestAnimationFrame(() => { asked = false; draw(); }); } };
const tween = (ms, fn) => new Promise(done => {
  if (calm) ms = 0;
  const t0 = performance.now(), tick = () => {
    const t = ms ? clamp((performance.now() - t0) / ms, 0, 1) : 1;
    fn(1 - (1 - t) ** 3); dirty(); t < 1 ? requestAnimationFrame(tick) : done();
  }; tick();
});
let toastT; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 4500); };
const buzz = n => { try { navigator.vibrate?.(n); } catch {} };
const ask = (t, p, y) => new Promise(done => {
  $('askT').textContent = t; $('askP').textContent = p; $('askY').textContent = y; let r = false;
  $('askY').onclick = () => { r = true; $('ask').close(); }; $('askN').onclick = () => $('ask').close();
  $('ask').onclose = () => done(r); $('ask').showModal();
});

/* ---------- paper shapes ---------- */
const edges = {};
function edge(i, s) {                             // torn edge, u = distance outside the page content
  const key = i + '/' + s, p = size(i); if (edges[key]?.h === p.h && edges[key].w === p.w) return edges[key];
  let seed = i * 7919 + 13; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const u = [[EDGE + rnd(), 0]], n = Math.floor(p.h / HOLE), y0 = (p.h - (n - 1) * HOLE) / 2;
  for (let k = 0; k < n; k++) {
    const y = y0 + k * HOLE;
    for (let a = -1.3; a <= 1.31; a += .65) u.push([EDGE - 1.9 * Math.cos(a), y + 1.9 * Math.sin(a)]);
    if (k < n - 1) u.push([EDGE + rnd() * 1.6, y + HOLE * .4], [EDGE - .8 + rnd() * 1.8, y + HOLE * .5], [EDGE + rnd() * 1.6, y + HOLE * .62]);
  }
  u.push([EDGE + rnd(), p.h]);
  const X = d => s > 0 ? -d : p.w + d, far = s > 0 ? p.w : 0;
  const sheet = new Path2D(), stub = new Path2D();
  sheet.moveTo(far, 0); u.forEach(([d, y]) => sheet.lineTo(X(d), y)); sheet.lineTo(far, p.h); sheet.closePath();
  stub.moveTo(X(M), 0); u.forEach(([d, y]) => stub.lineTo(X(d), y)); stub.lineTo(X(M), p.h); stub.closePath();
  return edges[key] = { sheet, stub, w: p.w, h: p.h, y0, n, X };
}
const whole = (i, s) => { const p = size(i), q = new Path2D(); q.rect(s > 0 ? -M : 0, 0, p.w + M, p.h); return q; };

/* ---------- drawing ---------- */
function strokePath(s) {
  if (s.path && s.at === s.p.length) return s.path;
  const p = s.p, q = new Path2D(); q.moveTo(p[0], p[1]);
  if (p.length < 4) q.lineTo(p[0] + .01, p[1]);
  for (let k = 2; k < p.length - 2; k += 2) q.quadraticCurveTo(p[k], p[k + 1], (p[k] + p[k + 2]) / 2, (p[k + 1] + p[k + 3]) / 2);
  if (p.length >= 4) q.lineTo(p[p.length - 2], p[p.length - 1]);
  Object.defineProperty(s, 'path', { value: q, configurable: true }); Object.defineProperty(s, 'at', { value: p.length, configurable: true });
  return q;
}
function inkOn(c, i) {
  const list = S.ink[i] || [], all = live?.i === i ? [...list, live.s] : list;
  c.lineCap = c.lineJoin = 'round';
  for (const s of all) { c.globalCompositeOperation = s.m ? 'multiply' : 'source-over'; c.strokeStyle = s.c; c.lineWidth = s.w; c.stroke(strokePath(s)); }
  c.globalCompositeOperation = 'source-over';
}
function paper(c, i, s, torn) {                   // draws page i in its own coordinates
  const p = size(i), e = edge(i, s), shape = torn ? e.sheet : whole(i, s), b = bits[i];
  c.save(); c.fillStyle = '#fff'; c.fill(shape); c.clip(shape);
  if (b?.cv) c.drawImage(b.cv, 0, 0, p.w, p.h);
  else { c.fillStyle = '#ece7dd'; for (let y = p.h * .12; y < p.h * .8; y += p.h * .06) c.fillRect(p.w * .12, y, p.w * .76, p.h * .018); }
  inkOn(c, i);
  if (!torn) { c.fillStyle = '#4a4036'; for (let k = 0; k < e.n; k++) { c.beginPath(); c.arc(e.X(EDGE), e.y0 + k * HOLE, 1.5, 0, 7); c.fill(); } }
  c.restore(); c.strokeStyle = 'rgba(60,45,20,.22)'; c.lineWidth = .3; c.stroke(shape);
}
const put = (c, o, i) => { const p = size(i); c.translate(o.x, o.y); c.rotate(o.r); c.translate(-p.w / 2, -p.h / 2); };
function sheet(c, o, i, s, lift = 0) {
  const e = edge(i, s);
  for (const [d, a] of [[2.2 + lift * 4, .16], [.8 + lift, .2]]) { c.save(); c.translate(d * .5, d); put(c, o, i); c.fillStyle = `rgba(50,30,0,${a})`; c.fill(e.sheet); c.restore(); }
  c.save(); put(c, o, i); paper(c, i, s, true); c.restore();
}
function coverPage(c, p, title) {                 // draws a cover in local page coords
  c.save();
  c.fillStyle = '#a3241b';
  c.fillRect(0, 0, p.w, p.h);
  c.strokeStyle = 'rgba(0,0,0,.12)';
  c.lineWidth = Math.max(.8, p.w * .004);
  c.strokeRect(p.w * .035, p.h * .025, p.w * .93, p.h * .95);
  if (title) {
    const words = title.split(/\s+/).filter(Boolean);
    if (!words.length) words.push('תולשים דפים');
    const maxW = p.w * .78, maxH = p.h * .55;
    let fs = Math.min(p.w, p.h) * .12, lines, lh, th;
    for (; fs > 5; fs *= 0.92) {
      c.font = `700 ${fs}px 'Playpen Sans Hebrew',Assistant,Arial,sans-serif`;
      lines = [];
      let line = '';
      for (const w of words) {
        const test = line ? line + ' ' + w : w;
        if (c.measureText(test).width > maxW && line) { lines.push(line); line = w; }
        else line = test;
      }
      if (line) lines.push(line);
      lh = fs * 1.25; th = lines.length * lh;
      if (th <= maxH && lines.every(l => c.measureText(l).width <= maxW)) break;
    }
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.direction = 'rtl';
    const y0 = p.h / 2 - th / 2 + lh / 2;
    lines.forEach((l, i) => c.fillText(l, p.w / 2, y0 + i * lh));
  }
  c.restore();
}
function ripPose() {                              // the page swings around the point where it is still attached
  const { i, p, dir } = rip, h = size(i).h, o = bookPose(i), py = dir > 0 ? p * h : (1 - p) * h;
  const side = i === S.cur ? S.spine : -S.spine;
  const px = side * (M - EDGE);
  const a = side * dir * p * p * .13, [x, y] = rot(o.x - px, o.y - py, a);
  return { x: px + x, y: py + y + dir * p * p * 5, r: a, py };
}
function turning(c, i, t) {                       // a page bending around the spiral, in vertical strips
  const p = size(i), s = S.spine, L = p.w + M, k = Math.min(view.z * dpr, 2400 / L, 2400 / p.h);
  if (!turning.cv) turning.cv = document.createElement('canvas');
  const o = turning.cv, key = [i, k, gen, bits[i]?.lv, (S.ink[i] || []).length].join();
  if (turning.key !== key) {
    turning.key = key; o.width = Math.ceil(L * k); o.height = Math.ceil(p.h * k);
    const q = o.getContext('2d'); q.setTransform(k, 0, 0, k, s > 0 ? M * k : 0, 0); paper(q, i, s, false);
  }
  const phi = t * Math.PI * .97, N = 48, D = 700, du = L / N; let X = 0, Z = 0;
  c.save(); c.globalAlpha = clamp((1 - t) * 4, 0, 1);
  for (let n = 0; n < N; n++) {
    const th = clamp(phi + 1.1 * Math.sin(phi) * ((n + .5) / N - .5), 0, Math.PI), X1 = X + du * Math.cos(th), Z1 = Z + du * Math.sin(th);
    const f0 = D / (D - Z), f1 = D / (D - Z1), a = s * X * f0, b = s * X1 * f1, f = (f0 + f1) / 2, hh = p.h * f, y = p.h / 2 - hh / 2;
    const px = view.z * dpr, g = v => (Math.round(v * px + view.x * dpr) - view.x * dpr) / px, x = g(Math.min(a, b)), w = g(Math.max(a, b)) - x, sx = (s > 0 ? n : N - 1 - n) * o.width / N;
    X = X1; Z = Z1; if (w <= 0) continue;
    if (th < Math.PI / 2) c.drawImage(o, sx, 0, o.width / N, o.height, x, y, w, hh); else { c.fillStyle = '#f7f4ee'; c.fillRect(x, y, w, hh); }
    c.fillStyle = `rgba(40,30,15,${(.34 * Math.sin(th) ** 2).toFixed(3)})`; c.fillRect(x, y, w, hh);
  }
  c.restore();
}
function book(c) {
  const s = S.spine;
  const cur = S.cur < 0 ? -1 : S.cur;
  const prev = cur < 0 ? -1 : step(cur, -1);
  const next = cur < 0 ? -1 : step(cur, 1);

  const active = flip ? flip.under : rip && rip.i === cur ? next : cur;
  const other = flip ? (flip.d > 0 ? prev : step(flip.i, -1)) : rip && rip.i === prev ? step(prev, -1) : prev;

  const ids = [active, other].filter(i => i >= 0);
  const W = Math.max(M + 1, ...ids.map(i => size(i).w + M));
  const H = Math.max(1, ...ids.map(i => size(i).h));

  c.fillStyle = 'rgba(50,30,0,.22)';
  c.fillRect(-W - 3, 1, 2 * W + 6, H + 5);

  c.fillStyle = '#a3241b';
  c.fillRect(-W - 2, -3, 2 * W + 4, H + 6);

  c.fillStyle = '#c92f24';
  c.fillRect(-W - 1, -3, 2 * W + 2, H + 5);

  const left = active < 0 ? 0 : Math.min(5, S.order.length - S.order.indexOf(active));
  for (let k = left - 1; k > 0; k--) { c.fillStyle = k % 2 ? '#fff' : '#ddd5c5'; c.fillRect(-W - k * .4, 0, 2 * W + k * .8, H + k * .4); }

  const flat = (i, side) => { c.save(); put(c, pagePose(i, side), i); paper(c, i, side, false); c.restore(); };

  const coverSize = size(0);
  if (active >= 0) flat(active, s);
  else if (!flip) { c.save(); put(c, pagePose(0, s), 0); coverPage(c, coverSize, null); c.restore(); }

  if (other >= 0) flat(other, -s);
  else if (!flip) { c.save(); put(c, pagePose(0, -s), 0); coverPage(c, coverSize, fileName || 'תולשים דפים'); c.restore(); }

  const stubSheet = S.sheets.filter(q => q.i < (active < 0 ? src.n : active)).at(-1);
  if (stubSheet) {
    const ss = stubSheet.s;
    c.save(); put(c, pagePose(stubSheet.i, ss), stubSheet.i); c.fillStyle = '#efe9dc';
    const e = edge(stubSheet.i, ss); c.fill(e.stub); c.strokeStyle = 'rgba(60,45,20,.4)'; c.lineWidth = .3; c.stroke(e.stub); c.restore();
  }

  if (rip) {
    const side = rip.i === S.cur ? S.spine : -S.spine;
    const o = ripPose(), e = edge(rip.i, side), h = size(rip.i).h;
    c.save(); c.beginPath(); c.rect(-3000, rip.dir > 0 ? 0 : o.py, 6000, rip.dir > 0 ? o.py : h - o.py); c.clip(); put(c, pagePose(rip.i, side), rip.i); c.fillStyle = '#efe9dc'; c.fill(e.stub); c.restore();
    c.save(); c.beginPath(); c.rect(side > 0 ? .5 : -3000, -3000, 2999.5, 6000); c.clip(); sheet(c, o, rip.i, side, rip.p * .6); c.restore();
  }

  if (flip) {
    const k = flip.t;
    c.fillStyle = `rgba(40,30,15,${(.18 * (1 - k)).toFixed(3)})`;
    c.fillRect(-W, 0, 2 * W, H);
    turning(c, flip.i, k);
  }

  const e = edge(active >= 0 ? active : other >= 0 ? other : (S.sheets.at(-1)?.i ?? 0), s); c.lineCap = 'round';
  for (let k = 0; k < e.n; k++) { const y = e.y0 + k * HOLE, a = s * (M - EDGE), b = -s * 3.5;
    for (const [w, q, d] of [[2, '#2b2621', 0], [.7, '#b9b0a4', -.4]]) { c.strokeStyle = q; c.lineWidth = w; c.beginPath(); c.moveTo(a, y + d); c.quadraticCurveTo((a + b) / 2, y - 3 + d, b, y + d); c.stroke(); } }
}

function draw() {
  const css = getComputedStyle(document.body).backgroundColor, { x, y, z } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.fillStyle = css || '#eab530'; ctx.fillRect(0, 0, vw, vh);
  let g = 20 * z; while (g < 22) g *= 2; ctx.fillStyle = 'rgba(60,35,0,.16)';
  for (let a = ((x % g) + g) % g; a < vw; a += g) for (let b = ((y % g) + g) % g; b < vh; b += g) ctx.fillRect(a - 1, b - 1, 2, 2);
  ctx.setTransform(z * dpr, 0, 0, z * dpr, x * dpr, y * dpr);
  book(ctx);
  for (const s of S.sheets) sheet(ctx, s, s.i, s.s, s.lift || 0);
  const o = !drag && !pinch && tool === 'hand' && S.sheets.find(s => s.i === sel), b = $('back'); b.hidden = !o;
  if (o) {
    ctx.save(); put(ctx, o, o.i); ctx.strokeStyle = '#1f1b16'; ctx.lineWidth = 2 / z; ctx.stroke(edge(o.i, o.s).sheet); ctx.restore();

    let badge = b.querySelector('#pgBadge');
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'pgBadge';
      badge.style.cssText = 'position:absolute;top:-10px;right:-6px;background:#1f1b16;color:#fff;border-radius:999px;min-width:22px;height:22px;line-height:22px;text-align:center;font-size:12px;font-weight:700;padding:0 5px;box-sizing:border-box;pointer-events:none;z-index:2;';
      if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
      b.appendChild(badge);
    }
    badge.textContent = String(o.i + 1);

    const w = b.offsetWidth || 120, yy = (o.y + tallOf(o, o.i) / 2) * z + y + 6;
    b.style.transform = `translate(${clamp(o.x * z + x - w / 2, 8, Math.max(8, vw - w - 8))}px,${clamp(yy, 8, Math.max(8, vh - 52))}px)`;
  }
  feed();
}

/* ---------- page pictures: only what is near, sharper when zoomed in ---------- */
let feeding = false, job = null, clock = null;      // clock: how long a page took
const timing = (what, ms) => { if (location.hash === '#timing') document.title = `${what} ${Math.round(ms)} ms, ${document.title}`.slice(0, 200); };   // for measuring on a real phone
function onScreen(o, i) { const p = size(i), r = Math.hypot(p.w, p.h) / 2 * view.z, a = o.x * view.z + view.x, b = o.y * view.z + view.y; return a > -r && a < vw + r && b > -r && b < vh + r; }
function wants() {
  const seen = S.sheets.filter(s => onScreen(s, s.i)).length, cap = seen > 10 ? 1000 : seen > 4 ? 1700 : 2500;   // a desk full of pages must fit in a phone's memory
  const w = {}, lv = i => Math.min(cap, [500, 1000, 1700, 2500].find(l => l >= Math.max(size(i).w, size(i).h * .7) * view.z * dpr * .9) || 2500);
  const near = [S.cur, step(S.cur, 1), step(S.cur, -1), flip?.i ?? -1, flip?.under ?? -1], open = S.cur >= 0 && onScreen(bookPose(S.cur), S.cur);
  near.forEach((i, k) => { if (i >= 0) w[i] = Math.max(w[i] || 0, open ? Math.min(lv(i), k ? 1000 : 9999) : 500); });
  for (const s of S.sheets) w[s.i] = onScreen(s, s.i) ? lv(s.i) : 500;
  return w;
}
async function feed() {
  if (pinch) return; const w = wants(); if (feeding) { if (job && !(job.i in w)) job.cancel?.(); return; }
  for (const i in bits) if (!(i in w)) { if (bits[i].cv) bits[i].cv.width = 0; delete bits[i]; }
  for (const i in w) { const b = bits[i]; if (b?.cv && b.lv > 1000 && w[i] === 500) { // off screen: keep a small copy
    const q = document.createElement('canvas'); q.width = b.cv.width * 500 / b.lv; q.height = b.cv.height * 500 / b.lv; q.getContext('2d').drawImage(b.cv, 0, 0, q.width, q.height); b.cv.width = 0; bits[i] = { cv: q, lv: 500 }; } }
  const rank = i => i === S.cur ? 0 : i === step(S.cur, 1) ? 1 : 2, todo = Object.keys(w).map(Number).filter(i => !bits[i]?.bad && (bits[i]?.lv || 0) < w[i]).sort((a, b) => !!bits[a]?.cv - !!bits[b]?.cv || rank(a) - rank(b));
  if (!todo.length) return;
  feeding = true; const i = todo[0], g = gen, lv = w[i]; job = { i };
  try {
    const p = sizes[i] || await src.size(i); if (g !== gen) return; sizes[i] = p;
    const q = document.createElement('canvas'), k = Math.min(lv / p.w, 3600 / p.h); q.width = Math.round(p.w * k); q.height = Math.round(p.h * k);
    const c = q.getContext('2d'); if (src.paint) { c.scale(k, k); src.paint(i, c); } else await src.render(i, c, q.width, f => { job.cancel = f; });
    if (g === gen) { if (bits[i]?.cv) bits[i].cv.width = 0; bits[i] = { cv: q, lv }; }
  } catch (e) { if (e?.name === 'RenderingCancelledException') return; console.warn(e); if (g === gen) { bits[i] = { ...bits[i], bad: true }; toast(`לא הצלחתי להציג את עמוד ${i + 1}`); } }
  finally { feeding = false; job = null; if (clock && bits[S.cur]?.cv) { timing(clock.what, performance.now() - clock.t); clock = null; } dirty(); }
}

/* ---------- view ---------- */
function measure() {
  const r = stage.getBoundingClientRect(), first = !vw; vw = r.width; vh = r.height; dpr = Math.min(window.devicePixelRatio || 1, 3);
  cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr); if (first) fit(0); dirty();
}
function goTo(x0, y0, x1, y1, ms = 350, pad = 14, top = 0) {
  const z = clamp(Math.min((vw - pad * 2) / (x1 - x0), (vh - top - pad * 2) / (y1 - y0)), .15, 8), a = { ...view };
  const b = { z, x: vw / 2 - (x0 + x1) / 2 * z, y: (vh + top) / 2 - (y0 + y1) / 2 * z };
  return tween(ms, t => { view = { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) }; });
}
function bounds() {
  const ids = [S.cur, step(S.cur, -1)].filter(i => i >= 0);
  const W = Math.max(M + 1, ...ids.map(i => size(i).w + M));
  const H = Math.max(1, ...ids.map(i => size(i).h));
  const b = [-W - 5, -4, W + 5, H + 5];
  for (const s of S.sheets) { const q = size(s.i), c = Math.abs(Math.cos(s.r)), n = Math.abs(Math.sin(s.r)), w = (q.w / 2 + M) * c + q.h / 2 * n, h = q.h / 2 * c + (q.w / 2 + M) * n;
    b[0] = Math.min(b[0], s.x - w); b[1] = Math.min(b[1], s.y - h); b[2] = Math.max(b[2], s.x + w); b[3] = Math.max(b[3], s.y + h); }
  return b;
}
const fit = ms => goTo(...bounds(), ms, 14, $('hint').hidden ? 0 : 44);   // keep the hint off the notebook
const focusBook = () => {
  const ids = [S.cur, step(S.cur, -1)].filter(i => i >= 0);
  const W = Math.max(M + 1, ...ids.map(i => size(i).w + M));
  const H = Math.max(1, ...ids.map(i => size(i).h));
  return goTo(-W - 5, -4, W + 5, H + 5, 350, 14, $('hint').hidden ? 0 : 44);
};
const focus = (o, i) => { const w = wideOf(o, i) / 2 + M / 2, h = tallOf(o, i) / 2; return goTo(o.x - w, o.y - h, o.x + w, o.y + h, 350, 6); };
const zoomAt = (px, py, z) => { z = clamp(z, .15, 8); const k = z / view.z; view = { z, x: px - (px - view.x) * k, y: py - (py - view.y) * k }; dirty(); };

/* ---------- actions ---------- */
async function turn(d) {
  if (busy || flip || rip) return; const to = step(S.cur, d); if (to < 0) return; busy = true;
  flip = d > 0 ? { i: S.cur, under: to, t: 0 } : { i: to, under: S.cur, t: 1 };
  await endFlip(d, true);
}
async function endFlip(d, go, fast) {
  busy = true; const f = flip, a = f.t, b = (d > 0) === go ? 1 : 0;
  const dur = fast ? 80 : (120 + 330 * Math.abs(b - a));
  await tween(dur, t => { f.t = lerp(a, b, t); });
  if (flip === f) { flip = null; if (go) { S.cur = d > 0 ? f.under : f.i; clock = bits[S.cur]?.cv ? null : { t: performance.now(), what: 'page' }; if (!clock) timing('page', 0); } } busy = false; changed();
}
function pull(pose) {                             // the page leaves the notebook and becomes a sheet
  const i = rip.i; mark(); const nx = step(i, 1), pv = step(i, -1);
  const side = i === S.cur ? S.spine : -S.spine;
  const s = { i, s: side, x: pose.x, y: pose.y, r: pose.r, lift: 1 };
  S.sheets.push(s); S.order = S.order.filter(k => k !== i); S.cur = nx >= 0 ? nx : pv; S.tore = true; rip = null; sel = i; buzz(25); return s;
}
async function tearNow() {
  if (busy || flip || rip || S.cur < 0) return; busy = true; const g = gen;
  if (!sizes[S.cur]) { sizes[S.cur] = await src.size(S.cur).catch(() => size(S.cur)); if (g !== gen) return; }
  rip = { i: S.cur, p: 0, dir: 1 }; await tween(420, t => { if (rip) rip.p = t; });
  if (!rip) { busy = false; return; }
  const n = S.sheets.length, s = pull(ripPose()), a = { ...s }, p = size(s.i);
  const wide = vw > vh, bw = size(s.i).w + M;    // beside the notebook on a wide screen, below it on a phone
  const to = { x: S.spine * (M + p.w / 2 + (wide ? bw + 24 + n % 4 * 14 : 0)) + (wide ? 0 : (n % 3 - 1) * 16), y: wide ? p.h / 2 + n % 4 * 12 : p.h * 1.5 + 14 + n % 4 * 9, r: [.035, -.03, .015][n % 3] };
  await tween(380, t => { s.x = lerp(a.x, to.x, t); s.y = lerp(a.y, to.y, t); s.r = lerp(a.r, to.r, t); s.lift = 1 - t; });
  busy = false; changed(); const left = (to.x - p.w / 2) * view.z + view.x, right = (to.x + p.w / 2) * view.z + view.x;
  if (tool === 'hand' && ((to.y + p.h / 2) * view.z + view.y > vh || left < 0 || right > vw)) fit();
}
function giveBack(i, where) {
  if (busy || flip || rip) return;
  mark();

  const current = S.cur;
  let k = 0, makeCur = true;

  if (where === 'home') {
    k = S.order.indexOf(Math.max(-1, ...S.order.filter(v => v < i))) + 1;
  } else if (current >= 0) {
    // "before" → torn page lands on the left side of the spread;
    // "after"  → torn page lands on the right side.
    // If that side is the binding side (S.spine), the torn page becomes the
    // current page and the old current moves to the facing side; otherwise
    // the torn page becomes the facing page and the current page stays put.
    const onSpine = (where === 'after' ? 1 : -1) === S.spine;
    k = S.order.indexOf(current) + (onSpine ? 1 : 0);
    makeCur = onSpine;
  }

  S.order = [...S.order.slice(0, k), i, ...S.order.slice(k)];
  S.sheets = S.sheets.filter(s => s.i !== i);
  S.cur = makeCur ? i : current;

  sel = null;
  focusBook();    // zoom to the notebook spread, not the whole desk
  changed();
}
async function quarter(i) {
  const s = S.sheets.find(q => q.i === i); if (!s || busy) return; mark(); busy = true; const a = s.r, b = (Math.round(a / (Math.PI / 2)) + 1) * Math.PI / 2;
  await tween(260, t => { s.r = lerp(a, b, t); }); busy = false; changed();
}
function undo() { if (busy || drag || pinch || !past.length) return; S = past.pop(); sel = null; changed(); }

/* ---------- touch and mouse: every gesture on the desk goes through here ---------- */
const pts = new Map(); let drag = null, pinch = null, tap = null, spent = false;
const at = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const world = p => ({ x: (p.x - view.x) / view.z, y: (p.y - view.y) / view.z });
const local = (o, i, w) => { const p = size(i), [x, y] = rot(w.x - o.x, w.y - o.y, -o.r); return { x: x + p.w / 2, y: y + p.h / 2 }; };
function hit(w) {
  const inside = (o, i, s) => { const q = local(o, i, w), p = size(i); return q.y >= 0 && q.y <= p.h && q.x >= (s > 0 ? -M : 0) && q.x <= p.w + (s > 0 ? 0 : M) ? q : null; };
  for (let k = S.sheets.length - 1; k >= 0; k--) { const o = S.sheets[k], q = inside(o, o.i, o.s); if (q) return { i: o.i, o, q }; }
  // The open spread: the page facing the current one, then the current page.
  if (S.cur >= 0) { const pages = [{ i: step(S.cur, -1), side: -S.spine }, { i: S.cur, side: S.spine }];
    for (const g of pages) { if (g.i < 0) continue; const o = pagePose(g.i, g.side), q = inside(o, g.i, g.side); if (q) return { i: g.i, o, q, book: true }; } }
}
const wideOf = (o, i) => { const p = size(i); return (p.w + M) * Math.abs(Math.cos(o.r)) + p.h * Math.abs(Math.sin(o.r)); };
const tallOf = (o, i) => { const p = size(i); return p.h * Math.abs(Math.cos(o.r)) + (p.w + M) * Math.abs(Math.sin(o.r)); };
const big = h => wideOf(h.o, h.i) * view.z > vw * 1.08;   // zoomed in: one finger moves the view, not the paper
function letGo() {                                // stop the current one-finger gesture safely
  const d = drag; drag = null; live = null; if (!d) return;
  if (d.kind === 'flip' && flip) endFlip(d.d, false);
  if (d.kind === 'rip' && rip) { busy = true; const a = rip.p; tween(200, t => { if (rip) rip.p = lerp(a, 0, t); }).then(() => { rip = null; busy = false; changed(); }); }
  if (d.kind === 'sheet') { d.s.lift = 0; changed(); }
  if (d.kind === 'erase') changed();
}
// Two fingers: apart or together zooms the desk, around each other turns the torn sheet under them.
// Whichever the fingers do first wins for the whole gesture, so the two never mix.
const pair = () => { const [a, b] = pts.values(); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x) }; };
function startPair() {
  const q = pair(), m = hit(world(q)), on = m && !m.book && [...pts.values()].some(p => hit(world(p))?.i === m.i);
  pinch = { q, d: q.d, z: view.z, w: world(q), i: on ? m.i : -1, kind: on ? '' : 'zoom' };
}
function movePair() {
  const q = pair(), k = pinch;
  if (!k.kind) {
    const around = Math.abs(Math.atan2(Math.sin(q.a - k.q.a), Math.cos(q.a - k.q.a))) * Math.min(q.d, k.q.d), apart = Math.abs(q.d - k.q.d), slid = Math.hypot(q.x - k.q.x, q.y - k.q.y);
    if (Math.max(around, apart, slid) < 14) return;
    k.kind = around > apart && around > slid * .6 && !busy ? 'turn' : 'zoom';
    if (k.kind === 'turn') { mark(); const s = k.s = S.sheets.find(o => o.i === k.i); S.sheets = S.sheets.filter(o => o !== s).concat(s); Object.assign(k, { w: world(q), a: q.a, r: s.r, x: s.x, y: s.y, sum: 0 }); s.lift = 1; sel = null; ui(); return; }
  }
  if (k.kind === 'turn') {
    const s = k.s, w = world(q); k.sum += Math.atan2(Math.sin(q.a - k.a), Math.cos(q.a - k.a)); k.a = q.a;
    const [x, y] = rot(k.x - k.w.x, k.y - k.w.y, k.sum); s.x = w.x + x; s.y = w.y + y; s.r = k.r + k.sum; return;
  }
  const z = clamp(k.z * q.d / k.d, .15, 8); view = { z, x: q.x - k.w.x * z, y: q.y - k.w.y * z };
}
function endPair() {
  const k = pinch; pinch = null; if (k?.kind !== 'turn') return; const s = k.s, a = s.r, b = Math.round(a / (Math.PI / 2)) * Math.PI / 2;
  s.lift = 0; sel = tool === 'hand' ? k.i : null; changed();
  if (Math.abs(a - b) < .07 && a !== b) { busy = true; tween(120, t => { s.r = lerp(a, b, t); }).then(() => { busy = false; changed(); }); }   // nearly straight: make it straight
}
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('input, button, #back') || e.button > 0) return; $('menu').hidden = true; $('more').ariaExpanded = 'false';
  if (e.pointerType !== 'pen' && [...pts.values()].some(p => p.pen)) return;   // palm next to a stylus
  try { stage.setPointerCapture(e.pointerId); } catch {}
  const p = at(e); p.pen = e.pointerType === 'pen'; pts.set(e.pointerId, p);
  if (pts.size === 2) { letGo(); tap = null; spent = true; startPair(); return; }
  if (pts.size > 2 || spent || (pinch && pts.size > 1)) return;
  const w = world(p), h = hit(w); tap = { ...p, t: performance.now(), h }; drag = { id: e.pointerId, kind: 'wait', p0: p, last: p, h, w };
  if (tool === 'hand' || !h) return;
  if (tool === 'erase') { drag.kind = 'erase'; drag.was = snap(); rub(h.i, h.q); return; }
  drag.kind = 'draw'; live = { i: h.i, s: { c: (tool === 'pen' ? PENS : MARKS)[col[tool]], w: SIZES[tool][wid[tool]], m: tool === 'marker' ? 1 : 0, p: [h.q.x, h.q.y] } }; dirty();
});
function rub(i, q) {
  const r = Math.max(2, 10 / view.z), list = S.ink[i] || [];
  const keep = list.filter(s => { for (let k = 0; k < s.p.length; k += 2) {
    const x = s.p[k], y = s.p[k + 1], x1 = s.p[k + 2] ?? x, y1 = s.p[k + 3] ?? y, l = (x1 - x) ** 2 + (y1 - y) ** 2, t = l ? clamp(((q.x - x) * (x1 - x) + (q.y - y) * (y1 - y)) / l, 0, 1) : 0;
    if (Math.hypot(q.x - lerp(x, x1, t), q.y - lerp(y, y1, t)) < r + s.w / 2) return false; } return true; });
  if (keep.length < list.length) { if (drag.was) { mark(drag.was); drag.was = null; } S.ink[i] = keep; dirty(); }
}
stage.addEventListener('pointermove', e => { lastPointerWorld = world(at(e)); }, { passive: true });
stage.addEventListener('pointermove', e => {
  const old = pts.get(e.pointerId); if (!old) return; const p = at(e); p.pen = old.pen; pts.set(e.pointerId, p);
  if (pinch) { if (pts.size < 2) return; movePair(); dirty(); return; }
  const d = drag; if (!d || d.id !== e.pointerId) return;
  const dx = p.x - d.p0.x, dy = p.y - d.p0.y;
  if (d.kind === 'wait') {
    if (Math.hypot(dx, dy) < 8) return; tap = null; const h = d.h;
    if (!h || big(h) || (h.book && busy)) d.kind = 'pan';
    else if (!h.book) { mark(); d.kind = 'sheet'; d.s = S.sheets.find(s => s.i === h.i); S.sheets = S.sheets.filter(s => s !== d.s).concat(d.s); d.g = [d.w.x - d.s.x, d.w.y - d.s.y]; d.s.lift = 1; sel = h.i; }
    else if (Math.abs(dy) > Math.abs(dx)) { d.kind = 'rip'; d.q = h.q; rip = { i: h.i, p: 0, dir: Math.sign(dy) }; sel = null; }
    else { const way = Math.sign(dx) === -S.spine ? 1 : -1, to = step(S.cur, way); sel = null; // towards the spiral = next page
      if (to < 0) { d.kind = 'pan'; d.stuck = true; } else { d.kind = 'flip'; d.d = way; d.sx = Math.sign(dx); flip = way > 0 ? { i: S.cur, under: to, t: 0 } : { i: to, under: S.cur, t: 1 }; } }
  }
  if (d.kind === 'pan' && !d.stuck) { view.x += p.x - d.last.x; view.y += p.y - d.last.y; }
  if (d.kind === 'flip') { const t = clamp(dx * d.sx / (size(S.cur).w * view.z), 0, 1); flip.t = d.d > 0 ? t : 1 - t; d.t = t; }
  if (d.kind === 'rip') {
    const k = clamp((dy * rip.dir - 8) / clamp(size(rip.i).h * view.z * .4, 70, 150), 0, 1); if (Math.floor(k * 10) !== Math.floor(rip.p * 10)) buzz(6); rip.p = k;
    if (k >= 1) { d.s = pull(ripPose()); d.kind = 'sheet'; const s = d.s, w = world(p), c = size(s.i), a = { x: s.x, y: s.y, r: s.r }, r1 = a.r * .3; // the sheet catches up with the finger
      d.g = rot(d.q.x - c.w / 2, d.q.y - c.h / 2, r1); d.free = 0; ui();
      tween(180, t => { d.free = t; if (pinch?.s === s) return; s.r = lerp(a.r, r1, t); if (d.to) { s.x = lerp(a.x, d.to.x, t); s.y = lerp(a.y, d.to.y, t); } }); d.to = { x: w.x - d.g[0], y: w.y - d.g[1] }; }
  } else if (d.kind === 'sheet') { const w = world(p); d.to = { x: w.x - d.g[0], y: w.y - d.g[1] }; if (d.free === undefined || d.free === 1) Object.assign(d.s, d.to); }
  if (d.kind === 'draw' || d.kind === 'erase') {
    const list = e.getCoalescedEvents?.(), h = d.h, o = h.book ? bookPose(h.i) : h.o;
    for (const q of (list?.length ? list : [e]).map(v => local(o, h.i, world(at(v))))) {
      if (d.kind === 'draw') { const s = live.s.p, n = s.length; if (Math.hypot(q.x - s[n - 2], q.y - s[n - 1]) * view.z > 1.5) s.push(+q.x.toFixed(2), +q.y.toFixed(2)); }
      else { const v = hit(world(p)); if (v) rub(v.i, v.q); }
    }
  }
  d.last = p; dirty();
});
function up(e) {
  if (!pts.delete(e.pointerId)) return;
  if (pinch && pts.size < 2) endPair();
  if (!pts.size) { const was = spent; spent = false; if (was) { dirty(); return; } }
  const d = drag; if (!d || d.id !== e.pointerId) return;
  if (e.type === 'pointercancel') { tap = null; letGo(); dirty(); return; }
  if (d.kind === 'draw') { if (live) { mark(); S.ink[live.i] = [...(S.ink[live.i] || []), live.s]; } live = null; drag = null; changed(); return; }
  if (d.kind === 'flip' && flip) { drag = null; endFlip(d.d, d.t > .28); return; }
  if (d.kind === 'wait' && tap && tool === 'hand') { drag = null; tapped(tap); tap = null; return; }
  letGo(); dirty();
}
stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
let lastTap = null;
function tapped(t) {
  const h = t.h, l = lastTap; lastTap = { ...t }; sel = h && !h.book ? h.i : null;
  if (l && t.t - l.t < 380 && Math.hypot(t.x - l.x, t.y - l.y) < 30) { lastTap = null; sel = null; h && !(wideOf(h.o, h.i) * view.z > vw * .84 || tallOf(h.o, h.i) * view.z > vh * .8) ? focus(h.o, h.i) : fit(); }
  dirty();
}
stage.addEventListener('wheel', e => {
  e.preventDefault();
  const p = at(e);
  zoomAt(p.x, p.y, view.z * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 30 : 1), -120, 120) * (e.ctrlKey ? .01 : .0025)));
}, { passive: false });
stage.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- opening a file ---------- */
function pdfSource(doc) {
  const page = i => doc.getPage(i + 1);
  return { n: doc.numPages, close: () => doc.destroy(),
    size: async i => { const v = (await page(i)).getViewport({ scale: 1 }), k = Math.min(25.4 / 72, 420 / Math.max(v.width, v.height)); return { w: Math.max(40, v.width * k), h: Math.max(40, v.height * k) }; },
    render: async (i, c, w, onStart) => { const p = await page(i), v = p.getViewport({ scale: 1 }); c.fillStyle = '#fff'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); const t = p.render({ canvasContext: c, viewport: p.getViewport({ scale: w / v.width }) }); onStart?.(() => t.cancel()); try { await t.promise; } finally { p.cleanup(); } } };
}
async function side(doc) {                         // Hebrew and Arabic notebooks open from the right
  const pref = await doc.getViewerPreferences().catch(() => null); if (pref?.Direction === 'R2L') return -1;
  let t = ''; for (let i = 1; i <= Math.min(3, doc.numPages); i++) t += (await (await doc.getPage(i)).getTextContent()).items.map(x => x.str || '').join('');
  const r = (t.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g) || []).length, l = (t.match(/[A-Za-z\u00c0-\u052f]/g) || []).length;
  return r + l < 20 || r > l * .4 ? -1 : 1;
}
async function reading(blob) {                    // a thick book is read from the device piece by piece, not loaded whole
  const big = 4e6; if (blob.size < big || !pdfjsLib.PDFDataRangeTransport) return { data: await blob.arrayBuffer() };
  const range = new pdfjsLib.PDFDataRangeTransport(blob.size, null);
  range.requestDataRange = (a, b) => blob.slice(a, b).arrayBuffer().then(q => range.onDataRange(a, new Uint8Array(q))).catch(e => { console.warn(e); toast('הקובץ כבר לא זמין. כדאי לפתוח אותו שוב'); });
  return { range, rangeChunkSize: 32768, disableAutoFetch: true, disableStream: true };
}
async function load(blob, name, state) {
  const t0 = performance.now();
  if (!window.pdfjsLib) { toast('הקורא של קובצי PDF לא נטען. כדאי לרענן את הדף'); return false; }
  toast('פותח את הקובץ…'); let doc;
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = document.querySelector('script[src*="pdf.min"]')?.src.replace('pdf.min', 'pdf.worker.min') || 'pdf.worker.min.js';
    doc = await pdfjsLib.getDocument({ ...await reading(blob), isEvalSupported: false }).promise;
    const s = pdfSource(doc), sz = []; if (state) state = clean(state, s.n); sz[0] = await s.size(0); for (const q of state?.sheets || []) sz[q.i] = await s.size(q.i); if (state?.cur > 0) sz[state.cur] = await s.size(state.cur);
    const spine = state ? state.spine : await side(doc).catch(() => -1);
    use(s, sz, state || { cur: 0, spine, sheets: [], ink: {}, tore: false }, blob, name); $('toast').hidden = true; clock = { t: t0, what: 'open' }; return true;
  } catch (e) { console.warn(e); doc?.destroy(); toast(e?.name === 'PasswordException' ? 'הקובץ מוגן בסיסמה, ואת זה עוד אי אפשר לפתוח כאן' : 'לא הצלחתי לפתוח את הקובץ. האם זה PDF?'); return false; }
}
const range = n => Array.from({ length: n }, (_, i) => i);
function clean(q, n) {                            // also brings states saved before pages could change places up to date
  const num = v => typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e5, page = i => Number.isInteger(i) && i >= 0 && i < n, seen = new Set(), ink = {};
  const sheets = (Array.isArray(q?.sheets) ? q.sheets : []).filter(s => s && page(s.i) && num(s.x) && num(s.y) && num(s.r) && !seen.has(s.i) && seen.add(s.i)).map(s => ({ i: s.i, s: s.s > 0 ? 1 : -1, x: s.x, y: s.y, r: s.r }));
  for (const i in q?.ink || {}) if (page(+i) && Array.isArray(q.ink[i])) ink[i] = q.ink[i].filter(s => s && /^#[0-9a-f]{6}$/i.test(s.c) && num(s.w) && s.w > 0 && Array.isArray(s.p) && s.p.length > 1 && s.p.length % 2 === 0 && s.p.every(num)).map(s => ({ c: s.c, w: s.w, m: s.m ? 1 : 0, p: s.p }));
  const order = []; for (const i of Array.isArray(q?.order) ? q.order : []) if (page(i) && !seen.has(i)) { seen.add(i); order.push(i); }
  for (const i of range(n)) if (!seen.has(i)) order.push(i);
  let cur = order.includes(q?.cur) ? q.cur : order[0] ?? -1;
  // Desks saved by the one-page version opened on page 1 alone; a spread wants
  // a page facing the current one, so such desks reopen on page 2.
  if (q?.spread !== 2 && cur === order[0] && order.length > 1) cur = order[1];
  return { cur, spine: q?.spine > 0 ? 1 : -1, order, sheets, ink, tore: !!q?.tore, spread: 2 };
}

function use(s, sz, state, blob, name) {
  src.close?.(); gen++; for (const i in bits) if (bits[i].cv) bits[i].cv.width = 0;
  src = s; sizes = sz; bits = {}; past = []; sel = flip = rip = live = drag = null; busy = false; S = clean(state, s.n); file = blob; fileName = name;
  $('name').textContent = name || 'תולשים דפים'; tool = 'hand'; ui(); fit(0); changed();
}
const sampleSizes = () => Promise.all(range(SAMPLE.n).map(i => SAMPLE.size(i)));
async function sample() {
  const sz = await sampleSizes(), p = sz[0];
  use(SAMPLE, sz, { cur: 0, spine: -1, tore: false, sheets: [{ i: 3, s: -1, ...(vw > vh ? { x: -M * 2 - p.w * 1.5 - 24, y: p.h / 2 + 4 } : { x: -M - p.w / 2 + 10, y: p.h * 1.5 + 14 }), r: .05 }], ink: { 3: [{ c: PENS[1], w: 2, m: 0, p: SAMPLE.route }] } }, null, '');
}
const MAGIC = /^PDFTEAR1 (\d{1,9})\n/;
function pack() { const t = new Blob([JSON.stringify({ name: fileName, S: { ...S, sheets: S.sheets.map(({ lift, ...s }) => s) } })]); return new Blob([`PDFTEAR1 ${t.size}\n`, t, ...(file ? [file] : [])], { type: 'application/octet-stream' }); }
async function unpack(f) {                        // null: not a saved desk
  const m = MAGIC.exec(await f.slice(0, 24).text()); if (!m) return null;
  const a = m[0].length, b = a + +m[1], d = JSON.parse(await f.slice(a, b).text()); return { name: String(d.name || ''), S: d.S, pdf: f.size > b ? f.slice(b, f.size, 'application/pdf') : null };
}
async function saveFile() {
  const filename = (fileName || 'PDF Tear')
    .replace(/[\\/:*?"<>|]/g, ' ') + '.tear';

  const blob = pack();

  if (!blob || blob.size === 0) {
    toast('Cannot save an empty session.');
    return;
  }

  if (window.Capacitor?.isNativePlatform?.()) {
    const plugin = window.Capacitor?.Plugins?.SaveFile;

    if (!plugin) {
      console.error('SaveFile plugin is unavailable');
      toast('Save functionality is unavailable.');
      return;
    }

    let started = false;

    try {
      const result = await plugin.begin({ filename });

      if (result.cancelled) return;

      started = true;

      const chunkSize = 192 * 1024;

      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        const chunk = blob.slice(
          offset,
          Math.min(offset + chunkSize, blob.size)
        );

        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();

          reader.onload = () => {
            const value = reader.result;
            if (typeof value !== 'string') {
              reject(new Error('Invalid file data'));
              return;
            }
            resolve(value.substring(value.indexOf(',') + 1));
          };

          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(chunk);
        });

        await plugin.writeChunk({ data });
      }

      await plugin.finish();
      started = false;

      toast('Session saved successfully.');

    } catch (e) {
      console.error('Save failed:', e);

      if (started) {
        try {
          await plugin.abort();
        } catch (abortError) {
          console.error('Save cleanup failed:', abortError);
        }
      }

      toast('Could not save the session: ' + (e.message || e));
    }

    return;
  }

  const u = URL.createObjectURL(blob);
  const a = document.createElement('a');

  a.href = u;
  a.download = filename;

  document.body.append(a);
  a.click();
  a.remove();

  setTimeout(() => URL.revokeObjectURL(u), 60000);

  toast('Session saved. Load it from the menu.');
}
async function choose(f) {
  if (!f) return; let d; try { d = await unpack(f); } catch (e) { console.warn(e); toast('הקובץ השמור פגום, ואי אפשר לפתוח אותו'); return; }
  if ((file || past.length) && (S.sheets.length || Object.values(S.ink).some(a => a.length)) && !await ask('לפתוח קובץ אחר?', 'הדפים שתלשת והציורים על הקובץ הנוכחי יימחקו.', 'לפתוח')) return;
  if (!d) return load(f, f.name.replace(/\.pdf$/i, ''));
  return d.pdf ? load(d.pdf, d.name, d.S) : use(SAMPLE, await sampleSizes(), d.S, null, '');
}

/* ---------- memory of this browser only ---------- */
const store = async (mode, fn) => { const db = await new Promise((y, n) => { const r = indexedDB.open('pdf-tear', 1); r.onupgradeneeded = () => r.result.createObjectStore('desk'); r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
  try { return await new Promise((y, n) => { const t = db.transaction('desk', mode), q = fn(t.objectStore('desk')); t.oncomplete = () => y(q.result); t.onerror = t.onabort = () => n(t.error); }); } finally { db.close(); } };
let saveT, savedFile, ready = false, warned = false;
const flush = async () => { clearTimeout(saveT); saveT = 0; if (!ready) return; try { const f = file, st = { name: fileName, S: JSON.parse(JSON.stringify({ ...S, sheets: S.sheets.map(({ lift, ...s }) => s) })), pdf: !!f };
  if (savedFile !== f) { await store('readwrite', o => f ? o.put(f, 'file') : o.delete('file')); savedFile = f; } await store('readwrite', o => o.put(st, 'state')); } catch (e) { console.warn('not saved', e); if (!warned) { warned = true; toast('אין מקום לשמור בדפדפן. כדי לא לאבד את הציורים, שמרו את השולחן לקובץ מהתפריט'); } } };
function save() { if (ready) { clearTimeout(saveT); saveT = setTimeout(flush, 400); } }
document.addEventListener('visibilitychange', () => { if (document.hidden && saveT) flush(); });

/* ---------- buttons ---------- */
function ui() {
  buildWhere();
  const n = S.cur, k = S.order.indexOf(n);

  const pg = $('pgNum'), daf = $('dafNum'), pgTotal = $('pgTotal'), dafTotal = $('dafTotal'), dafWrap = $('dafWrap');
  if (pg) {
    pgTotal.textContent = src.n;
    dafTotal.textContent = S.order.length;
    if (n >= 0) {
      if (pg.readOnly) pg.value = n + 1;
      if (daf.readOnly) daf.value = k + 1;
      pg.disabled = false;
      daf.disabled = S.order.length === 0;
      dafWrap.style.display = '';
    } else {
      if (pg.readOnly) pg.value = '';
      pg.disabled = false;
      daf.disabled = true;
      dafWrap.style.display = 'none';
    }
  }

  // the arrows follow the paper: with the binding on the right, the next page is on the left
  const L = S.spine < 0 ? 1 : -1; $('next').disabled = step(n, -L) < 0; $('prev').disabled = step(n, L) < 0;
  $('next').ariaLabel = L > 0 ? 'לעמוד הקודם' : 'לעמוד הבא'; $('prev').ariaLabel = L > 0 ? 'לעמוד הבא' : 'לעמוד הקודם';
  $('tear').disabled = n < 0; $('undo').disabled = !past.length;
  for (const t of ['hand', 'pen', 'marker', 'erase']) $('t-' + t).ariaPressed = String(t === tool);
  const inky = tool === 'pen' || tool === 'marker'; $('nav').hidden = inky; $('ink').hidden = !inky;
  if (inky) { const names = tool === 'pen' ? ['שחור', 'אדום', 'כחול', 'ירוק'] : ['צהוב', 'ורוד', 'ירוק', 'תכלת'];
    $('ink').innerHTML = (tool === 'pen' ? PENS : MARKS).map((c, i) => `<button class="sw" data-c="${i}" aria-pressed="${col[tool] === i}" aria-label="${names[i]}" style="--c:${c}"><i></i></button>`).join('') + '<span class="gap"></span>' +
      ['דק', 'בינוני', 'עבה'].map((c, i) => `<button class="sz" data-w="${i}" aria-pressed="${wid[tool] === i}" aria-label="${c}"><i style="width:${6 + i * 6}px;height:${6 + i * 6}px"></i></button>`).join(''); }
  $('hint').hidden = S.tore || tool !== 'hand'; $('hint').textContent = 'משכו את הדף למטה כדי לתלוש אותו'; stage.style.cursor = tool === 'hand' ? 'grab' : 'crosshair';
}
const pick = t => { tool = t; sel = null; ui(); dirty(); };
for (const t of ['hand', 'pen', 'marker', 'erase']) $('t-' + t).onclick = () => pick(t);
$('ink').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.c) col[tool] = +b.dataset.c; else wid[tool] = +b.dataset.w; ui(); };
$('next').onclick = () => turn(S.spine > 0 ? 1 : -1); $('prev').onclick = () => turn(S.spine > 0 ? -1 : 1);
$('tear').onclick = tearNow; $('undo').onclick = undo; $('fit').onclick = () => fit(); $('back').onclick = e => { const b = e.target.closest('button'); if (sel === null || !b) return; b.id === 'turn' ? quarter(sel) : giveBack(sel, b.id); };
$('open').onclick = () => { $('file').accept = 'application/pdf,.pdf'; $('file').click(); }; $('file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; choose(f); };
$('more').onclick = () => { $('menu').hidden = !$('menu').hidden; $('more').ariaExpanded = String(!$('menu').hidden); $('mClose').hidden = !file; };
const item = (id, fn) => { const b = $(id); if (b) b.onclick = () => { $('menu').hidden = true; $('more').ariaExpanded = 'false'; if (!busy) fn(); }; };
item('mSave', saveFile);
item('mLoad', () => { $('file').accept = ''; $('file').click(); });   // phones grey out unknown file types, so no filter here
item('mSide', () => { mark(); S.spine *= -1; fit(); changed(); });
item('mBack', () => { mark(); if (S.sheets.length) S.cur = Math.min(...S.sheets.map(s => s.i), S.cur < 0 ? 1e9 : S.cur); S.sheets = []; S.order = range(src.n); sel = null; fit(); changed(); });
item('mInk', () => { mark(); S.ink = {}; changed(); });
item('mClose', async () => { if (await ask('לסגור את הקובץ?', 'הקובץ, הדפים שתלשת והציורים יימחקו מהדפדפן הזה. הקובץ המקורי במכשיר לא ישתנה.', 'לסגור')) { await sample(); flush(); } });
addEventListener('keydown', e => {
  if ($('ask').open) return;
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  if (e.key === 'Escape') { $('menu').hidden = true; sel = null; dirty(); }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') { e.preventDefault(); undo(); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  switch (e.key) {
    case 'ArrowLeft':  turn(fwd()); break;
    case 'ArrowRight': turn(bwd()); break;
    case 'ArrowUp':    e.preventDefault(); tearLeft(); break;
    case 'ArrowDown':  e.preventDefault(); tearRight(); break;
    case 'Home':       e.preventDefault(); if (S.order.length) jumpToPage(S.order[0]); break;
    case 'End':        e.preventDefault(); if (S.order.length) jumpToPage(S.order[S.order.length - 1]); break;
    case 'PageUp':     e.preventDefault(); queueLeaf(fwd()); break;
    case 'PageDown':   e.preventDefault(); queueLeaf(bwd()); break;
    case '+': case '=': zoomAt(vw / 2, vh / 2, view.z * 1.25); break;
    case '-':           zoomAt(vw / 2, vh / 2, view.z / 1.25); break;
  }
  if (e.code === 'KeyT') tearNow();
});
for (const n of ['dragover', 'drop']) addEventListener(n, e => { e.preventDefault(); if (n === 'drop') choose(e.dataTransfer?.files[0]); });

/* ---------- start ---------- */
(async () => {
  ui(); measure(); new ResizeObserver(measure).observe(stage);
  new MutationObserver(dirty).observe(document.documentElement, { attributes: true }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', dirty);
  let old = null, f = null; try { old = await store('readonly', o => o.get('state')); if (old?.pdf) f = await store('readonly', o => o.get('file')); } catch (e) { console.warn('no storage', e); }
  await sample();
  if (f) { savedFile = f; if (await load(f, old.name, old.S) && (S.sheets.length || Object.values(S.ink).some(a => a.length))) toast('הכול נשאר כמו שהיה: הדפים והציורים נשמרים לבד בדפדפן הזה'); } else if (old && !old.pdf) use(SAMPLE, sizes, old.S, null, '');
  ready = true;
  const fonts = ["700 20px 'Playpen Sans Hebrew'", "400 20px 'Playpen Sans Hebrew'"];
  Promise.all(fonts.map(q => document.fonts.load(q, 'אבג'))).then(() => { if (src === SAMPLE) { gen++; bits = {}; } turning.key = ''; dirty(); }).catch(() => {});
})();
if (window.__test) window.__test({ get S() { return S; }, get view() { return view; }, get src() { return src; }, get flip() { return flip; }, get rip() { return rip; }, get bits() { return bits; }, get sizes() { return sizes; }, size, bookPose, world, draw, load, hit, pack, unpack, choose, clean, setView: v => { view = v; } });
}
