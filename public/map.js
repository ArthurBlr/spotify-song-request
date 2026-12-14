// The map of the megacity: the sixteen places of the scenery, each a pin where
// it stands, the bay and its port, the expressway, the towers inside the wall,
// the desert and the mountains outside, and the moon up in a corner. Choosing a
// pin takes the whole room there: the server holds where the room is (the
// `travel` field of POST /api/queue) and every page follows it (scenery.js).
// After a trip nobody travels for two minutes, except the admin; the map shows
// how long is left. Drawn here and in map.css: no image to download.
//
// A page may also give the map a place of its own (placeApart): one more pin,
// drawn for this browser alone, that takes this browser alone there. While the
// page is there, the map says so, and the place of the room is the way back.

import { placeShown } from './scenery.js';

// Where each place stands on the map, in the units of its drawing (1000 by
// 640), what it is, its hour, and how to say that everyone goes there.
const SPOTS = {
  grid: { x: 318, y: 548, name: 'Voie rapide', to: 'sur la voie rapide', hour: 'Fin d’après-midi', tint: '#ffb347', blurb: 'L’autoroute qui entre en ville par le pont de la baie.' },
  laundry: { x: 452, y: 392, name: 'Laverie', to: 'à la laverie', hour: 'Toute la nuit', tint: '#a98bff', blurb: 'Machines et pressing, au ras de la rue, ouverts toute la nuit.' },
  sea: { x: 150, y: 318, name: 'Jetée', to: 'sur la jetée', hour: 'Coucher du soleil', tint: '#ff7a4d', blurb: 'La grande roue sur la jetée, face aux grues du port.' },
  pit: { x: 600, y: 512, name: 'Ring', to: 'au ring des robots', hour: 'Nuit', tint: '#8f7bff', blurb: 'Deux robots boxent au dernier sous-sol d’un parking.' },
  street: { x: 585, y: 365, name: 'Carrefour', to: 'au carrefour', hour: 'Nuit', tint: '#8f7bff', blurb: 'Au pied des tours, juste après l’averse.' },
  gamehall: { x: 498, y: 292, name: 'Salle de jeux', to: 'à la salle de jeux', hour: 'Nuit', tint: '#8f7bff', blurb: 'Arcade, piste de danse et bowling, tout en haut d’une tour.' },
  roof: { x: 738, y: 205, name: 'Piscine du toit', to: 'à la piscine du toit', hour: 'Heure bleue', tint: '#5b8cff', blurb: 'Une piscine sur le toit d’une tour, quand le jour s’en va.' },
  noodles: { x: 795, y: 372, name: 'Nouilles', to: 'au comptoir de nouilles', hour: 'Nuit', tint: '#8f7bff', blurb: 'Un comptoir de nouilles au pied d’une mégatour.' },
  space: { x: 98, y: 96, name: 'Lune', to: 'sur la lune', hour: 'Hors du temps', tint: '#eeeaff', blurb: 'Un avant-poste minier, loin au-dessus de la ville.' },
  metro: { x: 745, y: 470, name: 'Métro', to: 'dans le métro', hour: 'Sous terre', tint: '#3df0e0', blurb: 'Un quai tout au fond, sous la mégapole.' },
  desert: { x: 936, y: 498, name: 'Drive-in', to: 'au drive-in du désert', hour: 'Crépuscule', tint: '#ff8e66', blurb: 'Un cinéma en plein air dans le désert, hors de la muraille.' },
  radio: { x: 655, y: 262, name: 'Radio pirate', to: 'à la radio pirate', hour: 'Aube', tint: '#ffc6a8', blurb: 'Une antenne au sommet d’une mégatour, au-dessus du smog.' },
  garage: { x: 478, y: 532, name: 'Atelier', to: 'à l’atelier', hour: 'Fin de journée', tint: '#ff9a3c', blurb: 'Des robots réparent des voitures, près du port.' },
  ski: { x: 932, y: 96, name: 'Piste de ski', to: 'sur les pistes de ski', hour: 'Nuit sous la neige', tint: '#b9c8ff', blurb: 'La montagne qui domine la ville, sous la neige.' },
  greenhouse: { x: 445, y: 205, name: 'Serre', to: 'à la serre', hour: 'Plein jour', tint: '#9dff7a', blurb: 'Sous un dôme de verre, ce que la ville fait pousser.' },
  temple: { x: 600, y: 140, name: 'Temple', to: 'au temple', hour: 'Aube', tint: '#ffb0c4', blurb: 'Une terrasse dans les tours, et sa statue géante.' },
};

// The pictogram of each place, drawn with a stroke on 24 by 24.
const ICONS = {
  grid: 'M8 21 11 3M16 21 13 3M12 6v2M12 12v3',
  laundry: 'M5 3h14v18H5zM5 7h14M12 10a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
  sea: 'M12 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14M5 10h14M12 3v14M12 10l-5 11M12 10l5 11',
  pit: 'M3 7h18M3 12h18M3 17h18M5 4v17M19 4v17',
  street: 'M9 2h6v13H9zM12 15v7M12 5.5v0M12 8.5v0M12 11.5v0',
  gamehall: 'M4 15h16v5H4zM12 15V9M12 3a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  roof: 'M3 16q3-2 6 0t6 0 6 0M3 20q3-2 6 0t6 0 6 0M8 13V5q0-2 2-2M14 13V5q0-2 2-2M8 8h6',
  noodles: 'M3 12h18q0 8-9 8t-9-8M15 3l-5 8M20 4l-7 7',
  space: 'M3 19h18M6 19a6 6 0 0 1 12 0M12 13V5l5-2',
  metro: 'M7 3h10q2 0 2 2v9q0 2-2 2H7q-2 0-2-2V5q0-2 2-2M5 10h14M9 21l1.5-5M15 21l-1.5-5M9 13v0M15 13v0',
  desert: 'M3 4h18v10H3zM8 14v6M16 14v6M6 20h4M14 20h4',
  radio: 'M12 9 7 22M12 9l5 13M9 17h6M8.5 5.5a5 5 0 0 1 7 0M5.5 2.5a9 9 0 0 1 13 0',
  garage: 'M14.5 4a5 5 0 0 0 5.5 5.5L10 19.5a2 2 0 0 1-3-3L17 6.5A5 5 0 0 0 14.5 4zM16 2l1 4 4 1',
  ski: 'M2 21 9 8l4 6 3-4 6 11zM7 11.5l2 1.5 2-1.5',
  greenhouse: 'M3 20h18M4 20a8 8 0 0 1 16 0M12 20v-6M12 15q-3 0-3-3 3 0 3 3 0-3 3-3 0 3-3 3',
  temple: 'M2 5q10 3 20 0M5 9.5h14M7 6v15M17 6v15',
};

const WIDE = 1000;
const HIGH = 640;
// The wall of the city, corner by corner, and the gates the roads go through.
const WALL = [[380, 150], [520, 92], [720, 98], [850, 190], [880, 360], [820, 520], [640, 585], [430, 575], [365, 430], [350, 280]];

const $ = (id) => document.getElementById(id);
// A phone, upright or on its side: too low a screen leaves the sheet so small that its pins cover
// each other, and the places are then picked from the list. The same query as in map.css.
const narrow = matchMedia('(max-width: 619.98px), (max-height: 499.98px)');
let dialog = null;
let leave = null; // posts a trip: a promise of whether the room left
let waitUntil = 0; // when the map may take the room somewhere again
let jailed = false;
let guest = false; // in the mode « sur invitation », a browser without a personal link: it only looks
let boss = false; // the admin, whom the wait does not bind
let chosen = null; // the place the confirmation asks about
let tipped = null; // the place whose tooltip shows
let ticking = 0;
let apart = null; // the place this browser alone has, when it has one (placeApart)

/** A place by its name: one of the room's, or the one apart. */
const spotOf = (name) => (apart && name === apart.key ? apart : SPOTS[name]);
const isApart = (name) => Boolean(apart) && name === apart.key;
/** Where this page is: the place apart while it is there, the room's place otherwise. */
const whereAmI = () => (apart?.here() ? apart.key : placeShown());

/** A random number generator that draws the same city every time. */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function inside([x, y], polygon) {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within;
  }
  return within;
}

/**
 * The towers inside the wall, as three paths: the low blocks, the taller ones
 * and the brightest, which stand around the middle of the city. The avenues,
 * the metro and the expressway run between them.
 */
function blocks() {
  const random = seeded(11);
  const paths = ['', '', ''];
  const clear = (x, y) => Math.abs(x - 585) < 13 || Math.abs(y - 365) < 13 || Math.abs(x + y - 905) < 22 || (y > 428 && y < 452 && x > 420 && x < 650);
  for (let x = 358; x < 880; x += 18) {
    for (let y = 98; y < 584; y += 18) {
      const corners = [[x, y], [x + 15, y], [x, y + 15], [x + 15, y + 15]];
      if (!corners.every((corner) => inside(corner, WALL)) || clear(x + 7, y + 7) || random() < 0.18) continue;
      // The towers rise toward the middle of the city: taller and brighter there.
      const near = 1 - Math.hypot(x - 650, y - 300) / 300;
      const tall = random() < near * 0.7 ? 2 : random() < near + 0.25 ? 1 : 0;
      const w = Math.round(6 + random() * 9);
      const h = Math.round(6 + random() * 9);
      const dx = Math.round(random() * (15 - w));
      const dy = Math.round(random() * (15 - h));
      paths[tall] += `M${x + dx} ${y + dy}h${w}v${h}h${-w}z`;
    }
  }
  return paths.map((d, i) => `<path class="block b${i}" d="${d}"/>`).join('');
}

/** The dunes of the desert, outside the wall. */
function dunes() {
  const random = seeded(5);
  let d = '';
  for (let i = 0; i < 46; i += 1) {
    const x = 640 + random() * 360;
    const y = 250 + random() * 390;
    if (inside([x, y], WALL) || inside([x - 30, y + 20], WALL) || Math.hypot(x - SPOTS.desert.x, y - SPOTS.desert.y) < 40) continue;
    const w = 14 + random() * 22;
    d += `M${x.toFixed(0)} ${y.toFixed(0)}q${(w / 2).toFixed(0)} -${(w / 4).toFixed(0)} ${w.toFixed(0)} 0`;
  }
  return d;
}

/** The drawing of the map, all but the pins. */
function drawing() {
  const wall = `M${WALL.map((corner) => corner.join(' ')).join('L')}z`;
  const turrets = WALL.map(([x, y]) => `M${x - 5} ${y - 5}h10v10h-10z`).join('');
  return `<svg class="map-art" viewBox="0 0 ${WIDE} ${HIGH}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
<defs>
<pattern id="map-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0v40" class="graticule"/></pattern>
<pattern id="map-waves" width="24" height="12" patternUnits="userSpaceOnUse"><path d="M2 8q4-3 8 0" class="wave"/></pattern>
<radialGradient id="map-moon"><stop offset=".55" stop-color="#e9e4ff"/><stop offset="1" stop-color="#8f84c4"/></radialGradient>
<radialGradient id="map-glow"><stop offset="0" stop-color="#ff4fa3" stop-opacity=".28"/><stop offset="1" stop-color="#ff4fa3" stop-opacity="0"/></radialGradient>
</defs>
<rect width="${WIDE}" height="${HIGH}" fill="url(#map-grid)"/>
<path class="sea" d="M0 0H178C232 62 252 140 226 212 200 282 214 332 250 382 292 440 272 520 300 640H0Z"/>
<path class="sea-waves" d="M0 0H178C232 62 252 140 226 212 200 282 214 332 250 382 292 440 272 520 300 640H0Z" fill="url(#map-waves)"/>
<path class="coast" d="M178 0C232 62 252 140 226 212 200 282 214 332 250 382 292 440 272 520 300 640"/>
<path class="desert" d="${dunes()}"/>
<path class="ridge" d="M760 118 800 56 838 104M820 92 870 30 905 64 932 22 978 92M900 150 945 104 1000 150M962 60 1000 18"/>
<path class="snow" d="M861 42 870 30 879 42M924 34 932 22 940 34"/>
<path class="lift" d="M868 176 952 58"/>
<circle cx="650" cy="300" r="230" fill="url(#map-glow)"/>
<path class="wall-ground" d="${wall}"/>
${blocks()}
<path class="avenue" d="M585 94V582M352 365H878"/>
<path class="metro" d="M360 382 428 440H640L700 470H800L868 404"/>
<path class="stations" d="M428 440v0M534 440v0M640 440v0M800 470v0"/>
<path class="wall" d="${wall}"/>
<path class="turret" d="${turrets}"/>
<path class="gates" d="M384 496l18 12M852 424l20 8M780 140l14-12"/>
<path class="port" d="M262 426h-44v10h44M266 466h-50v10h50M272 506h-46v10h46M226 426v-18h18v18M222 466v-22h20v22M234 506v-18h18v18"/>
<path class="boxes" d="M232 430h8M246 430h8M232 470h10M248 470h10M240 510h8M256 510h8"/>
<path class="jetty" d="M214 300 152 320"/>
<path class="bridge" d="M0 606 296 560 394 504M0 590 292 545 386 494"/>
<path class="pylons" d="M70 586v-16M150 574v-16M230 562v-16"/>
<path class="road" d="M394 500 572 380M600 365H858L936 486"/>
<path class="traffic" d="M0 598 294 552 390 499 578 373"/>
<path class="terrace" d="M562 120h76v40h-76zM576 110h48v12h-48z"/>
<path class="dome" d="M422 216a23 23 0 0 1 46 0zM445 193v23M432 200l13 16 13-16"/>
<path class="mega" d="M632 240h46v46h-46zM718 186h40v40h-40zM776 352h38v38h-38zM480 274h36v36h-36z"/>
<path class="screen" d="M914 470h44v4h-44zM914 506q22-10 44 0M918 518q18-8 36 0"/>
<path class="shuttle" d="M430 178Q280 40 150 98"/>
<circle class="orbit" cx="98" cy="96" r="70"/>
<circle class="moon" cx="98" cy="96" r="50" fill="url(#map-moon)"/>
<path class="craters" d="M70 78a8 8 0 1 0 .1 0M112 120a11 11 0 1 0 .1 0M120 70a6 6 0 1 0 .1 0"/>
<g class="rose" transform="translate(62 470)"><path d="M0-26 6-6 26 0 6 6 0 26-6 6-26 0-6-6z"/><text y="-32">N</text></g>
<text class="area" x="70" y="230">LA BAIE</text>
<text class="area" x="150" y="540">LE PORT</text>
<text class="area" x="958" y="625">DÉSERT</text>
<text class="area" x="826" y="16">LES MONTS</text>
<text class="area wall-name" x="338" y="300" transform="rotate(-80 338 300)">MURAILLE</text>
</svg>`;
}

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name] ?? spotOf(name)?.icon ?? ''}"/></svg>`;
}

/** Seconds as the map says them: 1:35. */
function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function secondsLeft() {
  return Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000));
}

/** Why the room cannot leave now: the words of it, or '' when it can. */
function lockedBecause() {
  if (guest) return 'En invité : la carte se regarde, il faut ton lien personnel pour voyager.';
  if (jailed) return 'En prison : la carte attendra ta sortie.';
  const left = secondsLeft();
  return left && !boss ? `Prochain départ dans ${clock(left)}` : '';
}

/**
 * Why `name` is out of reach now, or '': the place apart takes nobody else,
 * and going back up to the room takes nobody either, so neither waits.
 */
function lockedFor(name) {
  if (isApart(name) || (whereAmI() !== placeShown() && name === placeShown())) return '';
  return lockedBecause();
}

/** Puts the pins, the list and the status in step with where the room is and how long it waits. */
function paint() {
  if (!dialog) return;
  const room = placeShown();
  const here = whereAmI();
  const away = here !== room;
  const left = secondsLeft();
  const locked = lockedBecause();
  const status = $('map-status');
  status.textContent = away
    ? `Rien que toi ici · la salle est ${SPOTS[room].to}`
    : jailed || guest
      ? locked
      : left
        ? boss
          ? `Admin : pas d’attente pour toi · les autres ${clock(left)}`
          : locked
        : 'Prêt au départ : choisis un lieu';
  status.dataset.state = locked && !away ? 'locked' : 'ready';
  dialog.style.setProperty('--wait', left && !boss ? String(left / 120) : '0');
  for (const button of dialog.querySelectorAll('[data-spot]')) {
    const name = button.dataset.spot;
    const isHere = name === here;
    const theRoom = away && name === room;
    const out = lockedFor(name);
    button.classList.toggle('here', isHere);
    button.classList.toggle('room', theRoom);
    button.classList.toggle('locked', Boolean(out) && !isHere);
    button.setAttribute('aria-current', isHere ? 'location' : 'false');
    const state = button.querySelector('.state');
    state.textContent = isHere ? ', vous êtes ici' : theRoom ? ', la salle est ici' : out ? `, ${out}` : '';
  }
  if (chosen) confirmFor(chosen, false);
  if (tipped) tip(tipped);
  if (left || ticking) {
    clearTimeout(ticking);
    ticking = left && dialog.open ? setTimeout(paint, 1000) : 0;
  }
}

/** Shows the name, the hour and the line of a place beside its pin. */
function tip(name) {
  const tipNode = $('map-tip');
  tipped = name && !narrow.matches ? name : null;
  if (!tipped) {
    tipNode.hidden = true;
    return;
  }
  const spot = spotOf(name);
  tipNode.querySelector('b').textContent = spot.name;
  tipNode.querySelector('.hour').textContent = spot.hour;
  tipNode.querySelector('p').textContent = spot.blurb;
  const here = whereAmI();
  const away = here !== placeShown();
  const locked = lockedFor(name);
  const next = tipNode.querySelector('.next');
  next.textContent =
    name === here
      ? 'Vous êtes ici'
      : isApart(name)
        ? spot.alone
        : away && name === placeShown()
          ? 'Remonter : la salle est ici'
          : locked || `${away ? 'Remonter et emmener' : 'Emmener'} tout le monde ${spot.to}`;
  next.classList.toggle('locked', Boolean(locked) && name !== here);
  tipNode.style.setProperty('--tint', spot.tint);
  tipNode.style.left = `${(spot.x / WIDE) * 100}%`;
  tipNode.style.top = `${(spot.y / HIGH) * 100}%`;
  tipNode.classList.toggle('below', spot.y < 200);
  tipNode.classList.toggle('left', spot.x > 820);
  tipNode.classList.toggle('right', spot.x < 180);
  tipNode.hidden = false;
}

/** Asks, inside the map, before taking everyone to `name`. `focus` moves the focus to its answer. */
function confirmFor(name, focus = true) {
  chosen = name;
  for (const button of dialog.querySelectorAll('[data-spot]')) button.classList.toggle('chosen', button.dataset.spot === name);
  const spot = spotOf(name);
  const panel = $('map-confirm');
  const where = whereAmI();
  const away = where !== placeShown();
  const here = name === where;
  // Back up to the room, from the place apart: nothing to wait for.
  const up = away && name === placeShown();
  const locked = lockedFor(name);
  panel.style.setProperty('--tint', spot.tint);
  panel.querySelector('.map-confirm-icon').innerHTML = icon(name);
  $('map-confirm-title').textContent = isApart(name)
    ? here
      ? `Tu es déjà ${spot.to}`
      : spot.ask
    : here
      ? `Tout le monde est déjà ${spot.to}`
      : up
        ? `Remonter ${spot.to} ?`
        : `${away ? 'Remonter et emmener' : 'Emmener'} tout le monde ${spot.to} ?`;
  $('map-confirm-text').textContent = up ? `La salle est là-haut. ${spot.blurb}` : `${spot.blurb} ${spot.hour}.`;
  const go = $('map-go');
  go.hidden = here;
  go.disabled = Boolean(locked);
  go.textContent = isApart(name)
    ? spot.action
    : up
      ? 'Remonter'
      : guest
        ? 'Réservé aux liens personnels'
        : locked && !jailed
          ? `Départ dans ${clock(secondsLeft())}`
          : jailed
            ? 'Pas depuis la prison'
            : 'Y aller';
  $('map-stay').textContent = here ? 'Fermer' : 'Annuler';
  panel.hidden = false;
  if (!focus) return;
  if (narrow.matches) panel.scrollIntoView({ block: 'nearest' });
  (go.hidden || go.disabled ? $('map-stay') : go).focus();
}

/** Puts the question away, and the focus back on the pin it was about. */
function dismiss() {
  const was = chosen;
  chosen = null;
  $('map-confirm').hidden = true;
  for (const button of dialog.querySelectorAll('.chosen')) button.classList.remove('chosen');
  if (was) dialog.querySelector(`${narrow.matches ? '.map-list' : '.map-pins'} [data-spot="${was}"]`)?.focus();
}

async function depart() {
  const name = chosen;
  const go = $('map-go');
  go.disabled = true;
  go.textContent = 'Départ…';
  const own = apart;
  const away = whereAmI() !== placeShown();
  let gone;
  if (isApart(name)) {
    // This browser alone goes there: the room stays where it is.
    gone = await own.go();
  } else if (away && name === placeShown()) {
    own.back();
    gone = true;
  } else {
    // The room leaves; this browser goes back up and leaves with it.
    gone = await leave(name);
    if (gone && away) own?.back();
  }
  if (gone) {
    dismiss();
    // The map steps aside: the room is seen leaving behind it.
    dialog.close();
  } else if (chosen === name) {
    confirmFor(name);
  }
}

/** The pin of a place over the drawing. */
function pin(name) {
  const spot = spotOf(name);
  return `<button type="button" class="pin${isApart(name) ? ' apart' : ''}" data-spot="${name}" style="left:${(spot.x / WIDE) * 100}%;top:${(spot.y / HIGH) * 100}%;--tint:${spot.tint}">
<span class="mark">${icon(name)}</span><span class="label">${spot.name}</span><span class="sr-only">, ${spot.hour}. ${spot.blurb}</span><span class="sr-only state"></span></button>`;
}

/** The places as a list, for a phone: around the map, from west to east, for a list that reads like the map. */
function listed() {
  const names = [...Object.keys(SPOTS), ...(apart ? [apart.key] : [])];
  return names
    .sort((a, b) => spotOf(a).x - spotOf(b).x)
    .map((name) => {
      const spot = spotOf(name);
      return `<li><button type="button"${isApart(name) ? ' class="apart"' : ''} data-spot="${name}" style="--tint:${spot.tint}"><span class="mark">${icon(name)}</span>
<span class="label">${spot.name}<small>${spot.hour}</small></span><span class="sr-only state"></span></button></li>`;
    })
    .join('');
}

/** The pins over the drawing, and the same places as a list, for a phone. */
function build() {
  const pins = [...Object.keys(SPOTS), ...(apart ? [apart.key] : [])].map(pin).join('');
  $('map-board').innerHTML = `${drawing()}<div class="map-pins">${pins}</div>`;
  $('map-list').innerHTML = listed();
}

/** Puts the pin of the place apart on the map, or takes it away, and the list with it. */
function drawApart() {
  dialog.querySelector('.map-pins .pin.apart')?.remove();
  if (apart) dialog.querySelector('.map-pins').insertAdjacentHTML('beforeend', pin(apart.key));
  $('map-list').innerHTML = listed();
  arrangeFor();
}

/** On a phone the list is what one goes through with the keyboard; elsewhere, the pins. */
function arrangeFor() {
  for (const pin of dialog.querySelectorAll('.map-pins .pin')) {
    pin.tabIndex = narrow.matches ? -1 : 0;
    pin.toggleAttribute('aria-hidden', narrow.matches);
  }
  tip(null);
}

/** Opens the map over the page. */
export function openMap() {
  if (!dialog || dialog.open) return;
  dismiss();
  dialog.showModal();
  paint();
  const here = dialog.querySelector(`${narrow.matches ? '.map-list' : '.map-pins'} [data-spot="${whereAmI()}"]`);
  if (!narrow.matches) {
    here?.focus();
    return;
  }
  // A phone opens it on the sheet, where the place shines, under the title and
  // the way out (map.css keeps them in sight): not down the list, without them.
  // The focus goes to the place in the list a frame later: Safari, which has
  // just put it on the first button, would otherwise scroll down to it all the same.
  showHere();
  requestAnimationFrame(() => {
    if (!dialog.open) return;
    here?.focus({ preventScroll: true });
    showHere();
  });
}

/** Scrolls the map to its top, then just far enough for the pin of the current place to show under its head. */
function showHere() {
  dialog.scrollTop = 0;
  const mark = dialog.querySelector(`.map-pins [data-spot="${whereAmI()}"]`);
  if (!mark) return;
  const view = dialog.getBoundingClientRect();
  const head = dialog.querySelector('.map-head').getBoundingClientRect();
  const box = mark.getBoundingClientRect();
  // Room for its « Ici » over it, and a little under it.
  if (box.bottom + 12 > view.bottom) dialog.scrollTop = (box.top + box.bottom) / 2 - (head.bottom + view.bottom) / 2;
}

/**
 * Follows what each poll says: `wait`, the seconds before the map may take
 * the room somewhere again; `jailed`, whether this browser is in jail;
 * `admin`, whether it runs the page, which the wait does not bind; and
 * `guest`, whether it only watches, the room being « sur invitation ».
 */
export function renderMap({ wait = 0, jailed: inJail = false, admin = false, guest: watching = false } = {}) {
  waitUntil = wait ? Date.now() + wait * 1000 : 0;
  jailed = inJail;
  boss = admin;
  guest = watching;
  if (dialog?.open) paint();
}

/**
 * Gives this browser a place of its own on the map, or takes it away (null).
 * `spot` is drawn as the others are, { key, x, y, name, to, hour, tint, blurb,
 * icon }, with an `icon` path of its own; `ask`, `action` and `alone` are the
 * words of its question, its button and its tooltip. `go()` takes this browser
 * there, a promise of whether it went; `here()` says whether it is there; and
 * `back()` brings it back to the room.
 */
export function placeApart(spot) {
  if (spot === apart) return;
  if (apart && (chosen === apart.key || tipped === apart.key)) {
    chosen = null;
    $('map-confirm').hidden = true;
    tip(null);
  }
  apart = spot;
  if (!dialog) return;
  drawApart();
  if (dialog.open) paint();
}

/** Builds the map. `go(name)` posts a trip to the place `name`: a promise of whether the room left. */
export function setUpMap(go) {
  dialog = $('map-dialog');
  if (!dialog) return;
  leave = go;
  build();
  arrangeFor();
  narrow.addEventListener('change', arrangeFor);
  dialog.addEventListener('click', (event) => {
    const box = dialog.getBoundingClientRect();
    const out = event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    // A click on the backdrop, around the map, closes it; a keyboard "click" has no place.
    if (out && event.detail) dialog.close();
    const pin = event.target.closest('[data-spot]');
    if (pin) confirmFor(pin.dataset.spot);
  });
  const pins = dialog.querySelector('.map-pins');
  pins.addEventListener('pointerover', (event) => tip(event.target.closest('.pin')?.dataset.spot));
  pins.addEventListener('pointerleave', () => tip(dialog.querySelector('.map-pins .pin:focus-visible')?.dataset.spot));
  // Not for the focus the map gives its current place as it opens under the pointer.
  pins.addEventListener('focusin', (event) => event.target.matches(':focus-visible') && tip(event.target.closest('.pin')?.dataset.spot));
  pins.addEventListener('focusout', () => tip(null));
  // Escape first puts the question away, then closes the map.
  dialog.addEventListener('cancel', (event) => {
    if (!chosen) return;
    event.preventDefault();
    dismiss();
  });
  dialog.addEventListener('close', () => {
    clearTimeout(ticking);
    ticking = 0;
    tip(null);
  });
  $('map-close').addEventListener('click', () => dialog.close());
  $('map-stay').addEventListener('click', dismiss);
  $('map-go').addEventListener('click', depart);
}
