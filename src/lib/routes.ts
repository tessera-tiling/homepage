import type { Locale } from '../i18n';

export const landing = (locale: Locale) => `/${locale}/`;
export const doc = (locale: Locale, page: string) => `/${locale}/docs/${encodeURIComponent(page)}/`;
export const pro = (locale: Locale) => `/${locale}/pro/`;
export const LICENSE_PATH = '/license/';

export interface NavLink { href: string; label: string; external?: boolean; current?: boolean }
