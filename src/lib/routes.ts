import { t, type Locale } from '../i18n';

export const landing = (locale: Locale) => `/${locale}/`;
export const doc = (locale: Locale, page: string) => `/${locale}/docs/${encodeURIComponent(page)}/`;
export const pro = (locale: Locale) => `/${locale}/pro/`;
export const LICENSE_PATH = '/license/';

export interface NavLink { href: string; label: string; external?: boolean; current?: boolean }

export function navigation(locale: Locale, home = false): NavLink[] {
  const base = home ? '' : landing(locale);
  return [
    { href: base + '#features', label: t(locale, 'nav.features') },
    { href: base + '#pro', label: t(locale, 'nav.editions') },
    { href: doc(locale, 'Home'), label: t(locale, 'nav.docs') },
    { href: base + '#help', label: t(locale, 'nav.help') },
  ];
}
