// Build-time extraction of the final window rectangles of each layout SVG.
// The SVG viewBox is 160x100; results are fractions (0..1) of that canvas.
const svgs = import.meta.glob('../../assets/app/layouts/*.svg', {
  eager: true,
  query: '?raw',
  import: 'default',
}) as Record<string, string>;

export interface Frame { x: number; y: number; w: number; h: number; accent: boolean }
export interface LayoutFrames { name: string; frames: Frame[] }

const W = 160;
const H = 100;
const last = (values: string): number[] => values.split(';').pop()!.trim().split(/\s+/).map(Number);

function attr(block: string, rectTag: string, attribute: string): number | undefined {
  const m = rectTag.match(new RegExp(`${attribute}="([\\d.]+)"`));
  const anim = block.match(new RegExp(`<animate attributeName="${attribute}"[^>]*?values="([^"]+)"`));
  const v = anim ? last(anim[1])[0] : m ? Number(m[1]) : undefined;
  return v;
}

function parse(svg: string): Frame[] | undefined {
  const blocks = svg.split(/(?=<g class="(?:window|accent)")/).slice(1);
  const frames: Frame[] = [];
  for (const raw of blocks) {
    const block = raw.slice(0, raw.indexOf('</g>'));
    const accent = block.startsWith('<g class="accent"');
    const tx = block.match(/<animateTransform[^>]*?values="([^"]+)"/);
    const staticT = block.match(/transform="translate\(([\d.]+) ([\d.]+)\)"/);
    const pos = tx ? last(tx[1]) : staticT ? [Number(staticT[1]), Number(staticT[2])] : undefined;
    const rect = block.match(/<rect width="[^"]*" height="[^"]*"[^>]*>/);
    if (!pos || !rect) return undefined;
    const rectEnd = block.indexOf('</rect>');
    const rectBlock = block.slice(0, rectEnd < 0 ? undefined : rectEnd);
    const w = attr(rectBlock, rect[0], 'width');
    const h = attr(rectBlock, rect[0], 'height');
    if (![...pos, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
    frames.push({ x: pos[0] / W, y: pos[1] / H, w: w! / W, h: h! / H, accent });
  }
  return frames.length === 4 ? frames : undefined;
}

/** Canonical Tessera layout keys use `3column-*`/`4column-*`; asset files spell them out. */
export const canonicalName = (file: string) => file.replace('three-column', '3column').replace('four-column', '4column');

export const layoutFrames: LayoutFrames[] = [];
export const omittedLayouts: string[] = [];
for (const [path, svg] of Object.entries(svgs).sort(([a], [b]) => a.localeCompare(b))) {
  const file = path.split('/').pop()!.replace(/\.svg$/, '');
  const frames = parse(svg);
  if (frames) layoutFrames.push({ name: canonicalName(file), frames });
  else omittedLayouts.push(file);
}
