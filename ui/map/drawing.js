// @ts-check
// The places of the map and its drawing, moved as they were from the map
// written by hand: the sixteen places of the scenery, the bay and its port, the
// expressway, the towers inside the wall, the desert and the mountains outside,
// and the moon up in a corner. The drawing is one string of SVG, the same
// every time: Map.svelte puts it in the board as it is, under the pins.

// Where each place stands on the map, in the units of its drawing (1000 by
// 640), what it is, its hour, and how to say that everyone goes there.
export const SPOTS = {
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
export const ICONS = {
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

export const WIDE = 1000;
export const HIGH = 640;
// The wall of the city, corner by corner, and the gates the roads go through.
const WALL = [[380, 150], [520, 92], [720, 98], [850, 190], [880, 360], [820, 520], [640, 585], [430, 575], [365, 430], [350, 280]];

/** A random number generator that draws the same city every time. */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {number[]} point
 * @param {number[][]} polygon
 */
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

/** The drawing, drawn once: the same city every time. */
export const ART = drawing();

/** Seconds as the map says them: 1:35. */
export function clock(seconds) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
