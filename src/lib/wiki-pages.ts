import { getCollection, type CollectionEntry } from 'astro:content';
import { locales, type Locale } from '../i18n';
import { sidebarGroups, type SidebarGroup } from './docs-ui';
import { doc } from './routes';

export interface PageInfo {
  id: string;
  title: string;
  /** Language of the content actually shown (en when the translation is missing). */
  lang: Locale;
  group: SidebarGroup;
  /** Name of the wiki page that holds the shown content (used for the GitHub edit link). */
  source: string;
}

export interface Resolved {
  entry: CollectionEntry<'wiki'>;
  info: PageInfo;
  fallback: boolean;
}

export async function loadWiki() {
  const entries = await getCollection('wiki');
  const canonical = entries.filter((entry) => !entry.id.includes('--'));
  if (canonical.some((entry) => entry.id === 'assets' || entry.id === 'search')) {
    throw new Error('The wiki page names "assets" and "search" are reserved for published wiki images and the search index.');
  }
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return { canonical, byId };
}

const orderOf = (id: string) => {
  for (const [g, group] of sidebarGroups.entries()) {
    const index = group.pages.indexOf(id);
    if (index >= 0) return g * 100 + index;
  }
  return 1 * 100 + 50; // unknown pages go to the end of Use
};
const groupOf = (id: string): SidebarGroup => sidebarGroups.find((group) => group.pages.includes(id))?.key ?? 'use';

/** Locales that publish `id` with real content: English has every page, others only what is translated. */
export async function localesOf(id: string): Promise<Locale[]> {
  const { byId } = await loadWiki();
  return locales.filter((locale) => locale === 'en' || byId.has(`${locale}--${id}`));
}

/** URL of a documentation page in `locale`: every locale has every page (English text, with a notice, when untranslated). */
export async function docPath(locale: Locale, id: string): Promise<string> {
  return doc(locale, id);
}

/** Pages of a locale in sidebar order, with the content to render for each. */
export async function resolvePages(locale: Locale): Promise<Resolved[]> {
  const { canonical, byId } = await loadWiki();
  return canonical.map((entry) => {
    const translation = locale === 'en' ? undefined : byId.get(`${locale}--${entry.id}`);
    const shown = translation ?? entry;
    const heading = shown.body?.match(/^#\s+(.+)$/m)?.[1];
    return {
      entry: shown,
      fallback: locale !== 'en' && !translation,
      info: {
        id: entry.id,
        title: heading?.trim() || entry.id.replace(/[-_]/g, ' '),
        lang: translation ? locale : 'en',
        group: groupOf(entry.id),
        source: translation ? `${locale}--${entry.id}` : entry.id,
      } satisfies PageInfo,
    };
  }).sort((a, b) => orderOf(a.info.id) - orderOf(b.info.id) || a.info.title.localeCompare(b.info.title, locale));
}

/** Strip Markdown to searchable plain text. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n/g, '\n').replace(/```/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|?[^\]]*\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*>\s*\[!\w+\]\s*$/gm, '')
    .replace(/^[\s>#*+-]+/gm, '')
    .replace(/[`*_|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Reading time in minutes (words for spaced scripts, characters for CJK). */
export function readingMinutes(markdown: string): number {
  const text = plainText(markdown);
  const cjk = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g) ?? []).length;
  const words = text.replace(/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220 + cjk / 450));
}
