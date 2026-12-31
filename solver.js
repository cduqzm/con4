function solverMain(self) {
  const W = 7, H = 6, SIZE = 42;
  const LO = 0x0fffffff;
  const MIN_SCORE = -18, MAX_SCORE = 18;
  const ORDER = [3, 2, 4, 1, 5, 0, 6];

  let BOARD_LO = 0, BOARD_HI = 0, BOTTOM_LO = 0, BOTTOM_HI = 0;
  const COL_LO = [], COL_HI = [];
  for (let c = 0; c < W; c++) {
    const lo = c < 4 ? 0x3f << (7 * c) : 0;
    const hi = c < 4 ? 0 : 0x3f << (7 * (c - 4));
    COL_LO.push(lo); COL_HI.push(hi);
    BOARD_LO |= lo; BOARD_HI |= hi;
    if (c < 4) BOTTOM_LO |= 1 << (7 * c); else BOTTOM_HI |= 1 << (7 * (c - 4));
  }

  const TT_SIZE = 8388593;
  const ttKey = new Uint32Array(TT_SIZE);
  const ttVal = new Int8Array(TT_SIZE);
  function ttPut(lo, hi, v) {
    const i = (hi * 268435456 + lo) % TT_SIZE;
    ttKey[i] = ((hi << 28) | lo) >>> 0;
    ttVal[i] = v;
  }
  function ttGet(lo, hi) {
    const i = (hi * 268435456 + lo) % TT_SIZE;
    return ttKey[i] === (((hi << 28) | lo) >>> 0) ? ttVal[i] : 0;
  }

  function pop(x) {
    x = x - ((x >>> 1) & 0x55555555);
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
  }

  let RLO = 0, RHI = 0;
  function winPos(pl, ph, ml, mh) {
    let rl = 0, rh = 0;
    for (let d = 0; d < 4; d++) {
      const s = d === 0 ? 1 : d === 1 ? 7 : d === 2 ? 6 : 8;
      const l1 = (pl << s) & LO, h1 = (ph << s) | (pl >>> (28 - s));
      const l2 = (pl << 2 * s) & LO, h2 = (ph << 2 * s) | (pl >>> (28 - 2 * s));
      const l3 = (pl << 3 * s) & LO, h3 = (ph << 3 * s) | (pl >>> (28 - 3 * s));
      const r1l = ((pl >>> s) | (ph << (28 - s))) & LO, r1h = ph >>> s;
      if (d === 0) {
        rl |= l1 & l2 & l3; rh |= h1 & h2 & h3;
        continue;
      }
      const r2l = ((pl >>> 2 * s) | (ph << (28 - 2 * s))) & LO, r2h = ph >>> 2 * s;
      const r3l = ((pl >>> 3 * s) | (ph << (28 - 3 * s))) & LO, r3h = ph >>> 3 * s;
      let pL = l1 & l2, pH = h1 & h2;
      rl |= pL & (l3 | r1l); rh |= pH & (h3 | r1h);
      pL = r1l & r2l; pH = r1h & r2h;
      rl |= pL & (l1 | r3l); rh |= pH & (h1 | r3h);
    }
    RLO = rl & (BOARD_LO ^ ml);
    RHI = rh & (BOARD_HI ^ mh);
  }

  let bookDepth = -1, bookSize = 0, bookKeys = null, bookVals = null;
  function loadBook(buf) {
    const b = new Uint8Array(buf);
    bookSize = buf.byteLength - 6;
    bookSize /= b[3] + 1;
    bookKeys = new Uint16Array(buf.slice(6, 6 + bookSize * 2));
    bookVals = new Uint8Array(buf, 6 + bookSize * 2, bookSize);
    bookDepth = b[2];
  }
  function colBits(l, h, c) { return c < 4 ? (l >>> (7 * c)) & 0x7f : (h >>> (7 * (c - 4))) & 0x7f; }
  function key3Part(key, cl, ch, ml, mh, c) {
    const m = colBits(ml, mh, c), p = colBits(cl, ch, c);
    for (let b = 1; b & m; b <<= 1) key = key * 3 + (b & p ? 1 : 2);
    return key * 3;
  }
  function bookGet(cl, ch, ml, mh) {
    let f = 0, r = 0;
    for (let c = 0; c < W; c++) f = key3Part(f, cl, ch, ml, mh, c);
    for (let c = W - 1; c >= 0; c--) r = key3Part(r, cl, ch, ml, mh, c);
    const k = (f < r ? f : r) / 3;
    const i = k % bookSize;
    return bookKeys[i] === k % 65536 ? bookVals[i] : 0;
  }

  let nodes = 0;
  const sortCol = [], sortScore = [];
  for (let i = 0; i <= SIZE; i++) { sortCol.push(new Int8Array(W)); sortScore.push(new Int8Array(W)); }

  function negamax(cl, ch, ml, mh, moves, alpha, beta) {
    nodes++;
    const posl = (ml + BOTTOM_LO) & BOARD_LO, posh = (mh + BOTTOM_HI) & BOARD_HI;
    winPos(cl ^ ml, ch ^ mh, ml, mh);
    const owl = RLO, owh = RHI;
    let nl = posl, nh = posh;
    const fl = posl & owl, fh = posh & owh;
    if (fl | fh) {
      if ((fl & (fl - 1)) | (fh & (fh - 1)) || (fl && fh)) return -((SIZE - moves) >> 1);
      nl = fl; nh = fh;
    }
    nl &= ~((owl >>> 1) | ((owh & 1) << 27));
    nh &= ~(owh >>> 1);
    if (!(nl | nh)) return -((SIZE - moves) >> 1);
    if (moves >= SIZE - 2) return 0;

    let min = -((SIZE - 2 - moves) >> 1);
    if (alpha < min) { alpha = min; if (alpha >= beta) return alpha; }
    let max = (SIZE - 1 - moves) >> 1;
    const v = ttGet(cl + ml, ch + mh);
    if (v) {
      if (v > MAX_SCORE - MIN_SCORE + 1) {
        min = v + 2 * MIN_SCORE - MAX_SCORE - 2;
        if (alpha < min) { alpha = min; if (alpha >= beta) return alpha; }
      } else {
        max = v + MIN_SCORE - 1;
      }
    }
    if (beta > max) { beta = max; if (alpha >= beta) return beta; }
    if (moves <= bookDepth) {
      const bv = bookGet(cl, ch, ml, mh);
      if (bv) return bv + MIN_SCORE - 1;
    }

    const sc = sortCol[moves], ss = sortScore[moves];
    let n = 0;
    for (let i = W - 1; i >= 0; i--) {
      const c = ORDER[i];
      const bl = nl & COL_LO[c], bh = nh & COL_HI[c];
      if (!(bl | bh)) continue;
      winPos(cl | bl, ch | bh, ml, mh);
      const s = pop(RLO) + pop(RHI);
      let p = n++;
      while (p && ss[p - 1] > s) { ss[p] = ss[p - 1]; sc[p] = sc[p - 1]; p--; }
      ss[p] = s; sc[p] = c;
    }
    const cols = [];
    for (let k = n - 1; k >= 0; k--) cols.push(sc[k]);
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k];
      const bl = posl & COL_LO[c], bh = posh & COL_HI[c];
      const score = -negamax(cl ^ ml, ch ^ mh, ml | bl, mh | bh, moves + 1, -beta, -alpha);
      if (score >= beta) { ttPut(cl + ml, ch + mh, score + MAX_SCORE - 2 * MIN_SCORE + 2); return score; }
      if (score > alpha) alpha = score;
    }
    ttPut(cl + ml, ch + mh, alpha - MIN_SCORE + 1);
    return alpha;
  }

  function canWinNext(cl, ch, ml, mh) {
    winPos(cl, ch, ml, mh);
    return (RLO & ((ml + BOTTOM_LO) & BOARD_LO)) | (RHI & ((mh + BOTTOM_HI) & BOARD_HI));
  }

  function solve(cl, ch, ml, mh, moves) {
    if (canWinNext(cl, ch, ml, mh)) return (SIZE + 1 - moves) >> 1;
    let min = -((SIZE - moves) >> 1), max = (SIZE + 1 - moves) >> 1;
    while (min < max) {
      let med = min + Math.trunc((max - min) / 2);
      if (med <= 0 && Math.trunc(min / 2) < med) med = Math.trunc(min / 2);
      else if (med >= 0 && Math.trunc(max / 2) > med) med = Math.trunc(max / 2);
      const r = negamax(cl, ch, ml, mh, moves, med, med + 1);
      if (r <= med) max = r; else min = r;
    }
    return min;
  }

  function fromSeq(seq) {
    let cl = 0, ch = 0, ml = 0, mh = 0;
    const heights = [0, 0, 0, 0, 0, 0, 0];
    for (const c of seq) {
      const bl = c < 4 ? 1 << (7 * c + heights[c]) : 0;
      const bh = c < 4 ? 0 : 1 << (7 * (c - 4) + heights[c]);
      heights[c]++;
      cl ^= ml; ch ^= mh; ml |= bl; mh |= bh;
    }
    return { cl, ch, ml, mh, moves: seq.length, heights };
  }

  function analyze(seq, onColumn) {
    const p = fromSeq(seq);
    const scores = [null, null, null, null, null, null, null];
    winPos(p.cl, p.ch, p.ml, p.mh);
    const wl = RLO, wh = RHI;
    for (const c of ORDER) {
      if (p.heights[c] >= H) continue;
      const bl = c < 4 ? 1 << (7 * c + p.heights[c]) : 0;
      const bh = c < 4 ? 0 : 1 << (7 * (c - 4) + p.heights[c]);
      let s;
      if ((wl & bl) | (wh & bh)) s = (SIZE + 1 - p.moves) >> 1;
      else s = -solve(p.cl ^ p.ml, p.ch ^ p.mh, p.ml | bl, p.mh | bh, p.moves + 1);
      scores[c] = s;
      if (onColumn) onColumn(c, s);
    }
    return scores;
  }

  const api = { analyze, loadBook, solve: (seq) => { const p = fromSeq(seq); return solve(p.cl, p.ch, p.ml, p.mh, p.moves); }, nodes: () => nodes };
  if (self) {
    self.onmessage = (e) => {
      if (e.data.book) { loadBook(e.data.book); return; }
      const { id, seq } = e.data;
      analyze(seq, (col, score) => self.postMessage({ id, col, score }));
      self.postMessage({ id, done: true });
    };
  }
  return api;
}

if (typeof module !== 'undefined') module.exports = solverMain;
