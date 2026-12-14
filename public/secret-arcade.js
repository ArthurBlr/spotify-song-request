// The arcade cabinet in the corner of the back room: secret-room.js opens it
// when the cabinet is pressed; this module builds it, and secret.css draws its
// frame. Three small games run on one canvas, all in this page and none on the
// server: a brick wall to knock down, blocks that fall and fill lines, and a
// duel of paddles against the cabinet. The best score of each is kept in this
// browser.
//
// Keys: the arrows and space, while the cabinet has the keyboard; on a touch
// screen, the buttons under the screen. Escape goes back to the list of games.

const W = 240;
const H = 320;
const STORE = 'sr_arcade';

const NEON = ['#ff4fa3', '#ffe066', '#3df0e0', '#8f84c4', '#ff6a55', '#2fbf85', '#ffffff'];

const GAMES = [
  { id: 'bricks', name: 'Casse-briques', hint: '← → pour la raquette, espace pour lancer la balle.' },
  { id: 'blocks', name: 'Chute de blocs', hint: '← → pour déplacer, ↑ pour tourner, ↓ pour accélérer, espace pour lâcher.' },
  { id: 'duel', name: 'Duel de raquettes', hint: '← → pour la raquette du bas. Le premier à 7 gagne.' },
];

let panel = null;
let canvas = null;
let ctx = null;
let frame = 0;
let game = null; // the game running, or null on the list
let onClosed = null;

// --- Best scores ---------------------------------------------------------------------------

function bests() {
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? '{}');
    return kept && typeof kept === 'object' ? kept : {};
  } catch {
    return {};
  }
}

function keepBest(id, score) {
  const all = bests();
  if (!(score > (all[id] ?? 0))) return false;
  all[id] = score;
  try {
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    // Then it is only this time's.
  }
  return true;
}

// --- Keys and touch ------------------------------------------------------------------------

const held = new Set(); // 'left', 'right', 'up', 'down', 'fire'
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', ' ': 'fire', Enter: 'fire', q: 'left', d: 'right', z: 'up', s: 'down', a: 'left', w: 'up' };

function press(action, repeat = false) {
  if (action === 'back') return showList();
  game?.press?.(action, repeat);
}

function onKey(event) {
  if (event.key === 'Escape' && game) {
    event.preventDefault();
    event.stopPropagation();
    return showList();
  }
  const action = KEYS[event.key];
  if (!action || !game) return;
  // The arrows play here: they neither scroll the page nor reach its shortcuts.
  event.preventDefault();
  event.stopPropagation();
  if (event.type === 'keydown') {
    held.add(action);
    press(action, event.repeat);
  } else {
    held.delete(action);
  }
}

/** A button under the screen, for touch: held like a key, repeated like one. */
function pad(label, action, name) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'ar-pad';
  node.textContent = label;
  node.setAttribute('aria-label', name);
  let repeat = 0;
  const up = () => {
    held.delete(action);
    clearInterval(repeat);
  };
  node.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    node.setPointerCapture?.(event.pointerId);
    held.add(action);
    press(action);
    clearInterval(repeat);
    if (action !== 'fire' && action !== 'up') repeat = setInterval(() => press(action, true), 110);
  });
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', up);
  node.addEventListener('lostpointercapture', up);
  // A click from the keyboard, Enter or space on the button.
  node.addEventListener('click', (event) => {
    if (event.detail === 0) press(action);
  });
  return node;
}

// --- Drawing helpers -----------------------------------------------------------------------

function clear() {
  ctx.fillStyle = '#05030c';
  ctx.fillRect(0, 0, W, H);
}

function text(words, x, y, { size = 12, color = '#eaffd6', align = 'center', glow = false } = {}) {
  ctx.font = `700 ${size}px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.shadowColor = glow ? color : 'transparent';
  ctx.shadowBlur = glow ? 8 : 0;
  ctx.fillText(words, x, y);
  ctx.shadowBlur = 0;
}

function box(x, y, w, h, color, glow = 0) {
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = glow;
  ctx.fillRect(x, y, w, h);
  ctx.shadowBlur = 0;
}

/** The screen at the end of a game: the score, the best, and how to play again. */
function overScreen(title, score, best, fresh) {
  ctx.fillStyle = 'rgb(5 3 12 / 0.78)';
  ctx.fillRect(0, 0, W, H);
  text(title, W / 2, H / 2 - 40, { size: 18, color: '#ff4fa3', glow: true });
  text(`Score ${score}`, W / 2, H / 2 - 8, { size: 13 });
  text(fresh ? 'Nouveau record !' : `Record ${best}`, W / 2, H / 2 + 14, { size: 11, color: '#ffe066' });
  text('Espace pour rejouer', W / 2, H / 2 + 46, { size: 10, color: '#3df0e0' });
}

// --- Casse-briques -------------------------------------------------------------------------

function bricks() {
  const COLS = 8;
  const ROWS = 6;
  const BW = 26;
  const BH = 10;
  const TOP = 44;
  const s = { score: 0, lives: 3, level: 1, wall: [], paddle: { x: W / 2 - 22, w: 44 }, ball: null, stuck: true, over: false, fresh: false };

  function buildWall() {
    s.wall = [];
    for (let r = 0; r < ROWS; r += 1) {
      for (let c = 0; c < COLS; c += 1) s.wall.push({ x: 8 + c * (BW + 2), y: TOP + r * (BH + 3), alive: true, row: r });
    }
  }
  function resetBall() {
    s.stuck = true;
    s.ball = { x: 0, y: 0, vx: 0, vy: 0, r: 3 };
  }
  buildWall();
  resetBall();

  const speed = () => 150 + s.level * 18;

  return {
    id: 'bricks',
    press(action) {
      if (s.over && action === 'fire') {
        Object.assign(s, { score: 0, lives: 3, level: 1, over: false, fresh: false });
        buildWall();
        resetBall();
      } else if (s.stuck && action === 'fire') {
        s.stuck = false;
        const angle = (-Math.PI / 2) + (Math.random() - 0.5) * 0.8;
        s.ball.vx = Math.cos(angle) * speed();
        s.ball.vy = Math.sin(angle) * speed();
      }
    },
    step(dt) {
      if (s.over) return;
      const p = s.paddle;
      if (held.has('left')) p.x -= 220 * dt;
      if (held.has('right')) p.x += 220 * dt;
      p.x = Math.max(4, Math.min(W - 4 - p.w, p.x));
      const b = s.ball;
      if (s.stuck) {
        b.x = p.x + p.w / 2;
        b.y = 296 - b.r;
        return;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < 4 + b.r) [b.x, b.vx] = [4 + b.r, Math.abs(b.vx)];
      if (b.x > W - 4 - b.r) [b.x, b.vx] = [W - 4 - b.r, -Math.abs(b.vx)];
      if (b.y < 28 + b.r) [b.y, b.vy] = [28 + b.r, Math.abs(b.vy)];
      // The paddle sends the ball off at an angle that follows where it hit.
      if (b.vy > 0 && b.y + b.r >= 296 && b.y + b.r <= 304 && b.x >= p.x - 2 && b.x <= p.x + p.w + 2) {
        const hit = (b.x - (p.x + p.w / 2)) / (p.w / 2);
        const angle = -Math.PI / 2 + hit * 1.05;
        const v = Math.hypot(b.vx, b.vy);
        b.vx = Math.cos(angle) * v;
        b.vy = Math.sin(angle) * v;
        b.y = 296 - b.r;
      }
      for (const brick of s.wall) {
        if (!brick.alive) continue;
        if (b.x + b.r < brick.x || b.x - b.r > brick.x + BW || b.y + b.r < brick.y || b.y - b.r > brick.y + BH) continue;
        brick.alive = false;
        s.score += (ROWS - brick.row) * 10;
        // Off the side it came through least deep.
        const overX = Math.min(b.x + b.r - brick.x, brick.x + BW - (b.x - b.r));
        const overY = Math.min(b.y + b.r - brick.y, brick.y + BH - (b.y - b.r));
        if (overX < overY) b.vx = -b.vx;
        else b.vy = -b.vy;
        const v = Math.hypot(b.vx, b.vy);
        const faster = Math.min(v * 1.01, 360) / v;
        b.vx *= faster;
        b.vy *= faster;
        break;
      }
      if (s.wall.every((brick) => !brick.alive)) {
        s.level += 1;
        buildWall();
        resetBall();
      }
      if (b.y > H + 10) {
        s.lives -= 1;
        if (s.lives <= 0) {
          s.over = true;
          s.fresh = keepBest('bricks', s.score);
        } else {
          resetBall();
        }
      }
    },
    draw() {
      clear();
      text(`${s.score}`, 8, 14, { align: 'left', size: 12, color: '#ffe066' });
      text(`Niv. ${s.level}`, W / 2, 14, { size: 10, color: '#8f84c4' });
      text('●'.repeat(s.lives), W - 8, 14, { align: 'right', size: 10, color: '#ff4fa3' });
      box(0, 26, W, 2, '#3a2458');
      for (const brick of s.wall) if (brick.alive) box(brick.x, brick.y, BW, BH, NEON[brick.row % NEON.length], 6);
      box(s.paddle.x, 296, s.paddle.w, 6, '#3df0e0', 10);
      ctx.beginPath();
      ctx.arc(s.ball.x, s.ball.y, s.ball.r, 0, Math.PI * 2);
      ctx.fillStyle = '#fff';
      ctx.shadowColor = '#fff';
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      if (s.stuck && !s.over) text('Espace pour lancer', W / 2, 250, { size: 10, color: '#3df0e0' });
      if (s.over) overScreen('Perdu', s.score, bests().bricks ?? s.score, s.fresh);
    },
  };
}

// --- Chute de blocs ------------------------------------------------------------------------

const SHAPES = [
  [[1, 1, 1, 1]],
  [[1, 1], [1, 1]],
  [[0, 1, 0], [1, 1, 1]],
  [[1, 0, 0], [1, 1, 1]],
  [[0, 0, 1], [1, 1, 1]],
  [[0, 1, 1], [1, 1, 0]],
  [[1, 1, 0], [0, 1, 1]],
];

function blocks() {
  const COLS = 10;
  const ROWS = 20;
  const CELL = 14;
  const LEFT = 12;
  const TOP = 26;
  const s = { grid: [], piece: null, next: null, score: 0, lines: 0, fall: 0, over: false, fresh: false, flash: [], flashFor: 0 };

  const newGrid = () => Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  const randomPiece = () => {
    const kind = Math.floor(Math.random() * SHAPES.length);
    return { cells: SHAPES[kind].map((row) => [...row]), color: NEON[kind], x: 0, y: 0 };
  };
  const fits = (cells, x, y) =>
    cells.every((row, r) => row.every((on, c) => !on || (x + c >= 0 && x + c < COLS && y + r < ROWS && (y + r < 0 || !s.grid[y + r][x + c]))));
  const rotate = (cells) => cells[0].map((_, c) => cells.map((row) => row[c]).reverse());

  function spawn() {
    s.piece = s.next ?? randomPiece();
    s.next = randomPiece();
    s.piece.x = Math.floor((COLS - s.piece.cells[0].length) / 2);
    s.piece.y = -1;
    if (!fits(s.piece.cells, s.piece.x, s.piece.y)) {
      s.over = true;
      s.fresh = keepBest('blocks', s.score);
    }
  }
  function start() {
    Object.assign(s, { grid: newGrid(), next: null, score: 0, lines: 0, fall: 0, over: false, fresh: false, flash: [], flashFor: 0 });
    spawn();
  }
  start();

  const level = () => Math.floor(s.lines / 10) + 1;
  const interval = () => Math.max(0.08, 0.7 - (level() - 1) * 0.06);

  function lock() {
    const { cells, x, y, color } = s.piece;
    cells.forEach((row, r) => row.forEach((on, c) => {
      if (on && y + r >= 0) s.grid[y + r][x + c] = color;
    }));
    if (cells.some((row, r) => row.some((on) => on && y + r < 0))) {
      s.over = true;
      s.fresh = keepBest('blocks', s.score);
      return;
    }
    const full = s.grid.map((row, r) => (row.every(Boolean) ? r : -1)).filter((r) => r >= 0);
    if (full.length) {
      s.grid = s.grid.filter((_, r) => !full.includes(r));
      while (s.grid.length < ROWS) s.grid.unshift(Array(COLS).fill(null));
      s.lines += full.length;
      s.score += [0, 100, 300, 500, 800][full.length] * level();
      s.flash = full;
      s.flashFor = 0.15;
    }
    spawn();
  }

  function move(dx, dy) {
    const p = s.piece;
    if (!fits(p.cells, p.x + dx, p.y + dy)) return false;
    p.x += dx;
    p.y += dy;
    return true;
  }

  return {
    id: 'blocks',
    press(action) {
      if (s.over) {
        if (action === 'fire') start();
        return;
      }
      if (action === 'left') move(-1, 0);
      else if (action === 'right') move(1, 0);
      else if (action === 'down') {
        if (move(0, 1)) s.score += 1;
        else lock();
        s.fall = 0;
      } else if (action === 'up') {
        const turned = rotate(s.piece.cells);
        // Against a wall, it moves aside to turn if it can.
        for (const dx of [0, -1, 1, -2, 2]) {
          if (fits(turned, s.piece.x + dx, s.piece.y)) {
            s.piece.cells = turned;
            s.piece.x += dx;
            break;
          }
        }
      } else if (action === 'fire') {
        let dropped = 0;
        while (move(0, 1)) dropped += 1;
        s.score += dropped * 2;
        lock();
        s.fall = 0;
      }
    },
    step(dt) {
      if (s.over) return;
      s.flashFor = Math.max(0, s.flashFor - dt);
      s.fall += dt;
      if (s.fall >= interval()) {
        s.fall = 0;
        if (!move(0, 1)) lock();
      }
    },
    draw() {
      clear();
      box(LEFT - 2, TOP - 2, COLS * CELL + 4, ROWS * CELL + 4, '#3a2458');
      box(LEFT, TOP, COLS * CELL, ROWS * CELL, '#0b0618');
      const cell = (x, y, color) => box(LEFT + x * CELL + 1, TOP + y * CELL + 1, CELL - 2, CELL - 2, color, 4);
      s.grid.forEach((row, r) => row.forEach((color, c) => color && cell(c, r, color)));
      if (s.piece && !s.over) {
        // Where it would land, as a shadow.
        let ghost = s.piece.y;
        while (fits(s.piece.cells, s.piece.x, ghost + 1)) ghost += 1;
        s.piece.cells.forEach((row, r) => row.forEach((on, c) => {
          if (on && ghost + r >= 0) box(LEFT + (s.piece.x + c) * CELL + 1, TOP + (ghost + r) * CELL + 1, CELL - 2, CELL - 2, 'rgb(255 255 255 / 0.08)');
        }));
        s.piece.cells.forEach((row, r) => row.forEach((on, c) => on && s.piece.y + r >= 0 && cell(s.piece.x + c, s.piece.y + r, s.piece.color)));
      }
      if (s.flashFor > 0) box(LEFT, TOP, COLS * CELL, ROWS * CELL, `rgb(255 255 255 / ${s.flashFor * 2})`);
      const sideX = LEFT + COLS * CELL + 12;
      text('Suivant', sideX, 34, { align: 'left', size: 9, color: '#8f84c4' });
      s.next?.cells.forEach((row, r) => row.forEach((on, c) => on && box(sideX + c * 10, 46 + r * 10, 9, 9, s.next.color, 4)));
      text('Score', sideX, 92, { align: 'left', size: 9, color: '#8f84c4' });
      text(String(s.score), sideX, 106, { align: 'left', size: 12, color: '#ffe066' });
      text('Lignes', sideX, 128, { align: 'left', size: 9, color: '#8f84c4' });
      text(String(s.lines), sideX, 142, { align: 'left', size: 12 });
      text('Niveau', sideX, 164, { align: 'left', size: 9, color: '#8f84c4' });
      text(String(level()), sideX, 178, { align: 'left', size: 12 });
      text('Record', sideX, 200, { align: 'left', size: 9, color: '#8f84c4' });
      text(String(bests().blocks ?? 0), sideX, 214, { align: 'left', size: 12, color: '#ff4fa3' });
      if (s.over) overScreen('Plus de place', s.score, bests().blocks ?? s.score, s.fresh);
    },
  };
}

// --- Duel de raquettes ---------------------------------------------------------------------

function duel() {
  const TO_WIN = 7;
  const PW = 40;
  const s = { me: { x: W / 2 - PW / 2, score: 0 }, cab: { x: W / 2 - PW / 2, score: 0 }, ball: null, wait: 1, over: false, won: false, fresh: false, rally: 0 };

  function serve(towards) {
    const angle = (Math.random() - 0.5) * 0.9;
    const v = 170;
    s.ball = { x: W / 2, y: H / 2, vx: Math.sin(angle) * v, vy: Math.cos(angle) * v * towards, r: 3 };
    s.wait = 0.8;
    s.rally = 0;
  }
  serve(1);

  function bounce(ball, paddle, towards) {
    const hit = (ball.x - (paddle.x + PW / 2)) / (PW / 2);
    const v = Math.min(Math.hypot(ball.vx, ball.vy) * 1.05, 380);
    const angle = hit * 1.0;
    ball.vx = Math.sin(angle) * v;
    ball.vy = Math.cos(angle) * v * towards;
    s.rally += 1;
  }

  return {
    id: 'duel',
    press(action) {
      if (s.over && action === 'fire') {
        Object.assign(s, { over: false, won: false, fresh: false });
        s.me.score = 0;
        s.cab.score = 0;
        serve(1);
      }
    },
    step(dt) {
      if (s.over) return;
      if (held.has('left')) s.me.x -= 230 * dt;
      if (held.has('right')) s.me.x += 230 * dt;
      s.me.x = Math.max(2, Math.min(W - 2 - PW, s.me.x));
      const b = s.ball;
      // The cabinet follows the ball, a little late and never too fast.
      const aim = (b.vy < 0 ? b.x : W / 2) - PW / 2 + Math.sin(performance.now() / 700) * 8;
      const reach = (110 + s.me.score * 8) * dt;
      s.cab.x += Math.max(-reach, Math.min(reach, aim - s.cab.x));
      s.cab.x = Math.max(2, Math.min(W - 2 - PW, s.cab.x));
      if (s.wait > 0) {
        s.wait -= dt;
        return;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.x < 2 + b.r) [b.x, b.vx] = [2 + b.r, Math.abs(b.vx)];
      if (b.x > W - 2 - b.r) [b.x, b.vx] = [W - 2 - b.r, -Math.abs(b.vx)];
      if (b.vy > 0 && b.y + b.r >= 300 && b.y + b.r <= 308 && b.x >= s.me.x - 3 && b.x <= s.me.x + PW + 3) {
        b.y = 300 - b.r;
        bounce(b, s.me, -1);
      }
      if (b.vy < 0 && b.y - b.r <= 24 && b.y - b.r >= 16 && b.x >= s.cab.x - 3 && b.x <= s.cab.x + PW + 3) {
        b.y = 24 + b.r;
        bounce(b, s.cab, 1);
      }
      if (b.y > H + 8 || b.y < -8) {
        const mine = b.y < 0;
        (mine ? s.me : s.cab).score += 1;
        if (s.me.score >= TO_WIN || s.cab.score >= TO_WIN) {
          s.over = true;
          s.won = s.me.score > s.cab.score;
          // The record is the points taken off the cabinet, and a win counts double.
          s.fresh = keepBest('duel', s.me.score * (s.won ? 2 : 1));
        } else {
          serve(mine ? -1 : 1);
        }
      }
    },
    draw() {
      clear();
      for (let x = 4; x < W; x += 12) box(x, H / 2 - 1, 6, 2, '#3a2458');
      text(String(s.cab.score), W - 14, H / 2 - 18, { size: 16, color: '#ff4fa3', glow: true });
      text(String(s.me.score), W - 14, H / 2 + 18, { size: 16, color: '#3df0e0', glow: true });
      box(s.cab.x, 16, PW, 6, '#ff4fa3', 10);
      box(s.me.x, 300, PW, 6, '#3df0e0', 10);
      ctx.beginPath();
      ctx.arc(s.ball.x, s.ball.y, s.ball.r, 0, Math.PI * 2);
      ctx.fillStyle = '#ffe066';
      ctx.shadowColor = '#ffe066';
      ctx.shadowBlur = 8;
      ctx.fill();
      ctx.shadowBlur = 0;
      if (s.over) overScreen(s.won ? 'Gagné !' : 'La borne gagne', s.me.score * (s.won ? 2 : 1), bests().duel ?? 0, s.fresh);
    },
  };
}

const MAKERS = { bricks, blocks, duel };

// --- The cabinet -----------------------------------------------------------------------------

function loop() {
  let last = performance.now();
  const tick = (now) => {
    if (!panel || !game) return;
    // Long pauses (a hidden tab) do not throw the ball through the walls.
    let dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    // Small steps, so that a fast ball does not jump over a brick.
    while (dt > 0) {
      const one = Math.min(dt, 1 / 120);
      game.step(one);
      dt -= one;
    }
    game.draw();
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

function play(id) {
  cancelAnimationFrame(frame);
  held.clear();
  game = MAKERS[id]();
  const { name, hint } = GAMES.find((one) => one.id === id);
  panel.querySelector('.ar-title').textContent = name;
  panel.querySelector('.ar-hint').textContent = hint;
  panel.classList.add('playing');
  panel.querySelector('.ar-list').hidden = true;
  panel.querySelector('.ar-screen').hidden = false;
  panel.querySelector('.ar-pads').hidden = false;
  panel.querySelector('.ar-back').hidden = false;
  canvas.focus();
  loop();
}

function showList() {
  cancelAnimationFrame(frame);
  game = null;
  held.clear();
  if (!panel) return;
  panel.classList.remove('playing');
  panel.querySelector('.ar-title').textContent = 'Borne d’arcade';
  panel.querySelector('.ar-hint').textContent = 'Choisis un jeu. Les records restent dans ce navigateur.';
  const list = panel.querySelector('.ar-list');
  list.hidden = false;
  panel.querySelector('.ar-screen').hidden = true;
  panel.querySelector('.ar-pads').hidden = true;
  panel.querySelector('.ar-back').hidden = true;
  const all = bests();
  for (const node of list.querySelectorAll('.ar-game')) {
    const best = all[node.dataset.game];
    node.querySelector('small').textContent = best ? `Record ${best}` : 'Pas encore de record';
  }
  list.querySelector('.ar-game')?.focus();
}

function build(before) {
  panel = document.createElement('dialog');
  panel.className = 'den-arcade-panel';
  panel.setAttribute('aria-label', 'Borne d’arcade');
  panel.innerHTML = `<div class="bj-head">
      <p class="eyebrow ar-title"></p>
      <button type="button" class="bj-fold ar-back" aria-label="Retour aux jeux">←</button>
      <button type="button" class="bj-fold ar-close" aria-label="Fermer la borne">✕</button>
    </div>
    <div class="ar-list"></div>
    <div class="ar-screen" hidden><canvas width="${W * 2}" height="${H * 2}" tabindex="0" aria-label="L’écran de la borne"></canvas></div>
    <p class="ar-hint"></p>
    <div class="ar-pads" hidden></div>`;
  const list = panel.querySelector('.ar-list');
  for (const { id, name } of GAMES) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'ar-game';
    node.dataset.game = id;
    node.innerHTML = '<b></b><small></small>';
    node.firstChild.textContent = name;
    node.addEventListener('click', () => play(id));
    list.append(node);
  }
  panel.querySelector('.ar-pads').append(
    pad('◀', 'left', 'Gauche'),
    pad('▲', 'up', 'Tourner'),
    pad('▼', 'down', 'Descendre'),
    pad('▶', 'right', 'Droite'),
    pad('●', 'fire', 'Action'),
  );
  panel.querySelector('.ar-back').addEventListener('click', showList);
  panel.querySelector('.ar-close').addEventListener('click', () => {
    closeArcade();
    onClosed?.();
  });
  panel.addEventListener('keydown', onKey);
  panel.addEventListener('keyup', onKey);
  canvas = panel.querySelector('canvas');
  ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  before.before(panel);
}

/** Whether the cabinet is open. */
export const arcadeOpen = () => Boolean(panel?.open);

/** Opens the cabinet just before `before` (the chips over the floor); `closed` is called when its own button closes it. */
export function openArcade({ before, closed }) {
  onClosed = closed;
  if (!panel) build(before);
  panel.show();
  showList();
}

/** Closes the cabinet, the game in it left where it was. */
export function closeArcade() {
  cancelAnimationFrame(frame);
  game = null;
  held.clear();
  panel?.close();
  panel?.remove();
  panel = null;
}
