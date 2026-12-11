// A trial behind ?pixi (app.js): while the page shows the rooftop, the rooftop is drawn in
// one WebGL canvas with PixiJS, behind the page, and the CSS scene is not drawn at all.
// Every plane is a photograph of the CSS one (public/pixi/mock/, taken at several window
// widths, with roof.json saying where each lies and how it follows the width); the moves are
// recoded from the @keyframes of scenery.css, and follow <html data-music> as the CSS does.
// Elsewhere, or under 1200px of width, the page is as it always was. No tube of light
// between places: the canvas comes and goes at once.

const DIR = '/pixi/mock/';
const MIN_WIDTH = 1200;
const WATER_RES = Number(sessionStorage.getItem('sr_pixi_water')) || 1;
const root = document.documentElement;
let PIXI = null;
let manifest = null;
let scene = null; // the canvas on screen, while the roof is
let pending = false; // a canvas on its way
let ticket = 0; // counts what was asked: a canvas asked for before the last change gives way
let cap = 0; // ?fps=30

/** Starts following the place and the music. `fps` caps the frame rate. */
export function follow({ fps = 0 } = {}) {
  cap = fps;
  const style = document.createElement('style');
  style.textContent = `
    @media (min-width: ${MIN_WIDTH}px) { :root.pixi #scenery .set[data-set="roof"] { display: none !important; } }
    :root.pixi-on #scenery { display: none !important; }
    canvas.pixi-roof { position: fixed; inset: 0; z-index: -1; display: block; pointer-events: none; }`;
  document.head.append(style);
  root.classList.add('pixi');
  new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ['data-place', 'data-music'] });
  addEventListener('resize', () => {
    update();
    scene?.resize();
  });
  update();
}

function update() {
  const wanted = root.dataset.place === 'roof' && innerWidth >= MIN_WIDTH;
  if (wanted && !scene && !pending) mount();
  else if (!wanted && (scene || pending)) unmount();
  scene?.setMusic(root.dataset.music === 'on');
}

async function mount() {
  const mine = ++ticket;
  pending = true;
  try {
    PIXI ??= await import('./pixi.min.mjs');
    manifest ??= await (await fetch(`${DIR}roof.json`)).json();
    const made = new Roof();
    await made.start();
    if (mine !== ticket) {
      made.destroy();
      return;
    }
    scene = made;
    document.getElementById('scenery').after(made.app.canvas);
    // The music or the window may have changed while it was on its way.
    made.setMusic(root.dataset.music === 'on');
    made.resize();
    made.app.render();
    root.classList.add('pixi-on');
    window.__frames = () => made.frames;
    Object.defineProperty(window, '__info', { get: () => made.info(), configurable: true });
    // For a picture beside the CSS page: every move held at `t` seconds, those of the music at `mt`
    // (and `since` since it came back); with no argument, time runs again.
    window.__hold = (t, mt = 0, since = mt) => {
      made.held = t === undefined ? null : [t, mt, since];
      made.waterDirty = true;
    };
  } catch (error) {
    console.error('Le toit en PixiJS n’a pas pu se monter', error);
  } finally {
    if (mine === ticket) pending = false;
  }
}

function unmount() {
  ticket += 1;
  pending = false;
  root.classList.remove('pixi-on');
  if (!scene) return;
  scene.destroy();
  scene = null;
  delete window.__frames;
  delete window.__info;
  delete window.__hold;
}

// --- Time, as CSS animations count it ------------------------------------------------------

function bezier(x1, y1, x2, y2) {
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i += 1) {
      const dx = 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3 - x;
      const d = 3 * x1 * (1 - t) ** 2 + 6 * (x2 - x1) * t * (1 - t) + 3 * (1 - x2) * t * t;
      if (Math.abs(dx) < 1e-5 || Math.abs(d) < 1e-6) break;
      t -= dx / d;
    }
    return 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  };
}
const E = { linear: (x) => x, inOut: bezier(0.42, 0, 0.58, 1), out: bezier(0, 0, 0.58, 1) };
/** Where an animation of `dur` seconds, started `delay` seconds late (negative: early), is at `t`: 0 to 1. */
function prog(t, dur, delay = 0, dir = 'normal') {
  const local = Math.max(0, t - delay) / dur;
  const n = Math.floor(local);
  let p = local - n;
  if (dir === 'alternate' && n % 2) p = 1 - p;
  else if (dir === 'reverse') p = 1 - p;
  return p;
}
/** The value at `p` of keyframes [[offset, value], …], each step eased by `ease`. */
function key(p, frames, ease = E.linear) {
  let i = 0;
  while (i < frames.length - 2 && p > frames[i + 1][0]) i += 1;
  const [o0, v0] = frames[i];
  const [o1, v1] = frames[i + 1];
  return v0 + (v1 - v0) * (o1 > o0 ? ease((p - o0) / (o1 - o0)) : 1);
}
const HOLO = [[0, 0.85], [0.45, 1], [0.88, 0.85], [0.91, 0.3], [0.92, 0.9], [0.93, 0.4], [0.94, 0.85], [1, 0.85]];

/** A value that a CSS transition carries to where it is sent, in a straight line. */
class Ramp {
  constructor(value) {
    this.value = value;
    this.to = value;
    this.rate = 0;
  }
  set(to, seconds) {
    this.to = to;
    this.rate = Math.abs(to - this.value) / seconds;
  }
  step(dt) {
    if (this.value === this.to) return false;
    const d = this.rate * dt;
    this.value = Math.abs(this.to - this.value) <= d ? this.to : this.value + Math.sign(this.to - this.value) * d;
    return true;
  }
}

// --- Where each photograph goes --------------------------------------------------------------

const nearest = (list, w) => list.reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a));

/**
 * The left and right edges of a plane at the width `W`, between the two widths it was taken
 * at that frame it best, leaving out those where the window cut it; and the photograph to use,
 * of the width nearest to `near`.
 */
function span(plane, W, near = W) {
  const list = Object.entries(plane.at).map(([w, g]) => ({ w: Number(w), g, cut: g.x <= 0.5 || g.x + g.w >= Number(w) - 0.5 }));
  const whole = list.filter((s) => !s.cut);
  const use = (whole.length ? whole : list).sort((a, b) => a.w - b.w);
  let lo = use.filter((s) => s.w <= W).pop();
  let hi = use.find((s) => s.w >= W);
  if (!lo) [lo, hi] = [use[0], use[1] ?? use[0]];
  else if (!hi) [lo, hi] = [use[use.length - 2] ?? use[use.length - 1], use[use.length - 1]];
  const t = hi.w === lo.w ? 0 : (W - lo.w) / (hi.w - lo.w);
  const lerp = (a, b) => a + (b - a) * t;
  const best = use.reduce((a, s) => (Math.abs(s.w - near) < Math.abs(a.w - near) ? s : a));
  return {
    g: best.g,
    left: lerp(lo.g.x, hi.g.x),
    right: lerp(lo.g.x + lo.g.w, hi.g.x + hi.g.w),
    ox: lo.g.origin ? lerp(lo.g.origin[0], hi.g.origin[0]) : null,
  };
}

// --- The scene ---------------------------------------------------------------------------------

class Roof {
  constructor() {
    this.frames = 0;
    this.t = 0; // seconds since the canvas came
    this.mt = 0; // seconds of music since then: what the music sets going is paused without it
    this.since = 0; // seconds since the music came back: what CSS hides without it starts again
    this.music = root.dataset.music === 'on';
    const on = this.music;
    this.ramps = {
      lit: new Ramp(on ? 1 : 0), // the letters, and their pink on the roof (0.6s)
      glimmer: new Ramp(on ? 1 : 0), // their image in the water (1s)
      floor: new Ramp(on ? 1 : 0.35), // the light of the pool on the slabs (1.4s)
      caustics: new Ramp(on ? 0.85 : 0.3),
      glint: new Ramp(on ? 0.6 : 0.25),
      dark: new Ramp(on ? 0 : 1), // the lamps of the pool turned down, in the pool and behind its glass
    };
    this.stage = null;
    this.waterDirty = true;
  }

  async start() {
    const app = new PIXI.Application();
    // No collection of idle textures: their images are let go once on the card, they could not come back.
    await app.init({ width: innerWidth, height: innerHeight, resolution: devicePixelRatio, autoDensity: true, antialias: false, background: 0x0a0617, preference: 'webgl', textureGCActive: false });
    this.app = app;
    this.gl = app.renderer.gl;
    app.canvas.className = 'pixi-roof';
    if (cap) app.ticker.maxFPS = cap;
    await this.build(innerWidth, innerHeight);
    app.ticker.add((ticker) => this.tick(Math.min(0.1, ticker.deltaMS / 1000)));
  }

  info() {
    let gpu = '';
    try {
      const ext = this.gl.getExtension('WEBGL_debug_renderer_info');
      gpu = ext ? this.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : this.gl.getParameter(this.gl.RENDERER);
    } catch {}
    return { renderer: this.app.renderer.name ?? String(this.app.renderer.type), gpu, planes: this.stage.planes, moving: this.stage.moves.length, size: [this.app.canvas.width, this.app.canvas.height], bucket: this.stage.fit.bucket, free: true };
  }

  setMusic(on) {
    if (on === this.music) return;
    this.music = on;
    if (on) this.since = 0;
    const r = this.ramps;
    r.lit.set(on ? 1 : 0, 0.6);
    r.glimmer.set(on ? 1 : 0, 1);
    r.floor.set(on ? 1 : 0.35, 1.4);
    r.caustics.set(on ? 0.85 : 0.3, 1.4);
    r.glint.set(on ? 0.6 : 0.25, 1.4);
    r.dark.set(on ? 0 : 1, 1.4);
    this.waterDirty = true;
    this.stage?.relight();
  }

  /** The window changed size: the scene follows; past the reach of its photographs, it takes others. */
  resize() {
    const W = innerWidth;
    const H = innerHeight;
    this.app.renderer.resize(W, H);
    this.stage.layout(W, H);
    this.waterDirty = true;
    const { bucket, Wq, Hq } = this.stage.fit;
    if (nearest(manifest.buckets, W) !== bucket || W > Wq || H > Hq) {
      clearTimeout(this.rebuild);
      this.rebuild = setTimeout(() => this.build(innerWidth, innerHeight), 150);
    }
  }

  async build(W, H) {
    const mine = (this.builds = (this.builds ?? 0) + 1);
    const stage = await makeStage(this, W, H);
    // Gone, or overtaken by a later size: these planes are not needed.
    if (!this.app || mine !== this.builds) {
      stage.letGo();
      stage.destroy();
      return;
    }
    const old = this.stage;
    this.stage = stage;
    this.app.stage.addChild(stage.container);
    stage.layout(innerWidth, innerHeight);
    for (const move of stage.moves) move(this.t, this.mt);
    this.waterDirty = true;
    this.renderWater();
    // Once the card holds the images, they are let go.
    this.app.render();
    stage.letGo();
    if (old) {
      this.app.stage.removeChild(old.container);
      old.destroy();
    }
  }

  tick(dt) {
    this.frames += 1;
    if (this.held) [this.t, this.mt, this.since] = this.held;
    else {
      this.t += dt;
      if (this.music) {
        this.mt += dt;
        this.since += dt;
      }
    }
    let ramping = false;
    for (const ramp of Object.values(this.ramps)) ramping = ramp.step(dt) || ramping;
    if (ramping) this.stage.relight();
    for (const move of this.stage.moves) move(this.t, this.mt);
    if (this.music || ramping) this.waterDirty = true;
    this.renderWater();
  }

  /** The water is drawn flat, then laid on the tilted top of the pool: only when something in it moves. */
  renderWater() {
    if (!this.waterDirty || !this.stage?.water) return;
    this.waterDirty = false;
    const { flat, texture } = this.stage.water;
    this.app.renderer.render({ container: flat, target: texture, clear: true });
  }

  destroy() {
    clearTimeout(this.rebuild);
    const app = this.app;
    const gl = this.gl;
    this.app = null;
    this.stage?.destroy();
    this.stage = null;
    if (!app) return;
    app.destroy({ removeView: true }, { children: true, texture: true, textureSource: true });
    // The context goes with it, at once rather than when the browser gets round to it; so does
    // the small one PixiJS keeps to test what the card can do (it makes another when it needs it).
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    PIXI.getTestContext()?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Builds the planes for a window of W × H: the photographs that fit it, loaded and placed. */
async function makeStage(roof, W, H) {
  const bucket = nearest(manifest.buckets, W);
  // What the window may grow to before other photographs are needed: they are cut to it.
  const Wq = Math.min(2560, Math.ceil(W / 160) * 160);
  const Hq = Math.min(manifest.height, Math.ceil(H / 120) * 120);
  const fit = { bucket, Wq, Hq };
  const P = manifest.planes;
  const dyq = Hq - manifest.height;

  // Which photograph each plane takes, and what of it shows in a window up to Wq × Hq.
  const pick = {};
  for (const [name, plane] of Object.entries(P)) {
    let g;
    if (plane.mode === 'stretch') g = plane.at[bucket];
    else if (plane.mode === 'center' || plane.mode === 'left') g = plane.at[2560];
    else if (plane.mode === 'tile' || plane.mode === 'flat') g = Object.values(plane.at)[0];
    else if (Object.keys(plane.at).length) g = span(plane, W, bucket).g;
    if (!g) continue;
    const crop = { x: 0, y: 0, w: g.w, h: g.h };
    if (plane.mode !== 'left' && plane.ay !== 'vault' && name !== 'sky') crop.y = Math.max(0, Math.floor(-(g.y + dyq)));
    if (plane.mode === 'center') {
      const x = g.x + (Wq - 2560) / 2;
      crop.x = Math.max(0, Math.floor(-x));
      crop.w = Math.min(g.w, Math.ceil(Wq - x)) - crop.x;
    }
    if (plane.mode === 'left') crop.w = Math.min(g.w, Math.ceil(Wq - g.x));
    crop.h = g.h - crop.y;
    pick[name] = { g, crop, scale: plane.scale };
  }
  const bitmaps = [];
  const canvases = [];
  const textures = {};
  await Promise.all(Object.entries(pick).map(async ([name, { g, crop, scale }]) => {
    const blob = await (await fetch(DIR + g.file)).blob();
    const whole = crop.x === 0 && crop.y === 0 && crop.w === g.w && crop.h === g.h;
    const bitmap = whole
      ? await createImageBitmap(blob, { premultiplyAlpha: 'premultiply' })
      : await createImageBitmap(blob, Math.round(crop.x * scale), Math.round(crop.y * scale), Math.round(crop.w * scale), Math.round(crop.h * scale), { premultiplyAlpha: 'premultiply' });
    if (name.startsWith('glimmer')) {
      // The letters in the water fade towards you: the mask of .glimmer, which its photograph
      // misses (from 25% of its 57px down, to 0.45 at 60% and nothing at 96%; its top at 200px + 57px from the bottom).
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const c = canvas.getContext('2d');
      c.drawImage(bitmap, 0, 0);
      bitmap.close();
      const top = (manifest.height - 200 - g.y) * scale;
      const fade = c.createLinearGradient(0, top, 0, top + 57 * scale);
      fade.addColorStop(0.25, '#000'); fade.addColorStop(0.6, 'rgb(0 0 0 / 0.45)'); fade.addColorStop(0.96, 'rgb(0 0 0 / 0)');
      c.globalCompositeOperation = 'destination-in';
      c.fillStyle = fade;
      c.fillRect(0, 0, canvas.width, canvas.height);
      canvases.push(canvas);
      textures[name] = new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas, resolution: scale }) });
      return;
    }
    bitmaps.push(bitmap);
    textures[name] = new PIXI.Texture({ source: new PIXI.ImageSource({ resource: bitmap, resolution: scale, alphaMode: 'premultiplied-alpha' }) });
  }));

  const container = new PIXI.Container();
  const moves = [];
  const places = []; // (W, H) => sets where things lie
  const lights = []; // () => sets what the music lights
  let planes = 0;
  const stage = { fit, container, moves, planes: 0, water: null };

  const group = (parent = container) => parent.addChild(new PIXI.Container());

  /** The sprite of plane `name`, and how it lies at W × H: its top left, or its origin when it turns. */
  function plane(name, parent = container) {
    const { g, crop } = pick[name] ?? {};
    if (!g) return null;
    const p = P[name];
    if (name === 'sky') return skyPlanes(g, parent);
    const s = parent.addChild(new PIXI.Sprite(textures[name]));
    planes += 1;
    s.home = { x: 0, y: 0 };
    places.push((W, H) => {
      const dy = H - manifest.height;
      let x;
      let sx = 1;
      if (p.mode === 'stretch') {
        x = 0;
        sx = W / g.w;
      } else if (p.mode === 'center') x = g.x + crop.x + (W - 2560) / 2;
      else if (p.mode === 'left') x = g.x;
      else {
        const e = span(p, W, bucket);
        x = e.left;
        sx = (e.right - e.left) / g.w;
        if (g.origin) {
          // It turns about its origin, as it does in CSS.
          const oy = p.ay === 'vault' ? (g.origin[1] * (H - 280)) / (manifest.height - 280) : g.origin[1] + dy;
          s.pivot.set(g.origin[0] - g.x, g.origin[1] - g.y - crop.y);
          s.home = { x: e.ox, y: oy };
          s.position.set(s.home.x, s.home.y);
          return;
        }
      }
      const y = p.mode === 'left' ? g.y : g.y + crop.y + dy;
      s.home = { x, y };
      s.position.set(x, y);
      s.scale.x = sx;
    });
    return s;
  }
  /**
   * The sky: from the floor up to 820px it is drawn in pixels from the bottom, and stretched across;
   * above, the last of its gradient reaches the top of the window, so that part is stretched up too.
   */
  function skyPlanes(g, parent) {
    const { source } = textures.sky;
    const cut = 820 - (manifest.height - g.h);
    const upper = parent.addChild(new PIXI.Sprite(new PIXI.Texture({ source, frame: new PIXI.Rectangle(0, 0, g.w, g.h - cut) })));
    const lower = parent.addChild(new PIXI.Sprite(new PIXI.Texture({ source, frame: new PIXI.Rectangle(0, g.h - cut, g.w, cut) })));
    planes += 2;
    places.push((W, H) => {
      upper.visible = H > cut;
      upper.position.set(0, 0);
      upper.width = W;
      upper.height = Math.max(1, H - cut);
      lower.position.set(0, H - cut);
      lower.width = W;
    });
    return lower;
  }
  /** One period of a sliding pattern, repeated across the window or across its box. */
  function tiling(name, parent = container) {
    const { g } = pick[name] ?? {};
    if (!g) return null;
    const s = parent.addChild(new PIXI.TilingSprite({ texture: textures[name], width: g.tile.drawnW, height: g.h }));
    planes += 1;
    s.phase = g.tile.phase;
    s.period = textures[name].width;
    places.push((W, H) => {
      s.position.set(g.tile.full ? 0 : g.tile.drawnX, g.y + H - manifest.height);
      if (g.tile.full) s.width = W;
    });
    return s;
  }
  function canvasTexture(w, h, draw, res = 2) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(w * res));
    canvas.height = Math.max(1, Math.ceil(h * res));
    const ctx = canvas.getContext('2d');
    ctx.scale(res, res);
    draw(ctx, w, h);
    canvases.push(canvas);
    return new PIXI.Texture({ source: new PIXI.CanvasSource({ resource: canvas, resolution: res }) });
  }
  const music = () => roof.music;

  // The sky, then the vault: two fields of stars that breathe, three points that flare, an
  // aircraft now and then; at 0.15 on the roof, after fading in.
  plane('sky');
  const vault = group();
  moves.push((t) => { vault.alpha = 0.15 * E.out(Math.min(1, t / 3.2)); });
  [[1, 3.7, -2], [2, 7.1, -5]].forEach(([k, dur, delay]) => {
    const s = plane(`stars${k}`, vault);
    moves.push((t) => { s.alpha = key(prog(t, dur, delay, 'alternate'), [[0, 0.7], [1, 0.3]], E.inOut); });
  });
  [[1, 4.6, 0], [2, 5.1, -2], [3, 7.3, -6]].forEach(([k, dur, delay]) => {
    const s = plane(`flare${k}`, vault);
    moves.push((t) => {
      const p = prog(t, dur, delay, 'alternate');
      s.scale.set(key(p, [[0, 0.3], [1, 0.85]], E.inOut));
      s.angle = key(p, [[0, -8], [1, 8]], E.inOut);
      s.alpha = key(p, [[0, 0.2], [1, 0.8]], E.inOut);
    });
  });
  const aircraft = group(vault);
  const body = new PIXI.Sprite(canvasTexture(8, 5, (c) => {
    c.fillStyle = '#ff5a6e'; c.beginPath(); c.arc(5.5, 2.5, 1, 0, 7); c.fill();
    c.fillStyle = '#ffd6e4'; c.beginPath(); c.arc(1.5, 1.5, 1.5, 0, 7); c.fill();
  }));
  const strobe = new PIXI.Sprite(canvasTexture(28, 28, (c) => {
    const g = c.createRadialGradient(14, 14, 0, 14, 14, 14);
    g.addColorStop(0, '#fff'); g.addColorStop(0.25, '#fff'); g.addColorStop(0.4, 'rgb(255 255 255 / 0.6)'); g.addColorStop(1, 'rgb(255 255 255 / 0)');
    c.fillStyle = g; c.fillRect(0, 0, 28, 28);
  }));
  strobe.position.set(1.5 - 14, 1.5 - 14);
  aircraft.addChild(body, strobe);
  planes += 2;
  let sky = { W: innerWidth, H: innerHeight };
  places.push((W, H) => { sky = { W, H }; });
  moves.push((t) => {
    const p = prog(t, 170, -95);
    aircraft.visible = p < 0.38;
    if (!aircraft.visible) return;
    aircraft.position.set(key(p, [[0, -20], [0.38, sky.W + 20]]), (sky.H - 280) * 0.12 + key(p, [[0, 0], [0.38, -36]]));
    strobe.alpha = prog(t, 1.4) < 0.09 ? 1 : 0;
  });

  // The smog, screened at half strength, and its searchlights: still and faint without music.
  const smog = group();
  smog.alpha = 0.5;
  plane('smog', smog).blendMode = 'screen';
  [[1, 43, 0, 4, 24], [2, 57, -21, -20, 8]].forEach(([k, dur, delay, from, to]) => {
    const s = plane(`search${k}`, smog);
    s.blendMode = 'screen';
    moves.push((t, mt) => {
      s.angle = key(prog(mt, dur, delay, 'alternate'), [[0, from], [1, to]], E.inOut);
      s.alpha = music() ? 1 : 0.4;
    });
  });

  // The far city: air traffic, floors switched off and on, lamps on the masts.
  const city = group();
  plane('city', city);
  [[1, 64, 'normal'], [2, 46, 'reverse']].forEach(([k, dur, dir]) => {
    const s = tiling(`airlane${k}`, city);
    moves.push((t) => { s.tilePosition.x = s.phase + 600 * prog(t, dur, 0, dir); });
  });
  [[23, 0], [31, -7], [37, -14], [29, -21], [41, -28], [26, -9], [34, -8], [43, -6], [28, 0], [39, -24], [33, -4], [47, -30]].forEach(([dur, delay], i) => {
    const s = plane(`floor${i + 1}`, city);
    if (s) moves.push((t) => { s.alpha = prog(t, dur, delay) < 0.62 ? 1 : 0; });
  });
  [[2.6, 0], [3.1, -0.7], [2.3, -1.4], [3.4, -2.1], [2.8, 0], [3.7, -3.5], [2.5, -1.7], [3, -1.9], [2.9, -2.7], [3.3, -3]].forEach(([dur, delay], i) => {
    const s = plane(`lamp${i + 1}`, city);
    if (s) moves.push((t) => { s.alpha = key(prog(t, dur, delay), [[0, 1], [0.55, 1], [0.7, 0.12], [0.88, 0.12], [1, 1]], E.inOut); });
  });

  // The towers across the void, the flying traffic.
  plane('spires');
  [[1, 64, 'normal', 320], [2, 52, 'reverse', 320], [3, 96, 'normal', 220]].forEach(([k, dur, dir, lane]) => {
    const s = tiling(`lane${k}`);
    moves.push((t) => { s.tilePosition.x = s.phase - lane * (1 - prog(t, dur, 0, dir)); });
  });

  // The flats on the left: a screen of waves and a ticker; the offices on the right and their hologram.
  plane('west');
  const wave = tiling('wave');
  moves.push((t) => { wave.tilePosition.x = -wave.period * prog(t, 7); });
  plane('westscan');
  const ticker = tiling('ticker');
  moves.push((t) => { ticker.tilePosition.x = -ticker.period * prog(t, 30); });
  plane('east');
  const holo = group();
  plane('holo', holo);
  const globe = plane('globe', holo);
  moves.push((t) => {
    holo.alpha = key(prog(t, 29, -11), HOLO, E.inOut);
    globe.scale.x = key(prog(t, 6, 0, 'alternate'), [[0, 1], [1, -1]], E.inOut);
  });

  // The terrace, the light of the pool on its slabs, the cat on the rail.
  plane('terrace');
  const floorglow = plane('floorglow');
  lights.push(() => { floorglow.alpha = roof.ramps.floor.value; });
  plane('cat');
  const tail = plane('cattail');
  const eyes = plane('cateyes');
  moves.push((t) => {
    tail.angle = key(prog(t, 23), [[0, -8], [0.86, -8], [0.895, 16], [0.93, -12], [0.965, 12], [1, -8]], E.inOut);
    eyes.scale.y = key(prog(t, 7), [[0, 1], [0.95, 1], [0.975, 0.1], [1, 1]]);
  });

  // The letters on their truss, lit with the music, one of them faltering now and then; the garlands.
  plane('sign');
  const signlit = plane('signlit');
  const signi = plane('signi');
  lights.push(() => { signlit.alpha = roof.ramps.lit.value; });
  moves.push((t, mt) => {
    const p = prog(mt, 31);
    signi.alpha = roof.ramps.lit.value * ((p >= 0.91 && p < 0.92) || (p >= 0.93 && p < 0.94) ? 0.1 : 1);
  });
  plane('open');
  for (const side of ['west', 'east']) {
    plane(`festoon-${side}`);
    [['before', 0], ['after', -1.7]].forEach(([ps, delay]) => {
      const s = plane(`festoon-${side}-${ps}`);
      moves.push((t) => { s.alpha = key(prog(t, 3.4, delay, 'alternate'), [[0, 0.35], [1, 1]], E.inOut); });
    });
  }
  const signglow = plane('signglow');
  lights.push(() => { signglow.alpha = roof.ramps.lit.value; });
  plane('cables');
  plane('bar');
  plane('loungers');

  // The drone of the bar: its light blinks; with music it hovers, and takes a glass across now and then.
  const drone = group();
  const hover = group(drone);
  plane('courier', hover);
  const light = plane('courierlight', hover);
  moves.push((t, mt) => {
    light.alpha = prog(t, 1.6) < 0.5 ? 1 : 0.15;
    const trip = 0.66 * sky.W + 83;
    const p = prog(mt, 47, -30);
    drone.x = key(p, [[0, 0], [0.78, 0], [0.83, trip / 2], [0.87, trip], [0.9, trip], [0.95, trip / 2], [1, 0]], E.inOut);
    drone.y = key(p, [[0, 0], [0.78, 0], [0.83, -70], [0.87, 40], [0.9, 40], [0.95, -70], [1, 0]], E.inOut);
    hover.y = -5 * E.inOut(prog(mt, 3.2, 0, 'alternate'));
  });

  // The pool, and its water: drawn flat, then laid on the tilted top of the pool.
  const pool = plane('pool');
  const flat = new PIXI.Container();
  const caustics = flat.addChild(new PIXI.Container());
  const c1 = caustics.addChild(new PIXI.TilingSprite({ texture: textures.caustics1, width: 1, height: 1 }));
  const c2 = caustics.addChild(new PIXI.TilingSprite({ texture: textures.caustics2, width: 1, height: 1 }));
  const surface = flat.addChild(new PIXI.Container());
  const glint = flat.addChild(new PIXI.TilingSprite({ texture: textures.glint, width: 1, height: 1 }));
  const ring = (c, r) => { c.beginPath(); c.arc(120, 120, r - 3.5, 0, 7); c.stroke(); };
  const splash = flat.addChild(new PIXI.Sprite(canvasTexture(240, 240, (c) => {
    c.strokeStyle = 'rgb(225 255 255 / 0.85)'; c.lineWidth = 7;
    ring(c, 120); ring(c, 71); ring(c, 29);
  }, 1)));
  splash.anchor.set(0.5);
  const dark = flat.addChild(new PIXI.Graphics());
  planes += 6;
  const water = { flat, texture: null, mesh: null };
  stage.water = water;
  let waterBox = null;
  places.push((W, H) => {
    // The box of the water inside its coping, flat, and where its corners fall on screen.
    const ws = manifest.buckets;
    let lo = ws.filter((w) => w <= W).pop() ?? ws[0];
    let hi = ws.find((w) => w >= W) ?? ws[ws.length - 1];
    if (lo === hi) [lo, hi] = lo === ws[0] ? [ws[0], ws[1]] : [ws[ws.length - 2], ws[ws.length - 1]];
    const t = (W - lo) / (hi - lo);
    const a = manifest.water[lo];
    const b = manifest.water[hi];
    const lerp = (u, v) => u + (v - u) * t;
    const w = Math.round(lerp(a.w, b.w));
    const h = Math.round(lerp(a.h, b.h));
    const dy = H - manifest.height;
    const corners = a.corners.map((c, i) => [lerp(c[0], b.corners[i][0]), lerp(c[1], b.corners[i][1]) + dy]);
    if (!water.texture || water.texture.width !== w || water.texture.height !== h) {
      water.texture?.destroy(true);
      water.texture = PIXI.RenderTexture.create({ width: w, height: h, resolution: WATER_RES });
      water.mesh?.destroy();
      water.mesh = new PIXI.PerspectiveMesh({ texture: water.texture, verticesX: 24, verticesY: 12 });
      container.addChildAt(water.mesh, container.getChildIndex(pool) + 1);
      // The caustics and the surface, in a box 34px inside the walls and 40px under the far end.
      for (const s of [c1, c2, glint]) { s.position.set(34, 40); s.width = w - 68; s.height = h - 40; }
      surface.removeChildren().forEach((c) => c.destroy());
      drawSurface(surface, w - 68, h - 40);
      surface.position.set(34, 40);
      splash.position.set(0.4 * w + 120, 0.36 * h + 120);
      dark.clear().rect(0, 0, w, h).fill({ color: 0x081c46, alpha: 0.62 });
      waterBox = { w, h };
    }
    water.mesh.setCorners(...corners.flat());
    roof.waterDirty = true;
  });
  function drawSurface(into, w, h) {
    // The far edge reflects the sky; shadows of the coping along the near side and the ends.
    const sides = canvasTexture(30, 1, (c) => {
      const g = c.createLinearGradient(0, 0, 30, 0);
      g.addColorStop(0, 'rgb(0 30 70 / 0.3)'); g.addColorStop(1, 'rgb(0 30 70 / 0)');
      c.fillStyle = g; c.fillRect(0, 0, 30, 1);
    }, 1);
    const right = into.addChild(new PIXI.Sprite(sides));
    right.scale.x = -1; right.position.set(w, 0); right.height = h;
    const left = into.addChild(new PIXI.Sprite(sides));
    left.height = h;
    const down = into.addChild(new PIXI.Sprite(canvasTexture(1, h, (c) => {
      const near = c.createLinearGradient(0, h, 0, h - 34);
      near.addColorStop(0, 'rgb(0 30 70 / 0.5)'); near.addColorStop(1, 'rgb(0 30 70 / 0)');
      c.fillStyle = near; c.fillRect(0, h - 34, 1, 34);
      const far = c.createLinearGradient(0, 0, 0, h * 0.2);
      far.addColorStop(0, 'rgb(255 150 205 / 0.42)'); far.addColorStop(0.35, 'rgb(170 130 255 / 0.18)'); far.addColorStop(1, 'rgb(170 130 255 / 0)');
      c.fillStyle = far; c.fillRect(0, 0, 1, h * 0.2);
    }, 1)));
    down.width = w;
  }
  lights.push(() => {
    caustics.alpha = roof.ramps.caustics.value;
    glint.alpha = roof.ramps.glint.value;
    dark.alpha = roof.ramps.dark.value;
  });
  moves.push((t, mt) => {
    const p1 = prog(mt, 38);
    c1.tilePosition.set(150 * p1, 150 * p1);
    const p2 = prog(mt, 54);
    c2.tilePosition.set(-210 * p2, 210 * p2);
    glint.tilePosition.x = 170 * prog(mt, 17);
    // Someone dives now and then: rings spread from where they went under (hidden without music).
    const p = prog(roof.since, 37, -22);
    splash.visible = music() && p < 0.11;
    if (splash.visible) {
      splash.scale.set(key(p, [[0, 0.08], [0.11, 1], [1, 1]], E.out));
      splash.alpha = key(p, [[0, 0], [0.01, 1], [0.11, 0], [1, 0]], E.out);
    }
  });

  // The letters in the water: two sets of slices that take turns, shimmering.
  const glimmer = group();
  [[1, 0], [2, -1.3]].forEach(([k, delay]) => {
    const s = plane(`glimmer${k}`, glimmer);
    moves.push((t, mt) => {
      const p = prog(mt, 2.6, delay, 'alternate');
      s.alpha = key(p, [[0, 0.3], [1, 1]], E.inOut);
      s.x = s.home.x + key(p, [[0, -1.5], [1, 1.5]], E.inOut);
    });
  });
  lights.push(() => { glimmer.alpha = roof.ramps.glimmer.value; glimmer.visible = glimmer.alpha > 0; });

  // What floats, drifting with the music.
  [['lilo', 70, -30, -26], ['ball', 44, -12, 18], ['donut', 58, 0, 36]].forEach(([name, dur, delay, dx]) => {
    const s = plane(`float-${name}`);
    moves.push((t, mt) => { s.x = s.home.x + dx * E.inOut(prog(mt, dur, delay, 'alternate')); });
  });
  // The fish of light over the water, in their faint cone: it breathes with music, rests at 0.25 without.
  const shoal = group();
  plane('shoal', shoal);
  moves.push(() => { shoal.alpha = music() ? key(prog(roof.since, 23), HOLO, E.inOut) : 0.25; });
  [[1, 15, 0, -10, 104], [2, 19, -7, -58, 52], [3, 24, -15, -96, 18]].forEach(([k, dur, delay, from, to]) => {
    const s = plane(`fish${k}`, shoal);
    moves.push((t, mt) => {
      const p = prog(mt, dur, delay);
      s.position.set(s.home.x + key(p, [[0, from], [0.5, (from + to) / 2], [1, to]]), s.home.y + key(p, [[0, 4], [0.5, -3], [1, 3]]));
      s.alpha = key(p, [[0, 0], [0.15, 1], [0.85, 1], [1, 0]]);
    });
  });
  plane('rails');

  // The glass front of the pool: the water behind it, light swaying and bubbles rising with the music.
  const front = plane('front');
  const sway = container.addChild(new PIXI.TilingSprite({ texture: textures.sway, width: 1, height: 9 }));
  const bubbles = container.addChild(new PIXI.TilingSprite({ texture: textures.bubbles, width: 1, height: 20 }));
  plane('frontsteps');
  const frontDark = container.addChild(new PIXI.Graphics());
  planes += 3;
  places.push(() => {
    const x = front.home.x;
    const w = front.width;
    sway.position.set(x, front.home.y + 13);
    sway.width = w;
    bubbles.position.set(x, front.home.y + 13);
    bubbles.width = w;
    frontDark.clear().rect(x, front.home.y + 9, w, 25).fill({ color: 0x040c24, alpha: 0.62 });
  });
  lights.push(() => { frontDark.alpha = roof.ramps.dark.value; });
  moves.push((t, mt) => {
    sway.tilePosition.x = 46 * prog(mt, 26);
    bubbles.tilePosition.y = -40 * prog(mt, 9);
  });

  // Palms of neon in their pots, swaying.
  plane('pot1');
  plane('pot2');
  [[1, 0], [2, -1.8]].forEach(([k, delay]) => {
    const s = plane(`palm${k}`);
    moves.push((t) => { s.angle = key(prog(t, 4, delay, 'alternate'), [[0, -1.6], [1, 1.6]], E.inOut); });
  });

  stage.planes = planes;
  stage.layout = (W, H) => { for (const place of places) place(W, H); };
  stage.relight = () => { for (const l of lights) l(); };
  stage.relight();
  stage.letGo = () => {
    for (const bitmap of bitmaps) bitmap.close();
    for (const canvas of canvases) { canvas.width = 0; canvas.height = 0; }
  };
  // The mesh of the water goes with the planes, and its texture with it.
  stage.destroy = () => {
    flat.destroy({ children: true, texture: true, textureSource: true });
    container.destroy({ children: true, texture: true, textureSource: true });
  };
  return stage;
}
