import { render } from 'astro:content';
import type { APIRoute } from 'astro';
import type { SearchRow } from '../../../lib/docs-ui';
import { locales, type Locale } from '../../../i18n';
import { plainText, resolvePages } from '../../../lib/wiki-pages';

export function getStaticPaths() {
  return locales.map((locale) => ({ params: { locale } }));
}

// Untranslated pages contribute their English text (the row's last field is the language). Compact index for the client-side search: [pageId, pageTitle, heading, anchor, text] per section.
export const GET: APIRoute = async ({ params }) => {
  const rows: SearchRow[] = [];
  for (const { entry, info } of await resolvePages(params.locale as Locale)) {
    const { headings } = await render(entry);
    let fence = false;
    let next = 0;
    let section = { heading: info.title, anchor: '', lines: [] as string[] };
    const flush = () => {
      const text = plainText(section.lines.join('\n')).slice(0, 2500);
      if (text) rows.push([info.id, info.title, section.heading, section.anchor, text, info.lang]);
    };
    for (const line of (entry.body ?? '').split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (!fence && /^#{1,6}\s+\S/.test(line)) {
        flush();
        const heading = headings[next++];
        section = { heading: heading?.text ?? line.replace(/^#+\s+/, ''), anchor: heading && heading.depth > 1 ? heading.slug : '', lines: [] };
      } else {
        section.lines.push(line);
      }
    }
    flush();
  }
  return new Response(JSON.stringify(rows), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
