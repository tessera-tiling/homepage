// C: quiet paper in the white glass of the T; title and name take exactly the height of the T beside them.
import { logo, page } from './lib.mjs';

const S = 440, X = 72, Y = 95;
const at = (v) => (v - 24.37) / 207.26 * S; // icon units to card pixels
const top = Y + at(69.427), foot = Y + at(186.573);
const cast = [[16, 20, 14, .4], [44, 54, 30, .32], [92, 104, 54, .12]]
  .map(([x, y, blur, opacity]) => `<div class="cast" style="transform:translate(${x}px,${y}px);filter:blur(${blur}px) saturate(1.4);opacity:${opacity}">${logo}</div>`).join('');

export default (lang) => page(lang, 'light', `
.window,.cast{left:${X}px;top:${Y}px;width:${S}px;height:${S}px}
.cast{position:absolute}.cast .logo{width:100%;height:100%}
.facets{position:absolute;inset:0}
h1{left:568px;top:${top - 18}px;width:572px;height:200px}
.name{left:572px;top:${foot - 24}px}
`, `<svg class="facets" width="1200" height="630"><path d="M0 0H470L250 630H0Z" fill="var(--screen-1)"/><path d="M690 630L1200 486V630Z" fill="var(--screen-1)"/></svg>
${cast}${logo.replace('"logo"', '"logo window"')}
<h1></h1><div class="name"><b>Tessera</b>&ensp;Linux · macOS · Windows 11</div>`, { lines: '2,3', max: 124 });
