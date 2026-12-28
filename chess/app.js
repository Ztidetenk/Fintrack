import { Chess } from './vendor/chess.js';
import { pieceSVG } from './pieces.js';

const $ = (id) => document.getElementById(id);
const FILES = 'abcdefgh';
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const SIDE = { w: 'White', b: 'Black' };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const SAVE_KEY = 'tabletop-chess';
const other = (c) => (c === 'w' ? 'b' : 'w');

const store = {
  get() { try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch { return null; } },
  set(v) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(v)); } catch { /* private mode: play on unsaved */ } },
};

/* ---------- State ---------- */

const chess = new Chess();
let game = null;         // saved to localStorage; see newGame()
let sound = true;
let selected = null;     // square name
let targets = new Map(); // square -> legal moves landing there
let flipped = false;     // Black at the bottom (side-by-side mode only)
let promo = null;        // { from, to } while choosing a piece
let resignArmed = null;  // colour that tapped Resign once
let paused = false;
let lastTick = 0;
let flipTimer = 0;
let armTimer = 0;

function newGame(seating, time) {
  const [min, inc] = time.split('+').map(Number);
  game = {
    seating, time,
    inc: inc * 1000,
    clocks: min ? { w: min * 60000, b: min * 60000 } : null,
    clockLog: [],   // clocks before each move, so Undo gives the time back
    moves: [],      // SAN
    result: null,   // { winner: 'w' | 'b' | null, reason }
    drawOffer: null,
  };
  chess.reset();
  resetView();
}

function resetView() {
  clearTimeout(flipTimer);
  clearSelection();
  disarm();
  promo = null;
  paused = false;
  flipped = wantFlip();
  $('setup').hidden = true;
  $('game').hidden = false;
  lastTick = performance.now();
  save();
  render();
  keepAwake();
}

const save = () => store.set({ game, sound });
const wantFlip = () => game.seating === 'pass' && !game.result && chess.turn() === 'b';
const clockRunning = () =>
  game?.clocks && !game.result && !paused && game.moves.length > 0 && !$('menu').open && !$('game').hidden;

/* ---------- Playing ---------- */

function select(square) {
  selected = square;
  targets = new Map();
  for (const m of chess.moves({ square, verbose: true })) {
    targets.set(m.to, [...(targets.get(m.to) ?? []), m]);
  }
}
function clearSelection() { selected = null; targets = new Map(); }

const canPlay = () => game && !game.result && !paused && !promo && flipped === wantFlip();
const isMine = (square) => chess.get(square)?.color === chess.turn();

function tryMove(from, to) {
  if (selected !== from) select(from);
  const options = targets.get(to);
  if (!options) return false;
  if (options[0].promotion) { promo = { from, to, openedAt: performance.now() }; render(); }
  else play({ from, to });
  return true;
}

function play(move) {
  tick();
  if (game.result) return; // the flag fell on this very tap
  const mover = chess.turn();
  const done = chess.move(move);
  if (game.clocks) {
    game.clockLog.push({ ...game.clocks });
    if (game.moves.length > 0) game.clocks[mover] += game.inc;
  }
  game.moves.push(done.san);
  if (game.drawOffer !== mover) game.drawOffer = null; // moving declines an offer made to you
  promo = null;
  clearSelection();
  disarm();
  click(done.captured ? 'take' : 'move');

  if (chess.isCheckmate()) finish(mover, 'Checkmate');
  else if (chess.isStalemate()) finish(null, 'Stalemate');
  else if (chess.isInsufficientMaterial()) finish(null, 'Not enough pieces to win');
  else if (chess.isThreefoldRepetition()) finish(null, 'Same position three times');
  else if (chess.isDrawByFiftyMoves()) finish(null, '50 moves without progress');
  else { save(); render(); turnBoard(); }
  $('live').textContent = `${SIDE[mover]}: ${done.san}. ${game.result ? game.result.reason : SIDE[chess.turn()] + ' to move.'}`;
}

function turnBoard() {
  clearTimeout(flipTimer);
  if (flipped === wantFlip()) return;
  flipTimer = setTimeout(() => { flipped = wantFlip(); render(); }, 550);
}

function finish(winner, reason) {
  game.result = { winner, reason };
  game.drawOffer = null;
  promo = null;
  clearSelection();
  disarm();
  clearTimeout(flipTimer);
  click('end');
  save();
  render();
}

function undo() {
  if (!game.moves.length || game.result) return;
  chess.undo();
  game.moves.pop();
  if (game.clocks) game.clocks = game.clockLog.pop();
  game.drawOffer = null;
  promo = null;
  clearSelection();
  save();
  render();
  turnBoard();
}

function disarm() { resignArmed = null; clearTimeout(armTimer); }

function act(color, action) {
  if (action !== 'resign') disarm();
  switch (action) {
    case 'undo': return undo();
    case 'offer':
      game.drawOffer = game.drawOffer === color ? null : color;
      break;
    case 'accept': return finish(null, 'Agreed');
    case 'decline': game.drawOffer = null; break;
    case 'resign':
      if (resignArmed === color) return finish(other(color), `${SIDE[color]} resigned`);
      disarm();
      resignArmed = color;
      armTimer = setTimeout(() => { resignArmed = null; renderPanels(); }, 3000);
      break;
    case 'rematch': return newGame(game.seating, game.time);
    case 'menu': return openMenu(color);
  }
  save();
  renderPanels();
}

/* ---------- Clock ---------- */

function tick() {
  const now = performance.now();
  const elapsed = now - lastTick;
  lastTick = now;
  if (!clockRunning()) return;
  const c = chess.turn();
  game.clocks[c] = Math.max(0, game.clocks[c] - elapsed);
  if (game.clocks[c] > 0) return;
  // Running out only loses if the opponent has something left to win with.
  const canWin = chess.board().flat().some((p) => p && p.color !== c && p.type !== 'k');
  if (canWin) finish(other(c), 'Out of time');
  else finish(null, 'Out of time, but a lone king can’t win');
}

function clockText(ms) {
  if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function renderClocks() {
  if (!game?.clocks) return;
  for (const c of 'wb') {
    const el = $(`panel-${c}`).querySelector('.clock');
    if (!el) continue;
    const text = clockText(game.clocks[c]);
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('low', game.clocks[c] < 20000);
  }
}

setInterval(() => { tick(); renderClocks(); }, 100);

function pause() {
  if (!clockRunning()) return;
  tick();
  if (game.result) return;
  paused = true;
  save();
  render();
}

/* ---------- Drawing ---------- */

const board = $('board');
const squares = {};
const pieces = new Map(); // square -> element

const toXY = (square) => {
  const x = FILES.indexOf(square[0]);
  const y = 8 - Number(square[1]);
  return flipped ? [7 - x, 7 - y] : [x, y];
};
const fromXY = (x, y) => (flipped ? FILES[7 - x] + (y + 1) : FILES[x] + (8 - y));
const place = (el, [x, y]) => { el.style.transform = `translate(${x * 100}%, ${y * 100}%)`; };

for (let i = 0; i < 64; i++) {
  const name = FILES[i % 8] + (8 - (i >> 3));
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sq' + ((i + (i >> 3)) % 2 ? ' dark' : '');
  b.dataset.square = name;
  b.tabIndex = name === 'e2' ? 0 : -1;
  squares[name] = b;
  board.append(b);
}

function renderSquares() {
  const last = chess.history({ verbose: true }).at(-1);
  const inCheck = chess.inCheck();
  for (const [name, el] of Object.entries(squares)) {
    const [x, y] = toXY(name);
    el.style.left = `${x * 12.5}%`;
    el.style.top = `${y * 12.5}%`;
    const p = chess.get(name);
    el.classList.toggle('last', !!last && (last.from === name || last.to === name));
    el.classList.toggle('sel', selected === name);
    el.classList.toggle('can', targets.has(name) && !targets.get(name)[0].captured);
    el.classList.toggle('take', targets.has(name) && !!targets.get(name)[0].captured);
    el.classList.toggle('check', inCheck && p?.type === 'k' && p.color === chess.turn());
    el.setAttribute('aria-label',
      `${name}${p ? `, ${SIDE[p.color].toLowerCase()} ${NAMES[p.type]}` : ''}${targets.has(name) ? ', legal move' : ''}`);
    el.innerHTML = (y === 7 ? `<span class="coord file">${name[0]}</span>` : '')
      + (x === 0 ? `<span class="coord rank">${name[1]}</span>` : '');
  }
}

// Match the pieces on screen to the position, reusing elements so moves slide.
function renderPieces() {
  const want = new Map();
  for (const p of chess.board().flat()) if (p) want.set(p.square, p.color + p.type);

  const spare = [];
  for (const [sq, el] of pieces) {
    if (want.get(sq) !== el.dataset.kind) { pieces.delete(sq); spare.push(el); }
  }
  for (const [sq, kind] of want) {
    if (pieces.has(sq)) continue;
    const i = spare.findIndex((el) => el.dataset.kind === kind);
    let el;
    if (i >= 0) [el] = spare.splice(i, 1);
    else {
      el = document.createElement('div');
      el.className = `piece ${kind[0]}`;
      el.dataset.kind = kind;
      el.innerHTML = pieceSVG(kind[0], kind[1]);
      board.append(el);
    }
    pieces.set(sq, el);
  }
  spare.forEach((el) => el.remove());
  for (const [sq, el] of pieces) if (!el.classList.contains('drag')) place(el, toXY(sq));
}

function takenBy(color) {
  const foe = other(color);
  const count = { w: {}, b: {} };
  const points = { w: 0, b: 0 };
  for (const p of chess.board().flat()) {
    if (!p || p.type === 'k') continue;
    count[p.color][p.type] = (count[p.color][p.type] ?? 0) + 1;
    points[p.color] += VALUE[p.type];
  }
  // Count real captures: a promoted pawn has left the board without being taken.
  const captured = { q: 0, r: 0, b: 0, n: 0, p: 0 };
  for (const m of chess.history({ verbose: true })) if (m.color === color && m.captured) captured[m.captured]++;
  const icons = [...'qrbnp'].flatMap((t) =>
    Array.from({ length: captured[t] }, (_, i) => pieceSVG(foe, t, i ? '' : 'first'))).join('');
  const lead = points[color] - points[foe];
  return icons + (lead > 0 ? `<b>+${lead}</b>` : '');
}

function statusFor(color) {
  const { result, drawOffer } = game;
  if (result) {
    const title = !result.winner ? 'Draw' : result.winner === color ? 'You win' : 'You lose';
    return [title, result.reason];
  }
  if (drawOffer === other(color)) return ['Draw offered', ''];
  if (drawOffer === color) return ['Draw offer sent', ''];
  if (chess.turn() === color) return chess.inCheck() ? ['Check', '', 'check'] : ['Your move', ''];
  const san = game.moves.at(-1);
  return [san ? `Played ${san}` : 'Waiting', ''];
}

function renderPanels() {
  for (const color of 'wb') {
    const panel = $(`panel-${color}`);
    const { result, drawOffer } = game;
    const asked = drawOffer === other(color);
    const on = !result && chess.turn() === color;
    const [title, reason, cls = ''] = statusFor(color);
    const btn = (action, label, extra = '') => `<button type="button" data-act="${action}" ${extra}>${label}</button>`;

    let actions;
    if (result) actions = btn('rematch', 'Play again', 'class="strong"') + btn('menu', 'Menu');
    else if (asked) actions = btn('accept', 'Accept draw', 'class="strong"') + btn('decline', 'Decline');
    else {
      const armed = resignArmed === color;
      actions = btn('undo', 'Undo', game.moves.length ? '' : 'disabled')
        + btn('offer', drawOffer === color ? 'Cancel' : 'Draw', game.moves.length ? '' : 'disabled')
        + btn('resign', armed ? 'Sure?' : 'Resign', armed ? 'class="danger"' : game.moves.length ? '' : 'disabled')
        + btn('menu', 'Menu');
    }

    const focused = panel.contains(document.activeElement) && document.activeElement.dataset.act;
    panel.className = `panel${on ? ' on' : ''}${result ? ' over' : ''}${asked ? ' asked' : ''}`;
    panel.innerHTML = `
      <div class="head">
        <div class="clock">${game.clocks ? '' : SIDE[color]}</div>
        <div class="info">
          <div class="status ${cls}">${title}</div>
          ${reason ? `<div class="reason">${reason}</div>` : ''}
          <div class="taken">${takenBy(color)}</div>
        </div>
      </div>
      <div class="actions">${actions}</div>`;
    if (focused) panel.querySelector(`[data-act="${focused}"]`)?.focus();
  }
  renderClocks();
}

function renderPromo() {
  const el = $('promo');
  el.hidden = !promo;
  if (!promo) return;
  const c = chess.turn();
  const rot = game.seating === 'table' && c === 'b' ? ' rot' : '';
  el.innerHTML = `<div class="promo-row${rot}" role="group" aria-label="Promote to">${
    ['q', 'r', 'b', 'n'].map((t) => `<button type="button" data-promo="${t}" aria-label="${NAMES[t]}">${pieceSVG(c, t)}</button>`).join('')
  }</div>`;
}

function render() {
  const g = $('game');
  const bottom = flipped ? 'b' : 'w';
  g.classList.toggle('table', game.seating === 'table');
  g.classList.toggle('flipped', flipped);
  g.classList.toggle('move-bottom', !game.result && chess.turn() === bottom);
  g.classList.toggle('move-top', !game.result && chess.turn() !== bottom);
  renderSquares();
  renderPieces();
  renderPanels();
  renderPromo();
  $('paused').hidden = !paused;
}

/* ---------- Touch, mouse and keyboard ---------- */

let lastPointer = -1e6;
let drag = null; // { id, from, el, x, y, moved, wasSelected, over }

function squareAt(e) {
  const r = board.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * 8);
  const y = Math.floor(((e.clientY - r.top) / r.height) * 8);
  return x < 0 || y < 0 || x > 7 || y > 7 ? null : fromXY(x, y);
}

function tap(square) {
  if (selected && selected !== square && tryMove(selected, square)) return;
  if (isMine(square) && selected !== square) select(square);
  else clearSelection();
  render();
}

board.addEventListener('pointerdown', (e) => {
  lastPointer = performance.now();
  if (drag || e.button || !canPlay()) return;
  const square = squareAt(e);
  if (!square) return;
  if (!isMine(square)) return tap(square);
  const wasSelected = selected === square;
  if (!wasSelected) { select(square); render(); }
  drag = { id: e.pointerId, from: square, el: pieces.get(square), x: e.clientX, y: e.clientY, moved: false, wasSelected, over: null };
  board.setPointerCapture(e.pointerId);
});

board.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.moved) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    drag.moved = true;
    drag.el.classList.add('drag');
  }
  const r = board.getBoundingClientRect();
  const cell = r.width / 8;
  place(drag.el, [(e.clientX - r.left) / cell - .5, (e.clientY - r.top) / cell - .5]);
  const over = squareAt(e);
  if (over !== drag.over) {
    squares[drag.over]?.classList.remove('hover');
    drag.over = over;
    if (targets.has(over)) squares[over].classList.add('hover');
  }
});

function endDrag(e, cancelled) {
  lastPointer = performance.now();
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  d.el.classList.remove('drag');
  squares[d.over]?.classList.remove('hover');
  // The clock may have run out, or the move been undone, while the piece was in the air.
  if (!cancelled && canPlay() && selected === d.from) {
    const to = squareAt(e);
    if (d.moved) { if (to && to !== d.from && tryMove(d.from, to)) return; }
    else if (d.wasSelected) clearSelection();
  }
  render();
}
board.addEventListener('pointerup', (e) => endDrag(e, false));
board.addEventListener('pointercancel', (e) => endDrag(e, true));
board.addEventListener('contextmenu', (e) => e.preventDefault());

// Pointer input is handled above; a click with no pointer behind it came from a keyboard or screen reader.
board.addEventListener('click', (e) => {
  const sq = e.target.closest('.sq');
  if (performance.now() - lastPointer > 700 && sq && canPlay()) tap(sq.dataset.square);
});
board.addEventListener('keydown', (e) => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  const from = e.target.dataset?.square;
  if (!step || !from) return;
  e.preventDefault();
  const [x, y] = toXY(from);
  const next = squares[fromXY(Math.min(7, Math.max(0, x + step[0])), Math.min(7, Math.max(0, y + step[1])))];
  e.target.tabIndex = -1;
  next.tabIndex = 0;
  next.focus();
});

for (const color of 'wb') {
  $(`panel-${color}`).addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && !b.disabled && (!paused || b.dataset.act === 'menu')) act(color, b.dataset.act);
  });
}

$('promo').addEventListener('click', (e) => {
  // The tap that opened this can land here as a late click.
  if (!promo || performance.now() - promo.openedAt < 350) return;
  const b = e.target.closest('[data-promo]');
  if (b) play({ from: promo.from, to: promo.to, promotion: b.dataset.promo });
  else { promo = null; clearSelection(); render(); }
});

$('paused').addEventListener('click', () => {
  paused = false;
  lastTick = performance.now();
  render();
  keepAwake();
});

/* ---------- Menu and setup ---------- */

function openMenu(color) {
  tick(); // charge the time used so far before the clock stops
  if (game.result) renderPanels();
  const m = $('menu');
  m.classList.toggle('rot', game.seating === 'table' && color === 'b');
  labelMenu();
  let html = '';
  for (let i = 0; i < game.moves.length; i += 2) {
    html += `<li><i>${i / 2 + 1}.</i><span>${game.moves[i]}</span><span>${game.moves[i + 1] ?? ''}</span></li>`;
  }
  $('moves').innerHTML = html;
  m.showModal();
  $('moves').scrollTop = 1e6;
}

function labelMenu() {
  const m = $('menu');
  m.querySelector('[data-menu="sound"]').textContent = sound ? 'Turn sound off' : 'Turn sound on';
  m.querySelector('[data-menu="seating"]').textContent =
    game.seating === 'table' ? 'Switch to side by side' : 'Switch to face to face';
  m.querySelector('[data-menu="copy"]').textContent = 'Copy moves (PGN)';
}

function pgn() {
  const r = game.result;
  const score = !r ? '*' : r.winner === 'w' ? '1-0' : r.winner === 'b' ? '0-1' : '1/2-1/2';
  const text = game.moves.map((m, i) => (i % 2 ? m : `${i / 2 + 1}. ${m}`)).join(' ');
  return `[Result "${score}"]\n\n${text} ${score}`;
}

$('menu').addEventListener('click', async (e) => {
  const m = $('menu');
  const b = e.target.closest('[data-menu]');
  if (!b) { if (e.target === m) m.close(); return; }
  switch (b.dataset.menu) {
    case 'close': m.close(); break;
    case 'new': m.close(); showSetup(); break;
    case 'sound': sound = !sound; save(); labelMenu(); click('move'); break;
    case 'seating':
      game.seating = game.seating === 'table' ? 'pass' : 'table';
      m.close();
      flipped = wantFlip();
      clearTimeout(flipTimer);
      save();
      render();
      break;
    case 'copy':
      try { await navigator.clipboard.writeText(pgn()); b.textContent = 'Copied'; }
      catch { b.textContent = 'Couldn’t copy'; }
  }
});
$('menu').addEventListener('close', () => { lastTick = performance.now(); });

function showSetup() {
  if (game) {
    const f = $('setup').elements;
    f.seating.value = game.seating;
    f.time.value = game.time;
  }
  $('game').hidden = true;
  $('setup').hidden = false;
}

$('setup').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target.elements;
  newGame(f.seating.value, f.time.value);
});

/* ---------- Phone niceties ---------- */

let audio = null;
function click(kind) {
  if (kind === 'take') navigator.vibrate?.(18);
  if (kind === 'end') navigator.vibrate?.([40, 60, 40]);
  if (!sound) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const notes = { move: [[210, 0]], take: [[300, 0], [170, .05]], end: [[330, 0], [247, .14], [196, .28]] }[kind];
    for (const [freq, at] of notes) {
      const t = audio.currentTime + at;
      const len = kind === 'end' ? .3 : .08;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq * 1.5, t);
      osc.frequency.exponentialRampToValueAtTime(freq, t + .02);
      gain.gain.setValueAtTime(.35, t);
      gain.gain.exponentialRampToValueAtTime(.001, t + len);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + len);
    }
  } catch { /* no audio: play silently */ }
}

let wakeLock = null;
async function keepAwake() {
  if (document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* low battery or unsupported */ }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') pause();
  else if (game && !$('game').hidden) keepAwake();
});
window.addEventListener('pagehide', () => { if (game) { tick(); save(); } });

/* ---------- Start ---------- */

$('setup-pieces').innerHTML = pieceSVG('b', 'k') + pieceSVG('w', 'k');

const saved = store.get();
sound = saved?.sound ?? true;
let restored = false;
if (saved?.game) {
  try {
    chess.reset();
    for (const san of saved.game.moves) chess.move(san);
    game = saved.game;
    restored = game.moves.length > 0 && !game.result;
  } catch { game = null; chess.reset(); }
}
if (restored) {
  resetView();
  if (game.clocks) { paused = true; render(); }
} else showSetup();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
