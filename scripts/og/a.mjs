// A: the animated logo is a lit window in a room; each piece throws its own light on the floor tiles.
import { logo, page, phases } from './lib.mjs';

// The `glow` keyframes of tessera-animated.svg: up until 12 %, down until 32 %, each with cubic-bezier(.45,0,.55,1).
function ease(x) {
  let lo = 0, hi = 1;
  for (let n = 0; n < 24; n += 1) {
    const u = (lo + hi) / 2;
    if (3 * (1 - u) ** 2 * u * .45 + 3 * (1 - u) * u * u * .55 + u ** 3 < x) lo = u; else hi = u;
  }
  return 3 * (1 - lo) * lo * lo + lo ** 3;
}
const glow = (p) => (p < .12 ? ease(p / .12) : p < .32 ? 1 - ease((p - .12) / .2) : 0);
/** The glow of the 16 pieces at a moment of the common loop (0 to 1); 0 is the first instant of the file and the still card. */
export const levels = (time) => phases.map((phase) => glow((phase + time) % 1));

const lit = (n) => `var(--l${n})`;
/** Gives every piece of the logo its own light: the glow as in the file, the glass itself as `base` says. */
function pieces(base) {
  let i = -1;
  return logo.replace(/<polygon (class="g" )?(points="[^"]+" fill="(?:#|url\(#l)[^"]+")\/>/g, (all, isGlow, rest) => {
    i += 1;
    if (i > 31) return all; // the facets of the white T
    return `<polygon ${isGlow ?? ''}${rest} style="${isGlow ? `opacity:${lit(i % 16)}` : base(i)}"/>`;
  });
}
const windowPane = pieces(() => '').replace('"logo"', '"logo window"');
// Dark glass lets little light through, lit glass all of it.
const light = pieces((i) => `fill-opacity:calc(.24 + .76*${lit(i)})`);

const ROOMS = {
  dark: { theme: 'dark', wall: 'var(--gray-dk-950)', wallJoint: 'var(--gray-dk-950)', joint: 'var(--gray-dk-950)', under: 'var(--gray-dk-900)', line: 'var(--gray-dk-950)', tile: .04, rim: .06, soft: .7, saturate: 1.4, halo: .42 },
  light: { theme: 'light', wall: 'var(--paper)', wallJoint: 'color-mix(in srgb,var(--vitral-lead) 13%,var(--paper))', joint: 'color-mix(in srgb,var(--vitral-lead) 13%,var(--paper))', under: 'color-mix(in srgb,var(--vitral-lead) 13%,var(--paper))', tile: .24, rim: .5, soft: .7, saturate: 1.9, halo: .42 },
};
const tiles = (name, w, h, size, gap, paint, line = 'none') => `<svg width="${w}" height="${h}"><pattern id="${name}" width="${size}" height="${size}" patternUnits="userSpaceOnUse"><rect x="${gap / 2}" y="${gap / 2}" width="${size - gap}" height="${size - gap}" rx="5" ${paint}/><path d="M0 ${size}V0H${size}V${size}H0" fill="none" stroke="${line}" stroke-width="${gap}"/></pattern><rect width="100%" height="100%" fill="url(#${name})"/></svg>`;

export function card(lang, room) {
  const r = ROOMS[room];
  return page(lang, r.theme, `
:root{${levels(0).map((l, i) => `--l${i}:${l.toFixed(3)}`).join(';')}}
.wall{position:absolute;inset:0 0 144px;background:${r.wallJoint}}
.wall svg{position:absolute;left:14px;top:4px}
/* The joints fade out behind the words. */
.wall::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,${r.wall} 58%,transparent 76%)}
.halo{position:absolute;left:734px;top:44px;width:400px;height:400px;filter:blur(50px) saturate(1.4);opacity:${r.halo}}
.halo .logo,.light .logo{inset:0;width:100%;height:100%}
.window{left:734px;top:44px;width:400px;height:400px}
.room{position:absolute;left:0;top:486px;width:1200px;height:144px;overflow:hidden;perspective:2000px;perspective-origin:80% -160px;background:${r.joint}}
.floor{position:absolute;left:-720px;top:0;width:2640px;height:1080px;transform-origin:50% 0;transform:rotateX(80deg);background:${r.under}}
.floor>svg{position:absolute;inset:0}
.light{position:absolute;left:1300px;top:26px;width:400px;height:330px;transform:skewX(36deg) scaleY(-1)}
.soft{filter:blur(36px) saturate(${r.saturate});opacity:${r.soft}}
.sharp{filter:blur(5px) saturate(${r.saturate});opacity:.92}
.text{left:64px;top:44px;width:634px;height:400px}
h1{height:250px}
`, `<div class="wall">${tiles('wall', 1200, 482, 120, 4, `fill="${r.wall}"`)}</div>
<div class="halo">${logo}</div>${windowPane}
<div class="room"><div class="floor">
<div class="light soft">${light}</div><div class="light sharp">${light}</div>
${tiles('floor', 2640, 1080, 120, 5, `fill="var(--gray-0)" fill-opacity="${r.tile}" stroke="var(--gray-0)" stroke-opacity="${r.rim}" stroke-width="2"`, r.line)}
</div></div>`, { lines: '2,3', max: 126 });
}

export default (lang) => card(lang, 'dark');
