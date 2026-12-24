// Layout math for the story stage. A rect is [x, y, w, h] as fractions of the usable screen area.
type Rect = [number, number, number, number];
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

export const LAYOUTS: Record<string, (n: number) => Rect[]> = {
  pile: (n) => ([[.04, .06, .5, .62], [.3, .2, .46, .56], [.1, .36, .42, .54], [.46, .04, .5, .5], [.24, .46, .56, .5]] as Rect[]).slice(0, n),
  tall: (n) => [[0, 0, .55, 1], ...range(n - 1).map((i): Rect => [.55, i / (n - 1), .45, 1 / (n - 1)])],
  'tall-right': (n) => LAYOUTS.tall(n).map(([x, y, w, h]): Rect => [1 - x - w, y, w, h]),
  wide: (n) => [[0, 0, 1, .58], ...range(n - 1).map((i): Rect => [i / (n - 1), .58, 1 / (n - 1), .42])],
  grid: (n) => {
    const c = Math.ceil(Math.sqrt(n)), r = Math.ceil(n / c);
    return range(n).map((i): Rect => {
      const row = Math.floor(i / c), inRow = row === r - 1 ? n - c * (r - 1) : c;
      return [(i % c) / inRow, row / r, 1 / inRow, 1 / r];
    });
  },
  bsp: (n) => {
    let x = 0, y = 0, w = 1, h = 1;
    return range(n).map((i): Rect => {
      if (i === n - 1) return [x, y, w, h];
      if (i % 2 === 0) { w /= 2; x += w; return [x - w, y, w, h]; }
      h /= 2; y += h; return [x, y - h, w, h];
    });
  },
  'middle-wide': (n) => {
    const left = Math.ceil((n - 1) / 2), right = n - 1 - left;
    return [[.25, 0, .5, 1], ...range(left).map((i): Rect => [0, i / left, .25, 1 / left]), ...range(right).map((i): Rect => [.75, i / right, .25, 1 / right])];
  },
  column: (n) => n < 2 ? [[0, 0, 1, 1]] : [[0, 0, .5, 1], ...range(n - 1).map((i): Rect => [.5 + i * .5 / (n - 1), 0, .5 / (n - 1), 1])],
  row: (n) => n < 2 ? [[0, 0, 1, 1]] : [[0, 0, 1, .5], ...range(n - 1).map((i): Rect => [0, .5 + i * .5 / (n - 1), 1, .5 / (n - 1)])],
  // An illustrative custom layout: a golden spiral.
  spiral: (n) => {
    let x = 0, y = 0, w = 1, h = 1;
    const g = .618;
    return range(n).map((i): Rect => {
      if (i === n - 1) return [x, y, w, h];
      const k = i % 4;
      if (k === 0) { const r: Rect = [x, y, w * g, h]; x += w * g; w *= 1 - g; return r; }
      if (k === 1) { const r: Rect = [x, y, w, h * g]; y += h * g; h *= 1 - g; return r; }
      if (k === 2) { const r: Rect = [x + w * (1 - g), y, w * g, h]; w *= 1 - g; return r; }
      const r: Rect = [x, y + h * (1 - g), w, h * g]; h *= 1 - g; return r;
    });
  },
};

// The layouts the story scrubs through, in order.
export const CYCLE = ['tall', 'wide', 'grid', 'bsp', 'middle-wide', 'column', 'tall-right', 'row'] as const;
export const PLATFORMS = ['gnome', 'kde', 'xfce', 'macos', 'windows'] as const;
// Usable area per desktop panel: [top inset, bottom inset] as screen fractions.
const INSET: Record<string, [number, number]> = { plain: [.044, 0], gnome: [.044, 0], kde: [0, .07], xfce: [.044, 0], macos: [.036, 0], windows: [0, .07] };

/** CSS box (percent of the screen) of every window slot, or null for a window the layout leaves out. */
export function boxes(layout: string, n: number, platform: string, slots: number) {
  const [t, b] = INSET[platform], gx = .008, gy = .0128, rects = LAYOUTS[layout](n);
  return range(slots).map((i) => {
    const r = rects[i];
    return r ? {
      left: `${(gx + r[0] * (1 - 2 * gx)) * 100 + gx * 50}%`,
      top: `${(t + gy + r[1] * (1 - t - b - 2 * gy)) * 100 + gy * 50}%`,
      width: `${(r[2] * (1 - 2 * gx) - gx) * 100}%`,
      height: `${(r[3] * (1 - t - b - 2 * gy) - gy) * 100}%`,
    } : null;
  });
}
