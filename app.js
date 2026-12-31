const W = 7, H = 6;
let NAMES = ['red', 'yellow'];
let COLORS = ['var(--red)', 'var(--yellow)'];
let CLS = ['r', 'y'];

const boardEl = document.getElementById('board');
const scoresEl = document.getElementById('scores');
const turnEl = document.getElementById('turn');
const verdictEl = document.getElementById('verdict');
const nextEl = document.getElementById('next');
const movesEl = document.getElementById('moves');
const undoBtn = document.getElementById('undo');
const resetBtn = document.getElementById('reset');
const firstBtn = document.getElementById('first');

const book = Uint8Array.from(atob(BOOK_B64), (c) => c.charCodeAt(0)).buffer;
const workerUrl = URL.createObjectURL(new Blob([`(${solverMain})(self)`], { type: 'text/javascript' }));
let worker = null, busy = false, reqId = 0;
let seq = [], scores = [], lastDrop = -1, first = 0;

const cols = [], cells = [], scoreEls = [];
for (let c = 0; c < W; c++) {
  const col = document.createElement('button');
  col.className = 'col';
  col.type = 'button';
  col.setAttribute('aria-label', `column ${c + 1}`);
  col.addEventListener('click', () => play(c));
  cells.push([]);
  for (let r = 0; r < H; r++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    col.append(cell);
    cells[c].push(cell);
  }
  boardEl.append(col);
  cols.push(col);
  const s = document.createElement('div');
  s.className = 'score';
  scoresEl.append(s);
  scoreEls.push(s);
}

function startWorker() {
  if (worker) worker.terminate();
  worker = new Worker(workerUrl);
  worker.postMessage({ book: book.slice(0) });
  worker.onmessage = (e) => {
    const { id, col, score, done } = e.data;
    if (id !== reqId) return;
    if (done) { busy = false; renderScores(); return; }
    scores[col] = score;
    renderScores();
  };
}

function state() {
  const grid = Array.from({ length: W }, () => []);
  let win = null;
  for (let i = 0; i < seq.length; i++) {
    const c = seq[i], p = i % 2;
    grid[c].push(p);
    const line = fourAt(grid, c, grid[c].length - 1, p);
    if (line) { win = { player: p, line, at: i }; break; }
  }
  return { grid, win, full: seq.length === W * H };
}

function fourAt(grid, c, r, p) {
  for (const [dc, dr] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const line = [[c, r]];
    for (const k of [1, -1]) {
      let x = c + dc * k, y = r + dr * k;
      while (x >= 0 && x < W && grid[x][y] === p) { line.push([x, y]); x += dc * k; y += dr * k; }
    }
    if (line.length >= 4) return line;
  }
  return null;
}

function setFirst(f) {
  if (f === first) return false;
  first = f;
  NAMES.reverse(); COLORS.reverse(); CLS.reverse();
  return true;
}

function play(c) {
  const { grid, win } = state();
  if (win || grid[c].length >= H) return;
  seq.push(c);
  lastDrop = c;
  update();
}

function update() {
  const st = state();
  if (st.win) seq = seq.slice(0, st.win.at + 1);
  movesEl.value = seq.map((c) => c + 1).join('');
  movesEl.removeAttribute('aria-invalid');
  history.replaceState(null, '', seq.length ? `#${movesEl.value}` : location.pathname);
  scores = new Array(W).fill(undefined);
  reqId++;
  if (!st.win && !st.full) {
    if (busy) startWorker();
    busy = true;
    worker.postMessage({ id: reqId, seq });
  } else busy = false;
  renderBoard(st);
  renderScores();
}

function renderBoard({ grid, win }) {
  const winSet = new Set(win ? win.line.map(([c, r]) => c * H + r) : []);
  for (let c = 0; c < W; c++) {
    for (let r = 0; r < H; r++) {
      const cell = cells[c][r];
      const p = grid[c][r];
      let disc = cell.firstChild;
      if (p === undefined) { if (disc) disc.remove(); continue; }
      const cls = `disc ${CLS[p]}${win && !winSet.has(c * H + r) ? ' dim' : ''}`;
      if (!disc || disc.classList.contains('ghost')) {
        if (disc) disc.remove();
        disc = document.createElement('div');
        disc.style.setProperty('--fall', c === lastDrop ? H - r : 0);
        cell.append(disc);
      }
      disc.className = cls;
    }
    cols[c].disabled = !!win || grid[c].length >= H;
  }
  lastDrop = -1;
  undoBtn.disabled = !seq.length;
  firstBtn.disabled = !!seq.length;
  firstBtn.textContent = `${NAMES[0]} starts`;
}

function movesToWin(score, moves) {
  return ((43 - moves) >> 1) - score + 1;
}

function renderScores() {
  const { grid, win, full } = state();
  const me = seq.length % 2;
  const known = scores.filter((s) => s !== undefined);
  const best = known.length && !busy ? Math.max(...known) : null;

  turnEl.style.setProperty('--who', COLORS[win ? win.player : me]);
  nextEl.style.color = COLORS[me];
  nextEl.textContent = '';
  for (let c = 0; c < W; c++) {
    const el = scoreEls[c], s = scores[c];
    el.textContent = s === undefined || s === null ? '' : s > 0 ? `+${s}` : `${s}`;
    el.className = 'score' + (s > 0 ? ' win' : '') + (best !== null && s === best ? ' best' : '');
    el.style.setProperty('--best', COLORS[me]);
    el.title = s === undefined || s === null ? '' : s > 0 ? `${NAMES[me]} wins in ${movesToWin(s, seq.length)}` : s < 0 ? `${NAMES[1 - me]} wins in ${movesToWin(-s, seq.length + 1)}` : 'draw';
    const top = grid[c].length;
    const ghostCell = top < H ? cells[c][top] : null;
    if (ghostCell) {
      const g = ghostCell.firstChild;
      const want = best !== null && s === best;
      if (want && !g) {
        const d = document.createElement('div');
        d.className = `disc ghost ${CLS[me]}`;
        ghostCell.append(d);
      } else if (!want && g) g.remove();
    }
  }

  if (win) {
    turnEl.textContent = `${NAMES[win.player]} won`;
    verdictEl.textContent = `in ${seq.length} moves`;
  } else if (full) {
    turnEl.textContent = 'draw';
    turnEl.style.setProperty('--who', 'transparent');
    verdictEl.textContent = 'board full';
  } else {
    turnEl.textContent = `${NAMES[me]} to play`;
    if (best === null) verdictEl.textContent = 'solving…';
    else {
      const bc = scores.map((s, c) => (s === best ? c + 1 : 0)).filter(Boolean);
      nextEl.textContent = bc.reduce((a, b) => (Math.abs(b - 4) < Math.abs(a - 4) ? b : a));
      const bestCols = bc.length > 1 ? `${bc.slice(0, -1).join(', ')} or ${bc[bc.length - 1]}` : `${bc[0]}`;
      const result = best > 0 ? `${NAMES[me]} wins in ${movesToWin(best, seq.length)}`
        : best < 0 ? `${NAMES[1 - me]} wins in ${movesToWin(-best, seq.length + 1)}`
        : 'draw with best play';
      verdictEl.textContent = `${result} · play ${bestCols}`;
    }
  }
}

function load(text) {
  const next = [];
  const h = new Array(W).fill(0);
  for (const ch of text.trim()) {
    const c = ch.charCodeAt(0) - 49;
    if (c < 0 || c >= W || h[c] >= H) return false;
    h[c]++;
    next.push(c);
  }
  seq = next;
  return true;
}

movesEl.addEventListener('input', () => {
  const before = seq.slice();
  if (load(movesEl.value)) {
    const caret = movesEl.selectionStart;
    if (seq.length === before.length + 1 && seq.slice(0, -1).join() === before.join()) lastDrop = seq[seq.length - 1];
    update();
    movesEl.setSelectionRange(caret, caret);
  } else {
    movesEl.setAttribute('aria-invalid', 'true');
  }
});

undoBtn.addEventListener('click', () => { seq.pop(); update(); });
resetBtn.addEventListener('click', () => { seq = []; update(); });
firstBtn.addEventListener('click', () => { setFirst(1 - first); update(); });

document.addEventListener('keydown', (e) => {
  if (e.target === movesEl || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key >= '1' && e.key <= '7') play(+e.key - 1);
  else if (e.key === 'Backspace' && seq.length) { seq.pop(); update(); }
});

startWorker();
load(decodeURIComponent(location.hash.slice(1)));
update();
