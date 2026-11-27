import { existsSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';

export const locales = /** @type {const} */ (['en', 'pt-BR', 'es', 'fr', 'de', 'it', 'ru', 'zh-CN', 'ja', 'ko']);
const languages = new Set(locales);

// Wiki files are in the wiki submodule at the repo root. Only known pages become site routes.
export function wikiLinks() {
  // GFM splits table cells on every `|`, so `[[label|page]]` in a cell loses its target. Escape the pipe before parsing.
  const parse = this.parser;
  this.parser = (doc, file) => parse(String(doc).replace(/^[ \t]*\|.*$/gm,
    (row) => row.replace(/\[\[[^\]\n]*\]\]/g, (link) => link.replace(/(?<!\\)\|/g, '\\|'))), file);

  const names = new Set(readdirSync(new URL('../../wiki/', import.meta.url))
    .filter((name) => name.endsWith('.md') && !name.startsWith('_'))
    .map((name) => name.slice(0, -3)));

  // `from` is the locale of the file holding the link; a page it did not translate is served by the English site.
  function rewrite(url, from = 'en') {
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(url)) return url;
    const match = /^(?:\.\/)?([^/?#]+?)(?:\.md)?([?#].*)?$/i.exec(url);
    if (!match) return url;
    let name;
    try { name = decodeURIComponent(match[1]); } catch { return url; }
    const separator = name.indexOf('--');
    const locale = separator > 0 ? name.slice(0, separator) : '';
    const page = languages.has(locale) ? name.slice(separator + 2) : name;
    if (!names.has(name) && !names.has(page)) return url;
    const prefix = languages.has(locale) ? `/${locale}/docs/`
      : from !== 'en' && !names.has(`${from}--${page}`) ? '/en/docs/' : '../';
    return `${prefix}${encodeURIComponent(page)}/${match[2] || ''}`;
  }

  // Documentation images live in wiki/images and are published once at /docs-assets/<path below images/>, shared by every locale.
  function rewriteImage(url, locale, node) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(url)) return url;
    const match = /^([^?#]*)([?#].*)?$/.exec(url);
    if (!match) return url;
    let path;
    try { path = posix.normalize(decodeURIComponent(match[1])); } catch { return url; }
    if (!path.startsWith('images/')) {
      throw new Error(`Documentation image "${url}" must live under wiki/images/ and be referenced as images/<path>.`);
    }
    const relative = path.slice('images/'.length);
    if (!existsSync(new URL(`../../wiki/images/${relative}`, import.meta.url))) {
      throw new Error(`Documentation image "${url}" does not exist in wiki/images/.`);
    }
    const publish = (name) => `/docs-assets/${name.split('/').map(encodeURIComponent).join('/')}${match[2] || ''}`;
    if (node && /^layouts\/.+\.svg$/i.test(relative)) {
      // Animated SVGs render as the still variant; the docs script swaps in the animation on request.
      node.data = { ...node.data, hProperties: { ...node.data?.hProperties, 'data-animated': publish(relative), className: ['anim-svg'] } };
      return publish(relative.replace(/\.svg$/i, '.still.svg'));
    }
    return publish(relative);
  }

  const calloutKinds = new Set(['note', 'tip', 'important', 'warning', 'caution']);
  function callout(node) {
    const paragraph = node.children?.[0];
    const text = paragraph?.type === 'paragraph' ? paragraph.children?.[0] : undefined;
    const match = text?.type === 'text' && /^\[!(\w+)\][ \t]*\r?\n?/.exec(text.value);
    if (!match || !calloutKinds.has(match[1].toLowerCase())) return;
    const kind = match[1].toLowerCase();
    text.value = text.value.slice(match[0].length);
    if (!text.value) paragraph.children.shift();
    if (paragraph.children.length === 0) node.children.shift();
    node.data = { ...node.data, hName: 'div', hProperties: { className: ['callout', `callout-${kind}`], role: 'note' } };
    node.children.unshift({ type: 'paragraph', data: { hProperties: { className: ['callout-title'] } }, children: [] });
  }

  // A table whose last column holds images/layouts/*.svg becomes a grid of cards.
  const layoutImage = /(?:^|\/)images\/layouts\/[^/]+\.svg$/i;
  const spectrum = ['tile-1', 'tile-2', 'tile-3', 'tile-4'];
  function findImage(node) {
    if (node.type === 'image') return node;
    for (const child of node.children ?? []) { const found = findImage(child); if (found) return found; }
  }
  function layoutGrid(table) {
    const rows = table.children.slice(1);
    const part = (className, children) => ({ type: 'layoutPart', data: { hName: 'div', hProperties: { className: [className] } }, children });
    const ok = rows.length > 0 && rows.every((row) => row.children.length >= 3 && layoutImage.test(findImage(row.children.at(-1))?.url ?? ''));
    if (!ok) {
      // Wide tables scroll inside their own block; tabindex lets keyboard users scroll it.
      table.data = { ...table.data, hProperties: { tabindex: 0 } };
      return table;
    }
    return {
      type: 'layoutGrid',
      data: { hName: 'div', hProperties: { className: ['layout-grid'] } },
      children: rows.map((row, index) => ({
        type: 'layoutCard',
        data: { hName: 'article', hProperties: { className: ['layout-card'], style: `--accent: var(--color-${spectrum[index % spectrum.length]})` } },
        children: [
          part('layout-card-figure', row.children.at(-1).children),
          part('layout-card-name', row.children[0].children),
          part('layout-card-desc', row.children.slice(1, -1).flatMap((cell) => cell.children)),
          // The four-piece mark: one tile per spectrum colour, whatever the card's own accent.
          part('layout-card-pieces', spectrum.map((tile) => ({ type: 'layoutPiece', data: { hName: 'span', hProperties: { className: ['layout-piece', tile], ariaHidden: 'true' } }, children: [] }))),
        ],
      })),
    };
  }

  function walk(node, imageDefinitions, locale) {
    if (node.type === 'blockquote') callout(node);
    if (node.type === 'image' && typeof node.url === 'string') node.url = rewriteImage(node.url, locale, node);
    if (node.type === 'definition' && typeof node.url === 'string') {
      node.url = imageDefinitions.has(node.identifier.toLowerCase()) ? rewriteImage(node.url, locale) : rewrite(node.url, locale);
    }
    if (node.type === 'link' && typeof node.url === 'string') node.url = rewrite(node.url, locale);
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      if (child.type === 'table') child = layoutGrid(child);
      if (child.type !== 'text' || !child.value.includes('[[')) { walk(child, imageDefinitions, locale); return [child]; }
      const parts = [];
      let last = 0;
      for (const match of child.value.matchAll(/\[\[([^\]]+)\]\]/g)) {
        if (match.index > last) parts.push({ type: 'text', value: child.value.slice(last, match.index) });
        const [label, target = label] = match[1].split('|');
        parts.push({ type: 'link', url: rewrite(target.trim(), locale), children: [{ type: 'text', value: label.trim() }] });
        last = match.index + match[0].length;
      }
      if (last < child.value.length) parts.push({ type: 'text', value: child.value.slice(last) });
      return parts;
    });
  }
  return (tree, file) => {
    const base = posix.basename(String(file?.path ?? '').replaceAll('\\', '/'));
    const prefix = base.indexOf('--');
    const locale = prefix > 0 && languages.has(base.slice(0, prefix)) ? base.slice(0, prefix) : 'en';
    const imageDefinitions = new Set();
    function collect(node) {
      if (node.type === 'imageReference') imageDefinitions.add(node.identifier.toLowerCase());
      if (node.children) node.children.forEach(collect);
    }
    collect(tree);
    walk(tree, imageDefinitions, locale);
  };
}
