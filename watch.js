const watchBtn = document.getElementById('watch');
const camBtn = document.getElementById('cam');
const recalBtn = document.getElementById('recal');
const watchEl = document.getElementById('watchstatus');
const shot = document.getElementById('shot');
const ctx = shot.getContext('2d');
const still = document.createElement('canvas');
const work = document.createElement('canvas');
const wctx = work.getContext('2d', { willReadFrequently: true });
const CORNER_NAMES = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const SQUARE = [[0, 0], [6, 0], [6, 5], [0, 5]];
const scan = document.createElement('canvas');
const sctx = scan.getContext('2d', { willReadFrequently: true });

let stream = null, video = null, timer = 0, frame = null, lastRun = 0;
let corners = null, picking = null, board = null, tracked = false, lost = 0;
let held = [], lastGrid = '', applied = '', lastPreview = 0, lastTime = 0, note = '', unread = '', frozen = false, lastSum = 0, lastFresh = 0, spots = [], rings = [];

function showStatus() {
  const text = !stream ? ''
    : picking ? `click the centre of the ${CORNER_NAMES[picking.length]} hole`
    : frozen ? 'no new video, keep that window visible'
    : !tracked && !corners ? 'looking for the board, keep all of it in view'
    : lost >= 10 ? "can't see the board"
    : unread || note || 'watching';
  if (watchEl.textContent !== text) watchEl.textContent = text;
}

function locate(src, w, h) {
  const sw = Math.min(960, w), sh = Math.round(h * sw / w);
  if (scan.width !== sw || Math.abs(scan.height - sh) > 1) { scan.width = sw; scan.height = sh; board = null; }
  sctx.drawImage(src, 0, 0, sw, sh);
  const fixed = corners && !tracked ? solveHomography(corners.map(([x, y], i) => [...SQUARE[i], x * sw, y * sh])) : null;
  const d = sctx.getImageData(0, 0, sw, sh).data;
  let sum = 0;
  for (let i = 0; i < d.length; i += 388) sum += d[i];
  if (sum !== lastSum) { lastSum = sum; lastFresh = performance.now(); frozen = false; }
  const m = trackBoard(d, sw, sh, board || fixed);
  if (m) {
    if (!tracked) held = [];
    board = m; tracked = true; lost = 0;
    return m;
  }
  if (!tracked) return fixed;
  if (++lost === 10) board = null;
  return null;
}

function hueOf(R, G, B, floor) {
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  if (max < floor) return 0;
  const sat = (max - min) / max, blown = max > 245;
  if (blown && sat < 0.15) return 3;
  if (max === min || max === B) return 0;
  const h = max === R ? 60 * ((G - B) / (max - min)) : 60 * (2 + (B - R) / (max - min));
  if (h < -20 || h > 80) return 0;
  if (h < 16) return sat >= (h > 9 || h < -12 ? 0.75 : max > 200 && h > -9 ? 0.28 : max < 120 || h < -9 ? 0.6 : 0.42) ? 1 : 0;
  return sat >= (h < 35 ? 0.7 : max > 200 ? 0.2 : max < 120 ? 0.5 : 0.3) ? 2 : 0;
}

function discIn([other, red, yellow, glare], under) {
  const all = other + red + yellow + glare;
  const need = under ? Math.max(0.2 * all, 0.35 * (all - glare)) : Math.max(0.35 * all, (tracked ? 0.65 : 0.4) * (all - glare));
  return red > need ? 'r' : yellow > need ? 'y' : null;
}

function readBoard(src, w, h) {
  spots = [];
  const m = locate(src, w, h);
  if (!m) return null;
  const k = w / scan.width;
  for (let c = 0; c < W; c++) for (let r = 0; r < H; r++) {
    const [x, y] = project(m, c, r).map((n) => n * k);
    const [rx, ry] = cellSize(m, c, r).map((n) => Math.max(2, n * k * 0.28));
    spots.push({ x, y, rx, ry, disc: null });
  }
  note = '';
  if (spots.some((s) => s.x < 0 || s.y < 0 || s.x >= w || s.y >= h)) { note = 'keep all of the board in view'; return null; }
  const x0 = Math.max(0, Math.floor(Math.min(...spots.map((s) => s.x - s.rx))));
  const y0 = Math.max(0, Math.floor(Math.min(...spots.map((s) => s.y - s.ry))));
  const bw = Math.min(w, Math.ceil(Math.max(...spots.map((s) => s.x + s.rx)))) - x0;
  const bh = Math.min(h, Math.ceil(Math.max(...spots.map((s) => s.y + s.ry)))) - y0;
  if (bw < 7 || bh < 6) return null;
  const now = performance.now(), step = Math.min(100, now - lastTime);
  lastTime = now;
  if (work.width !== bw || work.height !== bh) { work.width = bw; work.height = bh; }
  wctx.drawImage(src, x0, y0, bw, bh, 0, 0, bw, bh);
  const d = wctx.getImageData(0, 0, bw, bh).data;
  const face = (c, r) => {
    const [x, y] = project(m, Math.min(5.5, Math.max(0.5, c)), Math.min(4.5, Math.max(0.5, r)));
    const i = (Math.round(y * k - y0) * bw + Math.round(x * k - x0)) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  };
  spots.forEach((s, i) => {
    const c = Math.floor(i / H), r = i % H;
    const around = [face(c - 0.5, r - 0.5), face(c + 0.5, r - 0.5), face(c - 0.5, r + 0.5), face(c + 0.5, r + 0.5)];
    const light = around.reduce((n, p) => n + p[2], 0) / 4;
    const floor = tracked ? Math.min(60, Math.max(30, 1.1 * light)) : 35;
    const cell = held[i] ||= { disc: null, next: null, score: 0 };
    if (tracked && around.filter(([R, G, B]) => B > 5 && B > 1.15 * Math.max(R, G)).length < 2) {
      s.disc = cell.disc;
      return;
    }
    const cnt = [0, 0, 0, 0];
    const xa = Math.max(0, Math.round(s.x - s.rx - x0)), xb = Math.min(bw - 1, Math.round(s.x + s.rx - x0));
    const ya = Math.max(0, Math.round(s.y - s.ry - y0)), yb = Math.min(bh - 1, Math.round(s.y + s.ry - y0));
    for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
      if (((x + x0 - s.x) / s.rx) ** 2 + ((y + y0 - s.y) / s.ry) ** 2 > 1) continue;
      const i = (y * bw + x) * 4;
      cnt[hueOf(d[i], d[i + 1], d[i + 2], floor)]++;
    }
    const seen = discIn(cnt, tracked && r > 0 && held[i - 1].disc);
    cell.score += seen === cell.next ? step : -step;
    if (cell.score < 0) { cell.next = seen; cell.score = step; }
    cell.score = Math.min(cell.score, cell.next === cell.disc ? 200 : 2000);
    if (cell.score >= (!tracked ? 150 : cell.disc ? 2000 : 600)) cell.disc = cell.next;
    s.disc = cell.disc;
  });
  const grid = [];
  for (let c = 0; c < W; c++) {
    const col = [];
    for (let r = H - 1; r >= 0; r--) {
      const disc = spots[c * H + r].disc;
      if (!disc) continue;
      if (col.length === H - 1 - r) col.push(disc);
      else if (!tracked) return null;
      else note = `can't read column ${c + 1} well`;
    }
    grid.push(col);
  }
  return grid;
}

function hasFour(g) {
  for (let c = 0; c < W; c++) for (let r = 0; r < g[c].length; r++) if (fourAt(g, c, r, g[c][r])) return true;
  return false;
}

function toSeq(g) {
  g = g.map((col) => col.slice());
  const out = [], seen = new Set();
  const back = (k) => {
    if (!k) return true;
    const key = g.map((col) => col.join('')).join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    const p = (k - 1) % 2;
    for (let c = 0; c < W; c++) {
      const col = g[c];
      if (col[col.length - 1] !== p) continue;
      col.pop();
      if (!hasFour(g)) { out.push(c); if (back(k - 1)) return true; out.pop(); }
      col.push(p);
    }
    return false;
  };
  return back(g.reduce((n, col) => n + col.length, 0)) ? out.reverse() : null;
}

function applyRead(grid) {
  const key = JSON.stringify(grid);
  unread = '';
  if (key === applied) return;
  const nr = grid.flat().filter((d) => d === 'r').length, ny = grid.flat().length - nr;
  if (Math.abs(nr - ny) > 1) { unread = `can't read the board well, i see ${nr} red and ${ny} yellow`; return; }
  const toP = (f) => grid.map((col) => col.map((d) => (d === 'y' ? 1 : 0) ^ f));
  const f = nr > ny ? 0 : ny > nr ? 1 : toSeq(toP(first)) ? first : 1 - first;
  const swapped = setFirst(f);
  const pg = toP(first);
  const cur = state().grid;
  applied = key;
  const diff = [];
  for (let c = 0; c < W; c++) if (pg[c].join() !== cur[c].join()) diff.push(c);
  if (!diff.length) { if (swapped) update(); return; }
  const c = diff[0];
  if (diff.length === 1 && pg[c].length === cur[c].length + 1 && pg[c].slice(0, -1).join() === cur[c].join()
      && pg[c][pg[c].length - 1] === seq.length % 2 && !state().win && !swapped) return play(c);
  const s = toSeq(pg);
  if (!s) { applied = ''; unread = "can't read the board well"; return; }
  seq = s;
  update();
}

function paint() {
  const w = still.width, h = still.height;
  if (shot.width !== w || shot.height !== h) { shot.width = w; shot.height = h; shot.style.setProperty('--ratio', w / h); }
  ctx.drawImage(still, 0, 0);
  if (picking) {
    const size = w / 70;
    for (const [x, y] of picking) {
      for (const [width, color] of [[7, '#000000'], [3, '#ffffff']]) {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.arc(x * w, y * h, size, 0, 7);
        ctx.moveTo(x * w - size / 2, y * h);
        ctx.lineTo(x * w + size / 2, y * h);
        ctx.moveTo(x * w, y * h - size / 2);
        ctx.lineTo(x * w, y * h + size / 2);
        ctx.stroke();
      }
    }
    return;
  }
  ctx.lineWidth = 2;
  for (const s of rings) {
    ctx.beginPath();
    ctx.ellipse(s.x * w, s.y * h, s.rx * w, s.ry * h, 0, 0, 7);
    ctx.strokeStyle = s.disc === 'r' ? '#ff7a66' : s.disc === 'y' ? '#f6c324' : '#ffffff';
    ctx.stroke();
  }
}

function preview(src, w, h) {
  const now = performance.now();
  if (now - lastPreview < 250) return;
  lastPreview = now;
  const pw = Math.min(w, 1280), ph = Math.round(h * pw / w);
  if (still.width !== pw || still.height !== ph) { still.width = pw; still.height = ph; }
  still.getContext('2d').drawImage(src, 0, 0, pw, ph);
  rings = spots.map((s) => ({ ...s, x: s.x / w, y: s.y / h, rx: s.rx / w, ry: s.ry / h }));
  paint();
}

function onFrame(src, w, h) {
  lastRun = performance.now();
  if (!w || !h || (picking && still.width)) return;
  if (!picking) {
    const grid = readBoard(src, w, h);
    const key = JSON.stringify(grid);
    if (grid && key !== lastGrid) applyRead(grid);
    lastGrid = key;
  }
  preview(src, w, h);
  showStatus();
}

async function pump(track) {
  if ('MediaStreamTrackProcessor' in window) {
    const reader = new MediaStreamTrackProcessor({ track }).readable.getReader();
    while (stream) {
      const { value, done } = await reader.read();
      if (done || !stream) { if (value) value.close(); break; }
      if (frame) frame.close();
      frame = value;
      onFrame(frame, frame.displayWidth, frame.displayHeight);
    }
    return;
  }
  video = document.createElement('video');
  video.muted = true;
  video.srcObject = stream;
  await video.play();
  timer = setInterval(() => onFrame(video, video.videoWidth, video.videoHeight), 70);
}

function showPicking() {
  shot.classList.toggle('picking', !!picking);
  if (still.width) paint();
  showStatus();
}

function stopWatch() {
  clearInterval(timer);
  if (stream) stream.getTracks().forEach((t) => t.stop());
  if (frame) frame.close();
  stream = video = frame = null;
  shot.hidden = recalBtn.hidden = true;
  camBtn.hidden = false;
  watchBtn.textContent = 'watch live';
  showStatus();
}

function startWatch(media) {
  if (stream) return media.getTracks().forEach((t) => t.stop());
  stream = media;
  const track = stream.getVideoTracks()[0];
  track.addEventListener('ended', stopWatch);
  shot.hidden = recalBtn.hidden = false;
  camBtn.hidden = true;
  watchBtn.textContent = 'stop watching';
  lastGrid = applied = '';
  held = [];
  corners = picking = board = null;
  rings = [];
  still.width = 0;
  tracked = frozen = false;
  lost = 0;
  note = unread = '';
  lastFresh = performance.now();
  showPicking();
  pump(track);
}

watchBtn.addEventListener('click', async () => {
  if (stream) return stopWatch();
  try {
    startWatch(await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 20 }, audio: false }));
  } catch {}
});

camBtn.addEventListener('click', async () => {
  try {
    startWatch(await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 20 } } }));
  } catch {
    if (!stream) watchEl.textContent = "can't open the webcam, allow it or close the app that's using it";
  }
});

recalBtn.addEventListener('click', () => { picking = []; showPicking(); });

shot.addEventListener('click', (e) => {
  if (!picking) return;
  const b = shot.getBoundingClientRect();
  picking.push([(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]);
  if (picking.length === 4) {
    corners = picking;
    lastFresh = performance.now();
    rings = [];
    picking = null;
    board = null;
    tracked = false;
    lost = 0;
    lastGrid = applied = note = unread = '';
    held = [];
    showPicking();
    locate(still, still.width, still.height);
    return;
  }
  showPicking();
});

setInterval(() => {
  if (!stream || (corners && !tracked)) return;
  frozen = !picking && performance.now() - lastFresh > 4000;
  showStatus();
}, 1000);

setInterval(() => {
  const now = performance.now();
  if (frame && now - lastRun > 120 && now - lastFresh < 3500) onFrame(frame, frame.displayWidth, frame.displayHeight);
}, 60);
