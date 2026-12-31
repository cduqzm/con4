const MASKS = [[1.5, 10], [1.1, 4], [1.7, 4], [1.25, 10], [2, 10]];
const NEAR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
let maskAt = 0, label = null, stack = null;

function holeBlobs(d, w, h, [ratio, floor]) {
  const n = w * h;
  if (!label || label.length !== n) { label = new Uint8Array(n); stack = new Int32Array(n); }
  for (let i = 0, j = 0; i < n; i++, j += 4) label[i] = d[j + 2] > floor && d[j + 2] > ratio * Math.max(d[j], d[j + 1]) ? 1 : 0;
  const blobs = [];
  for (let s = 0; s < n; s++) {
    if (label[s]) continue;
    let top = 0, count = 0, sx = 0, sy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = s;
    label[s] = 1;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      count++; sx += x; sy += y;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && !label[p - 1]) { label[p - 1] = 1; stack[top++] = p - 1; }
      if (x < w - 1 && !label[p + 1]) { label[p + 1] = 1; stack[top++] = p + 1; }
      if (y > 0 && !label[p - w]) { label[p - w] = 1; stack[top++] = p - w; }
      if (y < h - 1 && !label[p + w]) { label[p + w] = 1; stack[top++] = p + w; }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (count < 25 || x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1) continue;
    if (bw > 3 * bh || bh > 3 * bw || count < 0.55 * bw * bh) continue;
    blobs.push({ x: sx / count, y: sy / count, n: count });
  }
  return blobs;
}

function solveHomography(pairs) {
  const A = Array.from({ length: 8 }, () => new Float64Array(9));
  for (const [u, v, x, y] of pairs) {
    for (const row of [[u, v, 1, 0, 0, 0, -u * x, -v * x, x], [0, 0, 0, u, v, 1, -u * y, -v * y, y]]) {
      for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) A[i][j] += row[i] * row[j];
    }
  }
  for (let i = 0; i < 8; i++) {
    let p = i;
    for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-12) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < 8; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let j = i; j < 9; j++) A[r][j] -= f * A[i][j];
    }
  }
  return A.map((row, i) => row[8] / row[i]);
}

function project(m, u, v) {
  const k = m[6] * u + m[7] * v + 1;
  return [(m[0] * u + m[1] * v + m[2]) / k, (m[3] * u + m[4] * v + m[5]) / k];
}

function cellSize(m, u, v) {
  const [x, y] = project(m, u, v), [a, b] = project(m, u + 0.5, v), [c, d] = project(m, u, v + 0.5);
  return [2 * Math.hypot(a - x, b - y), 2 * Math.hypot(c - x, d - y)];
}

function fitHoles(pairs, least) {
  for (let i = 0; i < 4; i++) {
    if (pairs.length < least) return null;
    const m = solveHomography(pairs);
    if (!m) return null;
    const good = pairs.filter(([u, v, x, y]) => {
      const [px, py] = project(m, u, v);
      return Math.hypot(px - x, py - y) < 0.16 * Math.min(...cellSize(m, u, v));
    });
    if (good.length === pairs.length) return m;
    pairs = good;
  }
  return null;
}

function growGrid(blobs, seed) {
  let right = null, down = null;
  for (const b of blobs) {
    if (b === seed || b.n > 2.5 * seed.n || seed.n > 2.5 * b.n) continue;
    const dx = b.x - seed.x, dy = b.y - seed.y, len = Math.hypot(dx, dy);
    if (dx > Math.abs(dy) && (!right || len < Math.hypot(...right))) right = [dx, dy];
    if (dy > Math.abs(dx) && (!down || len < Math.hypot(...down))) down = [dx, dy];
  }
  if (!right || !down) return null;
  const grid = new Map([['0,0', seed]]), used = new Set([seed]);
  const queue = [{ b: seed, i: 0, j: 0, right, down }];
  for (const q of queue) {
    for (const [di, dj] of NEAR) {
      const i = q.i + di, j = q.j + dj;
      if (grid.has(`${i},${j}`)) continue;
      const v = di ? q.right : q.down, s = di + dj, reach = 0.3 * Math.hypot(...v);
      const x = q.b.x + s * v[0], y = q.b.y + s * v[1];
      let hit = null, dist = reach;
      for (const b of blobs) {
        const e = Math.hypot(b.x - x, b.y - y);
        if (e < dist && !used.has(b) && b.n < 2.5 * q.b.n && q.b.n < 2.5 * b.n) { hit = b; dist = e; }
      }
      if (!hit) continue;
      const step = [s * (hit.x - q.b.x), s * (hit.y - q.b.y)];
      grid.set(`${i},${j}`, hit);
      used.add(hit);
      queue.push({ b: hit, i, j, right: di ? step : q.right, down: dj ? step : q.down });
    }
  }
  return queue;
}

function boardScore(d, w, h, m) {
  const pixel = (u, v) => {
    const [x, y] = project(m, u, v).map(Math.round);
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    const i = (y * w + x) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  };
  const face = Array.from({ length: 8 }, (_, c) => Array.from({ length: 7 }, (_, r) => {
    const p = pixel(c - 0.5, r - 0.5);
    return p && p[2] > 5 && p[2] > 1.1 * Math.max(p[0], p[1]) ? p : null;
  }));
  let score = face.flat().filter(Boolean).length;
  for (let c = 0; c < 7; c++) for (let r = 0; r < 6; r++) {
    const p = pixel(c, r), around = [face[c][r], face[c + 1][r], face[c][r + 1], face[c + 1][r + 1]].filter(Boolean);
    if (p && around.length > 1 && around.every((q) => Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) > 0.35 * q[2])) score++;
  }
  return score;
}

function findBoard(blobs, last, d, w, h) {
  let best = null, top = -Infinity;
  const left = new Set(blobs);
  for (const seed of blobs) {
    if (!left.has(seed)) continue;
    const grid = growGrid(blobs, seed);
    if (!grid || grid.length < 16) continue;
    const all = fitHoles(grid.map((q) => [q.i, q.j, q.b.x, q.b.y]), 16);
    if (!all) continue;
    const is = grid.map((q) => q.i), js = grid.map((q) => q.j), tries = [];
    for (let a = Math.min(...is) - 3; a <= Math.max(...is); a++) for (let b = Math.min(...js) - 3; b <= Math.max(...js); b++) {
      const inside = grid.filter((q) => q.i >= a && q.i < a + 7 && q.j >= b && q.j < b + 6);
      if (inside.length < 16) continue;
      const m = fitHoles(inside.map((q) => [q.i - a, q.j - b, q.b.x, q.b.y]), 16);
      const near = grid.filter((q) => q.i >= a - 1 && q.i < a + 8 && q.j >= b - 1 && q.j < b + 7).length;
      if (m) tries.push({ m, score: boardScore(d, w, h, m) + 2 * inside.length - near });
    }
    tries.sort((a, b) => b.score - a.score);
    if (!tries.length || tries[0].score < 96 || (tries[1] && tries[1].score > tries[0].score - 5)) continue;
    for (const q of grid) left.delete(q.b);
    const m = tries[0].m;
    const [x, y] = project(m, 3, 2.5);
    const [lx, ly] = last ? project(last, 3, 2.5) : [x, y];
    const jump = Math.hypot(x - lx, y - ly);
    if (last && jump > 2 * Math.min(...cellSize(last, 3, 2.5))) continue;
    const s = last ? -jump : grid.reduce((n, q) => n + q.b.n, 0);
    if (s > top) { best = m; top = s; }
  }
  return best;
}

function followBoard(blobs, m) {
  const typical = blobs.map((b) => b.n).sort((a, b) => a - b)[blobs.length >> 1];
  for (let pass = 0; pass < 2; pass++) {
    const pairs = [];
    let outside = 0;
    for (let c = -1; c < 8; c++) for (let r = -1; r < 7; r++) {
      const [x, y] = project(m, c, r), reach = 0.45 * Math.min(...cellSize(m, c, r));
      let hit = null, dist = reach;
      for (const b of blobs) {
        const e = Math.hypot(b.x - x, b.y - y);
        if (e < dist && b.n < 2.5 * typical && typical < 2.5 * b.n) { hit = b; dist = e; }
      }
      if (!hit) continue;
      if (c < 0 || c > 6 || r < 0 || r > 5) outside++;
      else pairs.push([c, r, hit.x, hit.y]);
    }
    if (outside > 1) return null;
    m = fitHoles(pairs, 20);
    if (!m) return null;
  }
  return m;
}

function trackBoard(d, w, h, last) {
  const every = [];
  for (let i = 0; i < MASKS.length; i++) {
    const at = (maskAt + i) % MASKS.length;
    const blobs = holeBlobs(d, w, h, MASKS[at]);
    const m = findBoard(blobs, last, d, w, h) || (last && blobs.length ? followBoard(blobs, last) : null);
    if (m) { maskAt = at; return m; }
    for (const b of blobs) if (!every.some((e) => Math.hypot(e.x - b.x, e.y - b.y) < 0.35 * Math.sqrt(b.n))) every.push(b);
  }
  return findBoard(every, last, d, w, h);
}
