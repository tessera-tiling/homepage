// B: on one dark screen the lit logo stands in the large window; its shards fly out and build the four small ones.
import { defs, logo, page, shards } from './lib.mjs';

const SCREEN = { x: 60, y: 34, w: 1080, h: 352 };
const PAD = 12, GAP = 10, BAR = 22, R = 9;
const area = { x: SCREEN.x + PAD, y: SCREEN.y + PAD, w: SCREEN.w - 2 * PAD, h: SCREEN.h - 2 * PAD };
// The page's "Main on left": 55 % for the large window, the rest in four equal rows.
const main = { x: area.x, y: area.y, w: area.w * .55 - GAP / 2, h: area.h };
const small = [0, 1, 2, 3].map((i) => {
  const h = (area.h - 3 * GAP) / 4;
  return { x: area.x + area.w * .55 + GAP / 2, y: area.y + i * (h + GAP), w: area.w * .45 - GAP / 2, h };
});
const L = { s: 276, x: main.x + 26, y: main.y + BAR + (main.h - BAR - 276) / 2 };
const COLOURS = ['teal', 'orange', 'pink', 'green'];

const k = L.s / 204.8;
const centre = (pts) => [0, 1].map((d) => pts.reduce((n, p) => n + p[d], 0) / pts.length);
const glass = (pts, { fill, glow }) => [fill, glow].map((f) => `<polygon points="${pts.map((p) => p.map((n) => n.toFixed(1)).join()).join(' ')}" fill="${f}"/>`).join('');
const corners = ({ x, y, w, h }) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
// In flight, one per window: shard, centre (y from the middle of its window), turn, and how far its shape is on the way to a window.
const flight = [[0, 498, 13, -6, .2], [4, 524, 9, 7, .2], [10, 498, 5, -7, .2], [14, 524, 0, 5, .2]];
const flying = flight.map(([i, x, dy, turn, t]) => {
  const { points, piece } = shards[i];
  const y = small[piece].y + small[piece].h / 2 + dy;
  const goal = corners({ x: -small[piece].w / 2, y: -small[piece].h / 2, w: small[piece].w, h: small[piece].h }), c = centre(points);
  const pts = points.map((p, n) => [0, 1].map((d) => (d ? y : x) + (p[d] - c[d]) * k * .74 * (1 - t) * (d ? 1 : 1.35) + goal[n][d] * t));
  return `<g transform="rotate(${turn} ${x} ${y})">${glass(pts, shards[i])}</g>`;
}).join('');
// Each window is one pane in two tones of its glass, with the contents of the page's drawn windows.
const TONES = [[3, 1], [7, 6], [10, 9], [13, 12]];
const pane = (w, i) => {
  const [dark, light] = TONES[i].map((n) => shards[n]);
  return `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" fill="${dark.fill}"/>`
    + `<path d="M${w.x} ${w.y}h${w.w * (.62 - i * .09)}l-46 ${w.h}H${w.x}z" fill="${light.fill}"/>`
    + `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" fill="${light.glow}"/>`;
};
const line = (w, x, y, width) => `<rect x="${w.x + x}" y="${w.y + BAR + y}" width="${width}" height="8" rx="4"/>`;
const contents = [
  (w) => [[14, 130], [44, 270], [44, 190]].map(([x, l], n) => line(w, x, 8 + n * 14, l)).join(''),
  (w) => `<rect x="${w.x + 14}" y="${w.y + BAR + 9}" width="150" height="${w.h - BAR - 18}" rx="5"/>` + [230, 150].map((l, n) => line(w, 184, 13 + n * 18, l)).join(''),
  (w) => [0, 1].map((n) => `<circle cx="${w.x + 22}" cy="${w.y + BAR + 15 + n * 22}" r="8"/>${line(w, 42, 11 + n * 22, [330, 250][n])}`).join(''),
  (w) => Array.from({ length: 5 }, (_, n) => `<rect x="${w.x + 14 + n * (w.w - 16) / 5}" y="${w.y + BAR + 9}" width="${(w.w - 16) / 5 - 12}" height="${w.h - BAR - 18}" rx="5"/>`).join(''),
];
const rect = (w, extra = '') => `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${w.h}" rx="${R}" ${extra}/>`;
const bar = (w, i) => `<rect x="${w.x}" y="${w.y}" width="${w.w}" height="${BAR}" fill="var(--term-bar)"/><rect x="${w.x + 8}" y="${w.y + 6}" width="10" height="10" rx="2.5" fill="var(--vitral-${COLOURS[i]})"/>`
  + [14, 26, 38].map((d) => `<circle cx="${w.x + w.w - d}" cy="${w.y + 11}" r="2.5" fill="var(--term-text)"/>`).join('');

export default (lang) => page(lang, 'light', `
.window,.halo{left:${L.x}px;top:${L.y}px;width:${L.s}px;height:${L.s}px}
.mainlight{position:absolute;inset:0;clip-path:inset(${main.y + BAR}px ${1200 - main.x - main.w}px ${630 - main.y - main.h}px ${main.x}px round 0 0 ${R}px ${R}px)}
.halo{position:absolute;filter:blur(44px) saturate(1.3);opacity:.55}
.halo .logo{width:100%;height:100%}
.art{position:absolute;inset:0}
.glass{stroke:var(--vitral-lead);stroke-width:2.6;stroke-linejoin:round}
.lit{filter:blur(16px) saturate(1.3);opacity:.6}
.text{left:60px;top:398px;width:1080px;height:200px;gap:26px}
h1{height:122px}
.name{flex-direction:row;align-items:baseline;gap:22px}
.name b{font-size:41px}
`, `<svg class="art" width="1200" height="630">${defs}
<clipPath id="wins">${[main, ...small].map((w) => rect(w)).join('')}</clipPath>
${`<rect x="${SCREEN.x}" y="${SCREEN.y}" width="${SCREEN.w}" height="${SCREEN.h}" rx="20" fill="var(--gray-dk-950)"/>`}
<g clip-path="url(#wins)">${[main, ...small].map((w) => rect(w, 'fill="var(--term-bg)"')).join('')}
${small.map(pane).join('')}<g fill="var(--gray-0)" fill-opacity=".62">${small.map((w, i) => contents[i](w)).join('')}</g>${[main, ...small].map((w, i) => bar(w, i && i - 1)).join('')}</g>
${rect(main, 'fill="none" stroke="var(--vitral-teal)" stroke-width="2"')}</svg>
<div class="mainlight"><div class="halo">${logo}</div></div>
<svg class="art" width="1200" height="630"><clipPath id="screen">${rect(SCREEN)}</clipPath><g clip-path="url(#screen)"><g class="lit">${flying}</g></g><g class="glass">${flying}</g></svg>
${logo.replace('"logo"', '"logo window"')}`, { lines: '1,1', max: 129 });
