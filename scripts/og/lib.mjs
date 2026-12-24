// Shared parts of the card for shared links: the page's tokens and faces, the logo frozen in its glow, and the title setting.
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url));
const icon = read('src/assets/app/icons/tessera-animated.svg').toString();
// `astro build` downloads these files (astro.config.mjs `fonts`).
const face = (family, file, style, weight) => `@font-face{font-family:"${family}";font-style:${style};font-weight:${weight};src:url(data:font/woff2;base64,${read(`node_modules/.astro/fonts/${file}.woff2`).toString('base64')})}`;

/** Korean: a serif with a real bold cut, Noto Serif KR (SIL Open Font License 1.1), named by NOTO_SERIF_KR. */
function korean() {
  const file = process.env.NOTO_SERIF_KR;
  if (!file) throw new Error('NOTO_SERIF_KR must name NotoSerifKR[wght].ttf (github.com/google/fonts, ofl/notoserifkr)');
  return `@font-face{font-family:"Noto Serif KR";font-weight:200 900;src:url(data:font/ttf;base64,${readFileSync(file).toString('base64')})}:lang(ko) h1{font-family:"Noto Serif KR"}`;
}

/** The animated logo with every shard at the peak of its glow, cut to the tile. */
export const logo = icon
  .slice(icon.indexOf('<svg'))
  .replace(/<title[\s\S]*?<\/title>|<desc[\s\S]*?<\/desc>|<style[\s\S]*?<\/style>/g, '')
  .replace(/ style="animation[^"]*"/g, '')
  .replace(/<svg[^>]*>/, '<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="24.37 24.37 207.26 207.26">');

/** The 16 shards: corner points, glass colour and glow, in the order teal, orange, pink, green (four of each). */
const polygons = [...icon.matchAll(/<polygon (?:class="(g)" )?points="([^"]+)" fill="([^"]+)"/g)];
export const shards = polygons.slice(0, 16).map(([, , points, fill], i) => ({
  points: points.split(' ').map((p) => p.split(',').map(Number)), fill, glow: polygons[i + 16][3], piece: Math.floor(i / 4),
}));
/** Where each glow of the animated logo is in its own cycle when the file starts (0 to 1). */
export const phases = [...icon.matchAll(/animation-duration:([\d.]+)s;animation-delay:-([\d.]+)s/g)].map(([, duration, delay]) => delay / duration);
export const defs = icon.match(/<defs>[\s\S]*?<\/defs>/)[0];

/** First sentence of the page title, as phrases that a line may end after. */
export function phrases(lang) {
  const title = JSON.parse(read(`src/i18n/${lang}.json`))['landing.title'].replaceAll('\u2060', '');
  const first = title.split(/(?<=[.!?。！？])/)[0];
  // Chinese has no spaces: break between words, never before a particle or punctuation.
  if (lang.startsWith('zh')) return [...new Intl.Segmenter(lang, { granularity: 'word' }).segment(first)].map((s) => s.segment).join('|').replace(/\|(?=[了的吧。！？，、])/g, '').split('|');
  return /[\u3040-\u30ff]/.test(first) ? first.split(/(?<=[を、])/) : first.split(' ');
}

// Runs in the page: the largest type that fits data-lines="min,max" in the box, with no word alone on a line.
function setTitle() {
  const h1 = document.querySelector('h1');
  const words = JSON.parse(h1.dataset.words);
  const cjk = /[\u3040-\u30ff\u4e00-\u9fff]/.test(words.join(''));
  const [min, max] = h1.dataset.lines.split(',').map(Number);
  const splits = (from, n) => (n === 1 ? [[words.slice(from)]]
    : words.slice(from + 1).flatMap((_, i) => splits(from + 1 + i, n - 1).map((rest) => [words.slice(from, from + 1 + i), ...rest])));
  const { width, height } = h1.getBoundingClientRect();
  let best = { size: 0 };
  for (let n = Math.min(min, words.length); n <= Math.min(max, words.length); n += 1) {
    for (const lines of splits(0, n)) {
      if (!cjk && words.length > 1 && lines.some((l) => l.length < 2)) continue;
      if (!cjk && lines.slice(0, -1).some((l) => /^\p{Script=Latin}{1,2}$/u.test(l.at(-1)))) continue; // no article or preposition at a line end
      h1.style.fontSize = '100px';
      h1.innerHTML = lines.map((l) => `<span>${l.join(cjk ? '' : ' ')}</span>`).join('');
      const wide = Math.max(...[...h1.children].map((s) => s.getBoundingClientRect().width));
      const size = Math.min(100 * width / wide, 100 * height / [...h1.children].reduce((sum, s) => sum + s.offsetHeight, 0), Number(h1.dataset.max));
      if (size > best.size) best = { size, html: h1.innerHTML };
    }
  }
  h1.innerHTML = best.html;
  h1.style.fontSize = `${best.size}px`;
  h1.style.height = 'auto';
}

export function page(lang, theme, css, body, { lines, max }) {
  return `<!doctype html><html lang="${lang}" data-theme="${theme}"><meta charset="utf-8"><style>
${face('Instrument Serif', '0758a5bd40b322c1', 'normal', 400)}
${face('Bricolage Grotesque', 'edec2482749ec167', 'normal', '200 800')}
${read('src/styles/tokens.css')}
*{box-sizing:border-box}
body{margin:0;position:relative;width:1200px;height:630px;overflow:hidden;background:var(--color-bg);color:var(--color-text);font-family:var(--font-sans);-webkit-font-smoothing:antialiased}
/* One rule for all: title, a fixed gap, name, systems; the block is centred in its space. */
.text{position:absolute;display:flex;flex-direction:column;justify-content:center;gap:34px}
h1{margin:0;width:100%;font:400 100px/.96 var(--font-serif);letter-spacing:-.025em}
h1 span{display:block;width:max-content;white-space:nowrap}
:lang(ru) h1{line-height:1.08}
:lang(ko) h1,:lang(zh) h1{line-height:1.24;font-weight:600}
:lang(ja) h1{line-height:1.24;letter-spacing:-.04em;font-weight:600} /* the regular Mincho is too thin at 300 px */
.logo{display:block;position:absolute}
.name{display:flex;flex-direction:column;gap:12px;font-size:41px;line-height:1;letter-spacing:-.01em;white-space:nowrap;color:var(--color-text-muted)}
.name b{font-size:50px;font-weight:700;color:var(--color-text);letter-spacing:-.015em}
${lang === 'ko' ? korean() : ''}
${css}</style><body>${body}
<div class="text"><h1 data-lines="${lines}" data-max="${max}" data-words='${JSON.stringify(phrases(lang))}'></h1><div class="name"><b>Tessera Tiling</b><span>Linux · macOS · Windows 11</span></div></div>
<script>Promise.all([...document.fonts].map((font) => font.load())).then(() => { (${setTitle})(); document.documentElement.dataset.set = ''; })</script>`;
}
