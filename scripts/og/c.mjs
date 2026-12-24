// C: quiet paper, one very large lit logo that throws its colours on the page, one large title.
import { logo, page } from './lib.mjs';

const S = 468, X = 60, Y = 81;
const cast = [[8, 22, 14, .4], [18, 58, 30, .32], [40, 96, 48, .14]]
  .map(([x, y, blur, opacity]) => `<div class="cast" style="transform:translate(${x}px,${y}px);filter:blur(${blur}px) saturate(1.4);opacity:${opacity}">${logo}</div>`).join('');

export default (lang) => page(lang, 'light', `
.window,.cast{left:${X}px;top:${Y}px;width:${S}px;height:${S}px}
.cast{position:absolute}.cast .logo{width:100%;height:100%}
.text{left:572px;top:${Y}px;width:568px;height:${S}px}
h1{height:320px}
`, `${cast}${logo.replace('"logo"', '"logo window"')}`, { lines: '2,3', max: 124 });
