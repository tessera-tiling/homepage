import { existsSync, readFileSync } from 'node:fs';
import { defineConfig, fontProviders } from 'astro/config';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import { locales, wikiLinks } from './src/lib/wiki-links.mjs';

// Code themes are built from src/styles/tokens.css so syntax colours are tokens, not a stock palette:
// the root block is light, the prefers-color-scheme: dark block overrides the semantic layer.
const css = readFileSync(new URL('./src/styles/tokens.css', import.meta.url), 'utf8');
const [lightCss, ...darkCss] = css.split('@media (prefers-color-scheme: dark)');
const declarations = (text) => Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
function tokenTheme(name, type, vars) {
  const resolve = (value) => {
    const ref = /^var\((--[\w-]+)\)$/.exec(value);
    return ref ? resolve(vars[ref[1]]) : value;
  };
  const c = (token) => resolve(vars[`--color-${token}`]);
  const scope = (scopes, foreground, fontStyle) => ({ scope: scopes, settings: { foreground, ...(fontStyle && { fontStyle }) } });
  return {
    name, type,
    colors: { 'editor.foreground': c('text'), 'editor.background': c('surface-2') },
    tokenColors: [
      scope(['comment', 'punctuation.definition.comment'], c('text-muted'), 'italic'),
      scope(['punctuation', 'meta.brace', 'keyword.operator'], c('text-muted')),
      scope(['keyword', 'storage', 'entity.name.tag', 'support.function.builtin'], c('brand')),
      scope(['string', 'markup.inserted'], c('state-ok')),
      scope(['constant', 'variable.other.constant', 'entity.name.function', 'support.type.property-name'], c('state-mid')),
      scope(['invalid', 'markup.deleted'], c('state-bad')),
    ],
  };
}
const lightVars = declarations(lightCss);
const darkVars = { ...lightVars, ...declarations(darkCss.join('')) };

export default defineConfig({
  site: 'https://tesseratiling.app',
  trailingSlash: 'always',
  // The editorial faces are downloaded at build time and served from this site (no third-party request at runtime).
  fonts: [
    { provider: fontProviders.google(), name: 'Bricolage Grotesque', cssVariable: '--face-sans', weights: ['200 800'], styles: ['normal'], subsets: ['latin'], fallbacks: ['sans-serif'] },
    { provider: fontProviders.google(), name: 'Instrument Serif', cssVariable: '--face-serif', weights: [400], styles: ['normal', 'italic'], subsets: ['latin'], fallbacks: ['serif'] },
    { provider: fontProviders.google(), name: 'IBM Plex Mono', cssVariable: '--face-mono', weights: [400], styles: ['normal'], subsets: ['latin'], fallbacks: ['monospace'] },
  ],
  // Downloads and every package channel live on one page, pkg.tesseratiling.app; the old per-locale page forwards there.
  // The bare docs folder has no page of its own; it forwards to the docs home so no listing or 404 shows there.
  redirects: Object.fromEntries(locales.flatMap((l) => [
    [`/${l}/download`, 'https://pkg.tesseratiling.app/'],
    [`/${l}/docs`, `/${l}/docs/Home/`],
  ])),
  integrations: [sitemap({
    i18n: { defaultLocale: 'en', locales: Object.fromEntries(locales.map((l) => [l, l])) },
    // The root only redirects to /en/ (its canonical); a doc page without a translation (wiki/<locale>--<page>.md) is a
    // fallback with the English page as canonical, so it stays out.
    filter: (page) => {
      const { pathname } = new URL(page);
      const doc = pathname.match(/^\/([^/]+)\/docs\/([^/]+)\/$/);
      return pathname !== '/' && !/^\/[^/]+\/download\/$/.test(pathname) && !(doc && doc[1] !== 'en' && !existsSync(new URL(`./wiki/${doc[1]}--${decodeURIComponent(doc[2])}.md`, import.meta.url)));
    },
  })],
  markdown: {
    processor: unified({ remarkPlugins: [wikiLinks] }),
    shikiConfig: {
      // Both themes are emitted as CSS variables; docs.css picks one with prefers-color-scheme.
      themes: { light: tokenTheme('tessera-light', 'light', lightVars), dark: tokenTheme('tessera-dark', 'dark', darkVars) },
      defaultColor: false,
      transformers: [{
        pre(node) { node.properties['data-language'] = this.options.lang; },
      }],
    },
  },
});
