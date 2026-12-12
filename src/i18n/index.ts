import { locales as listed } from '../lib/wiki-links.mjs';
import en from './en.json';

export type Locale = (typeof listed)[number];
export type MessageKey = keyof typeof en;

const catalogs = import.meta.glob<Record<MessageKey, string>>('./*.json', { eager: true, import: 'default' });

// Menu order comes from wiki-links.mjs; the files decide which languages exist.
const files = Object.keys(catalogs).map((path) => path.slice(2, -5));
if (files.length !== listed.length || !listed.every((locale) => files.includes(locale))) {
  throw new Error(`src/i18n catalogs (${files.sort().join(', ')}) differ from the locale list in wiki-links.mjs`);
}
export const locales = listed;

export const languageNames = Object.fromEntries(
  locales.map((locale) => [locale, catalogs[`./${locale}.json`]['meta.languageName']]),
) as Record<Locale, string>;

// `{name}` markers in a message are replaced by `vars.name`.
export function t(locale: Locale, key: MessageKey, vars: Record<string, string | number> = {}): string {
  return catalogs[`./${locale}.json`][key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name]));
}
