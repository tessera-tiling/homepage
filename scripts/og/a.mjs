// A: the logo is a lit window in a dark room; its light falls through the glass on the floor tiles.
import { logo, page } from './lib.mjs';

const TILE = 120;
const tiles = Array.from({ length: 9 * 22 }, (_, i) => {
  const x = i % 22, y = Math.floor(i / 22), shade = [.0, .035, .015, .05, .025][(x * 7 + y * 3) % 5];
  return `<rect x="${x * TILE + 2}" y="${y * TILE + 2}" width="${TILE - 4}" height="${TILE - 4}" rx="5" fill="#fff" fill-opacity="${shade}"/>`;
}).join('');

export default (lang) => page(lang, 'dark', `
.halo{position:absolute;left:788px;top:56px;width:344px;height:344px;filter:blur(60px) saturate(1.3);opacity:.5}
.halo .logo,.light .logo{inset:0;width:100%;height:100%}
.window{left:788px;top:56px;width:344px;height:344px}
.room{position:absolute;left:0;top:440px;width:1200px;height:190px;overflow:hidden;perspective:2000px;perspective-origin:80% -160px;background:var(--gray-dk-950)}
.floor{position:absolute;left:-720px;top:0;width:2640px;height:1080px;transform-origin:50% 0;transform:rotateX(80deg);background:var(--gray-dk-900)}
.floor>svg{position:absolute;inset:0}
.light{position:absolute;left:1300px;top:34px;width:400px;height:470px;transform:skewX(36deg) scaleY(-1);transform-origin:50% 50%}
.soft{filter:blur(38px) saturate(1.4);opacity:.7}
.sharp{filter:blur(5px);opacity:.85}
h1{left:64px;top:50px;width:656px;height:276px}
.name{left:68px;top:374px}
`, `
<div class="halo">${logo}</div>${logo.replace('"logo"', '"logo window"')}
<div class="room"><div class="floor">
<div class="light soft">${logo}</div><div class="light sharp">${logo}</div>
<svg width="2640" height="1080"><g>${tiles}</g><path d="${Array.from({ length: 23 }, (_, i) => `M${i * TILE} 0V1080`).join('')}${Array.from({ length: 10 }, (_, i) => `M0 ${i * TILE}H2640`).join('')}" stroke="var(--gray-dk-950)" stroke-width="5"/></svg>
</div></div>
<h1></h1><div class="name"><b>Tessera</b>&ensp;Linux · macOS · Windows 11</div>`, { lines: '2,3', max: 126 });
