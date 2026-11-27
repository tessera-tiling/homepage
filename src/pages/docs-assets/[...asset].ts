import { readdir, readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

import type { APIRoute } from 'astro';

// Astro builds run with the repo root as cwd; wiki/images is published once, shared by every locale, under /docs-assets/.
const images = resolve(process.cwd(), 'wiki/images');
const imageTypes: Record<string, string> = {
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
};

async function files(directory: string, prefix = ''): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(entries.filter((entry) => !entry.name.startsWith('.')).map(async (entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return files(join(directory, entry.name), relative);
    return entry.isFile() ? [relative] : [];
  }));
  return paths.flat();
}

// SVG animations (SMIL) cannot be paused inside an <img>, so animated layout SVGs get a still sibling
// (<name>.still.svg) with every animation element removed; the base attributes are the final frame.
const isAnimatedSvg = (path: string) => /^layouts\/.+\.svg$/i.test(path) && !/\.still\.svg$/i.test(path);
const stillOf = (svg: string) => svg
  .replace(/<(animate|animateTransform|animateMotion|set)\b[^>]*\/>/g, '')
  .replace(/<(animate|animateTransform|animateMotion|set)\b[^>]*>[\s\S]*?<\/\1>/g, '');

export async function getStaticPaths() {
  const found = (await files(images).catch(() => [])).filter((path) => extname(path).toLowerCase() in imageTypes);
  return found.flatMap((path) => [
    { params: { asset: path }, props: { file: join(images, path), still: false } },
    ...(isAnimatedSvg(path)
      ? [{ params: { asset: path.replace(/\.svg$/i, '.still.svg') }, props: { file: join(images, path), still: true } }]
      : []),
  ]);
}

export const GET: APIRoute = async ({ props }) => {
  const file = props.file as string;
  const data = props.still ? Buffer.from(stillOf(await readFile(file, 'utf8'))) : await readFile(file);
  const contentType = imageTypes[extname(file).toLowerCase()] ?? 'application/octet-stream';
  return new Response(Uint8Array.from(data).buffer, { headers: { 'Content-Type': contentType } });
};
