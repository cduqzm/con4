const DISC_SHARE = 0.45;

function ramp(x, a, b) { return Math.min(1, Math.max(0, (x - a) / (b - a))); }

function blueCast(d, w, h, spots) {
  const ratios = [];
  for (const { x, y, rx, ry } of spots) for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    const px = Math.round(x + i * rx * 0.3), py = Math.round(y + j * ry * 0.3);
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const p = (py * w + px) * 4, max = Math.max(d[p], d[p + 1], d[p + 2]);
    if (max > 60 && max < 250 && Math.min(d[p], d[p + 1], d[p + 2]) > 0.7 * max) ratios.push(2 * d[p + 2] / (d[p] + d[p + 1]));
  }
  if (ratios.length < 40) return 1;
  return Math.min(1.12, Math.max(0.8, ratios.sort((a, b) => a - b)[ratios.length >> 1]));
}

function hueSat(R, G, B, veil) {
  const max = Math.max(R, G, B), min = Math.min(R, G, B), span = max - min;
  if (!span || max === B) return [180, 0];
  return [max === R ? 60 * ((G - B) / span) : 60 * (2 + (B - R) / span), span / (max - Math.min(veil, 0.9 * min))];
}

function tint(R, G, B, floor, veil, cast) {
  const max = Math.max(R, G, B);
  if (max < floor) return 0;
  if (max > 245 && max - Math.min(R, G, B) < 10) return 2;
  if (max === B) return 0;
  const haze = max > 180 ? veil : 0;
  const [hue, pure] = hueSat(R, G, B, 0), [, sat] = hueSat(R, G, B, haze);
  if (hue < -20) return 0;
  if (hue > 9 && hue < 33) return max > 130 ? ramp(pure, 0.88, 0.94) * (hue < 16 ? -1 : 1) : 0;
  if (hue > 3 && hue <= 9) return -ramp(pure, 0.68, 0.8);
  if (hue <= 3 && max > 245) return -ramp(sat, 0.2, 0.34);
  if (hue < -13) return -ramp(sat, 0.68, 0.8);
  if (hue <= 3) return -(max > 180 ? ramp(sat, 0.28, 0.42) : ramp(sat, 0.45, 0.6));
  const [h, yellow] = hueSat(R, G, B / cast, haze);
  if (h > 80) return 0;
  if (h < 40 && max < 245) return ramp(yellow, 0.6, 0.75);
  if (max > 200 && h > 52) return ramp(yellow, 0.08, 0.18);
  return max < 120 ? ramp(yellow, 0.4, 0.55) : ramp(yellow, 0.2, 0.34);
}

function readHole(d, w, h, { x, y, rx, ry }, floor, veil, cast) {
  let red = 0, yellow = 0, glare = 0, all = 0;
  const xa = Math.max(0, Math.round(x - rx)), xb = Math.min(w - 1, Math.round(x + rx));
  const ya = Math.max(0, Math.round(y - ry)), yb = Math.min(h - 1, Math.round(y + ry));
  for (let j = ya; j <= yb; j++) for (let i = xa; i <= xb; i++) {
    if (((i - x) / rx) ** 2 + ((j - y) / ry) ** 2 > 1) continue;
    const p = (j * w + i) * 4, t = tint(d[p], d[p + 1], d[p + 2], floor, veil, cast);
    all++;
    if (t === 2) glare++;
    else if (t < 0) red -= t;
    else yellow += t;
  }
  const seen = Math.max(all - glare, 0.5 * all, 1);
  return [red / seen, yellow / seen];
}

function bestGrid(holes) {
  const worth = (f) => (f < 0.15 ? -1 : Math.min(1, f) - DISC_SHARE);
  let states = new Map([[0, { sum: 0, grid: [] }]]), free = 0;
  for (let c = 0; c < 7; c++) {
    const next = new Map(), col = [];
    let sum = 0, diff = 0, top = 0;
    const tryColumn = () => {
      top = Math.max(top, sum);
      for (const [k, s] of states) {
        const total = s.sum + sum, old = next.get(k + diff);
        if (!old || total > old.sum) next.set(k + diff, { sum: total, grid: [...s.grid, col.slice()] });
      }
    };
    tryColumn();
    for (let r = 5; r >= 0; r--) {
      const [red, yellow] = holes[c * 6 + r];
      col.push(red > yellow ? 'r' : 'y');
      diff += red > yellow ? 1 : -1;
      sum += worth(Math.max(red, yellow));
      tryColumn();
    }
    free += top;
    states = next;
  }
  const legal = [-1, 0, 1].map((k) => states.get(k)).filter(Boolean).sort((a, b) => b.sum - a.sum)[0];
  const loose = [...states.values()].sort((a, b) => b.sum - a.sum)[0];
  return { grid: loose.grid, legal: legal && free - legal.sum < 0.3 ? legal.grid : null };
}
