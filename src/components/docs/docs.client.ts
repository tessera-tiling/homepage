import type { SearchRow } from '../../lib/docs-ui';

// Progressive enhancement for the documentation pages. Everything here is optional:
// without JavaScript the sidebar stays inline, code is plain, animations stay still.
const body = document.body;
const data = body.dataset;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));

const nearestHeading = (el: Element) => {
  let heading = el.previousElementSibling;
  while (heading && !/^H[1-6]$/.test(heading.tagName)) heading = heading.previousElementSibling;
  return (heading ?? document.querySelector('.docs-article h1'))?.textContent?.replace(/#$/, '').trim();
};

const syncScrollableFocus = (el: HTMLElement) => {
  if (el.scrollWidth > el.clientWidth) el.tabIndex = 0;
  else el.removeAttribute('tabindex');
};
const scrollObserver = typeof ResizeObserver !== 'undefined'
  ? new ResizeObserver((entries) => {
    for (const entry of entries) syncScrollableFocus(entry.target as HTMLElement);
  })
  : undefined;

// --- Tables: scroll inside a focusable, named region instead of the page -------------------
for (const table of document.querySelectorAll<HTMLTableElement>('.docs-article table')) {
  const region = document.createElement('div');
  region.className = 'table-scroll';
  region.setAttribute('role', 'region');
  const label = nearestHeading(table);
  if (label) region.setAttribute('aria-label', label);
  table.replaceWith(region);
  region.append(table);
  syncScrollableFocus(region);
  scrollObserver?.observe(region);
}

// --- Code blocks: header with language and copy button -------------------------------------
for (const pre of document.querySelectorAll<HTMLPreElement>('.docs-article pre')) {
  if (pre.dataset.language === 'mermaid') continue;
  const wrapper = document.createElement('div');
  wrapper.className = 'code-block';
  const header = document.createElement('div');
  header.className = 'code-header';
  const language = document.createElement('span');
  language.className = 'code-lang';
  language.textContent = pre.dataset.language && pre.dataset.language !== 'plaintext' ? pre.dataset.language : 'text';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy-btn';
  button.textContent = data.copy ?? 'Copy';
  const status = document.createElement('span');
  status.className = 'sr-only';
  status.setAttribute('role', 'status');
  let timer: number | undefined;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText((pre.textContent ?? '').replace(/\n$/, ''));
    } catch {
      const range = document.createRange();
      range.selectNodeContents(pre);
      const selection = getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.execCommand('copy');
      selection?.removeAllRanges();
    }
    button.textContent = data.copied ?? 'Copied';
    button.classList.add('done');
    status.textContent = data.copied ?? 'Copied';
    clearTimeout(timer);
    timer = window.setTimeout(() => { button.textContent = data.copy ?? 'Copy'; button.classList.remove('done'); status.textContent = ''; }, 1800);
  });
  header.append(language, button, status);
  pre.replaceWith(wrapper);
  wrapper.append(header, pre);
  syncScrollableFocus(pre);
  scrollObserver?.observe(pre);
}

// --- Mermaid diagrams: lazy-loaded progressive enhancement ---------------------------------
const mermaidBlocks = [...document.querySelectorAll<HTMLPreElement>('.docs-article pre[data-language="mermaid"]')];
if (mermaidBlocks.length > 0) {
  const start = () => void (async () => {
    // Dynamic on purpose: static import would put the ~2 MB mermaid bundle on
    // the first-paint path; the deferred start() keeps it off it.
    const { default: mermaid } = await import('mermaid');
    const darkQuery = matchMedia('(prefers-color-scheme: dark)');
    const diagrams: { figure: HTMLElement; source: string; id: string }[] = [];

    mermaidBlocks.forEach((pre, index) => {
      const source = (pre.textContent ?? '').trim();
      const figure = document.createElement('figure');
      figure.className = 'mermaid-diagram';
      figure.setAttribute('role', 'region');
      figure.setAttribute('aria-label', nearestHeading(pre) || 'Diagram');
      figure.append(pre.cloneNode(true));
      pre.replaceWith(figure);
      syncScrollableFocus(figure);
      scrollObserver?.observe(figure);
      diagrams.push({ figure, source, id: `tessera-mermaid-${index}` });
    });

    let renderCycle = 0;
    let renderQueue: Promise<void> = Promise.resolve();

    const renderAll = () => {
      renderQueue = renderQueue.then(async () => {
        const cycle = ++renderCycle;
        // Colour tokens are light-dark() pairs: a probe resolves them to the colour in use.
        const probe = document.body.appendChild(document.createElement('i'));
        const token = (name: string) => {
          probe.style.color = `var(${name})`;
          return getComputedStyle(probe).color;
        };
        const isDark = (document.documentElement.dataset.theme ?? (darkQuery.matches ? 'dark' : 'light')) === 'dark';
        const surface = token('--color-surface');
        const surface2 = token('--color-surface-2');
        const text = token('--color-text');
        const textMuted = token('--color-text-muted');
        const border = token('--color-border');
        const brand = token('--color-brand');
        const fontSans = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim();
        probe.remove();

        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          suppressErrorRendering: true,
          theme: 'base',
          darkMode: isDark,
          themeVariables: {
            darkMode: isDark,
            background: surface,
            primaryColor: surface,
            primaryTextColor: text,
            primaryBorderColor: border,
            secondaryColor: surface2,
            secondaryTextColor: text,
            secondaryBorderColor: border,
            tertiaryColor: surface2,
            tertiaryTextColor: textMuted,
            tertiaryBorderColor: border,
            lineColor: textMuted,
            textColor: text,
            mainBkg: surface,
            nodeBorder: border,
            clusterBkg: surface2,
            clusterBorder: border,
            titleColor: text,
            edgeLabelBackground: surface,
            actorBkg: surface,
            actorBorder: border,
            actorTextColor: text,
            actorLineColor: textMuted,
            signalColor: text,
            signalTextColor: text,
            noteBkgColor: surface2,
            noteBorderColor: brand,
            noteTextColor: text,
            fontFamily: fontSans,
          },
        });
        for (const item of diagrams) {
          try {
            const { svg } = await mermaid.render(`${item.id}-${cycle}`, item.source);
            item.figure.innerHTML = svg;
          } catch {
            // Keep the original <pre> fallback visible if rendering fails.
          }
          syncScrollableFocus(item.figure);
        }
      });
      return renderQueue;
    };

    await renderAll();
    darkQuery.addEventListener('change', () => { void renderAll(); });
    document.addEventListener('tessera:theme', () => { void renderAll(); });
  })();
  // The mermaid bundle (with its layout engine) is ~2 MB: pull it only when a
  // diagram nears the viewport so it never competes with first paint. The <pre>
  // source stays visible as the fallback until the diagrams render.
  if (typeof IntersectionObserver === 'undefined') start();
  else {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        io.disconnect();
        start();
      }
    });
    mermaidBlocks.forEach((pre) => io.observe(pre));
  }
}

// --- Table of contents: highlight the visible section --------------------------------------
const tocLinks = new Map<string, HTMLAnchorElement>();
for (const link of document.querySelectorAll<HTMLAnchorElement>('.docs-toc a[href^="#"]')) {
  tocLinks.set(decodeURIComponent(link.hash.slice(1)), link);
}
if (tocLinks.size > 0) {
  const headings = [...tocLinks.keys()].map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
  const visible = new Set<string>();
  const mark = () => {
    const current = headings.find((h) => visible.has(h.id))
      ?? [...headings].reverse().find((h) => h.getBoundingClientRect().top < 120);
    for (const [id, link] of tocLinks) {
      if (id === current?.id) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current');
    }
  };
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target.id); else visible.delete(entry.target.id);
    }
    mark();
  }, { rootMargin: '-72px 0px -70% 0px' });
  headings.forEach((h) => observer.observe(h));
  mark();
}

// --- Sidebar drawer on narrow screens ------------------------------------------------------
const menuButton = document.querySelector<HTMLButtonElement>('[data-menu-button]');
const sidebar = document.querySelector<HTMLElement>('[data-sidebar]');
const main = document.querySelector<HTMLElement>('[data-main]');
const narrow = matchMedia('(max-width: 640px)');
function syncSidebarVisibility() {
  if (!sidebar) return;
  const hidden = narrow.matches && !body.classList.contains('menu-open');
  sidebar.toggleAttribute('inert', hidden);
}
function setMenu(open: boolean, restoreFocus = false) {
  if (!menuButton || !sidebar) return;
  menuButton.setAttribute('aria-expanded', String(open));
  body.classList.toggle('menu-open', open);
  syncSidebarVisibility();
  if (main) main.inert = open && narrow.matches;
  for (const outside of document.querySelectorAll<HTMLElement>('.site-header, .site-footer, .skip-link')) {
    outside.inert = open && narrow.matches;
  }
  if (open) {
    document.dispatchEvent(new CustomEvent('tessera:menu-open', { detail: { source: 'sidebar' } }));
    sidebar.querySelector<HTMLElement>('a[aria-current], a')?.focus();
  } else if (restoreFocus) {
    menuButton.focus();
  }
}
menuButton?.addEventListener('click', () => setMenu(menuButton.getAttribute('aria-expanded') !== 'true'));
document.querySelector('[data-backdrop]')?.addEventListener('click', () => setMenu(false, true));
document.querySelector('[data-sidebar-close]')?.addEventListener('click', () => setMenu(false, true));
sidebar?.addEventListener('click', (event) => { if ((event.target as HTMLElement).closest('a')) setMenu(false); });
narrow.addEventListener('change', () => setMenu(false));
document.addEventListener('tessera:menu-open', (event) => {
  const source = (event as CustomEvent<{ source: string }>).detail?.source;
  if (source !== 'sidebar' && body.classList.contains('menu-open')) setMenu(false);
});
document.addEventListener('keydown', (event) => {
  if (!sidebar || !body.classList.contains('menu-open')) return;
  if (event.key === 'Escape') setMenu(false, true);
  if (event.key !== 'Tab') return;
  const controls = [...sidebar.querySelectorAll<HTMLElement>('button, a[href]')].filter(el => el.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
});
// Keep the drawer reachable by keyboard only while it is open on narrow screens.
new MutationObserver(syncSidebarVisibility).observe(body, { attributes: true, attributeFilter: ['class'] });
narrow.addEventListener('change', syncSidebarVisibility);
syncSidebarVisibility();

// --- Pause / play for animated SVG images (images/layouts/*.svg) ---------------------------
const animated = [...document.querySelectorAll<HTMLImageElement>('img.anim-svg[data-animated]')];
if (animated.length > 0) {
  for (const img of animated) img.dataset.still = img.getAttribute('src') ?? '';
  let playing = !reducedMotion.matches;
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'anim-toggle';
  const apply = () => {
    for (const img of animated) img.src = (playing ? img.dataset.animated : img.dataset.still) ?? img.src;
    toggle.textContent = playing ? data.pause ?? 'Pause animations' : data.play ?? 'Play animations';
  };
  toggle.addEventListener('click', () => { playing = !playing; apply(); });
  reducedMotion.addEventListener('change', () => { playing = !reducedMotion.matches; apply(); });
  const anchor = animated[0].closest('.layout-grid') ?? animated[0];
  anchor.before(toggle);
  apply();
}

// --- Search palette ------------------------------------------------------------------------
const dialog = document.querySelector<HTMLDialogElement>('[data-search-dialog]');
const input = document.querySelector<HTMLInputElement>('[data-search-input]');
const list = document.querySelector<HTMLUListElement>('[data-search-results]');
const status = document.querySelector<HTMLElement>('[data-search-status]');
if (dialog && input && list && status) {
  const locale = data.locale ?? 'en';
  const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let rows: { row: SearchRow; haystack: string; title: string; heading: string }[] | undefined;
  let loading: Promise<void> | undefined;
  let active = -1;

  const load = () => loading ??= fetch(data.searchUrl ?? '')
    .then((response) => {
      if (!response.ok) throw new Error(String(response.status));
      return response.json() as Promise<SearchRow[]>;
    })
    .then((json) => { rows = json.map((row) => ({ row, title: fold(row[1]), heading: fold(row[2]), haystack: fold(`${row[1]} ${row[2]} ${row[4]}`) })); })
    .catch(() => {
      loading = undefined;
      status.textContent = data.searchError ?? 'Could not load search index.';
    });

  const setActive = (index: number) => {
    const items = [...list.children] as HTMLElement[];
    active = items.length === 0 ? -1 : (index + items.length) % items.length;
    items.forEach((item, i) => item.setAttribute('aria-selected', String(i === active)));
    const current = items[active];
    if (current) { input.setAttribute('aria-activedescendant', current.id); current.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  };

  const snippet = (text: string, terms: string[]) => {
    const folded = fold(text);
    const at = terms.map((term) => folded.indexOf(term)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
    const start = Math.max(0, at - 40);
    return (start > 0 ? '…' : '') + text.slice(start, start + 140) + (start + 140 < text.length ? '…' : '');
  };

  const highlight = (target: HTMLElement, text: string, terms: string[]) => {
    const folded = fold(text);
    const marks: [number, number][] = [];
    for (const term of terms) {
      let from = 0;
      for (let at = folded.indexOf(term, from); at >= 0 && term; at = folded.indexOf(term, from)) { marks.push([at, at + term.length]); from = at + term.length; }
    }
    marks.sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    for (const [from, to] of marks) {
      if (from < cursor) continue;
      target.append(text.slice(cursor, from));
      const mark = document.createElement('mark');
      mark.textContent = text.slice(from, to);
      target.append(mark);
      cursor = to;
    }
    target.append(text.slice(cursor));
  };

  const render = () => {
    list.replaceChildren();
    const terms = fold(input.value).split(/\s+/).filter(Boolean);
    if (!rows || terms.length === 0) { status.textContent = ''; input.setAttribute('aria-expanded', 'false'); setActive(-1); return; }
    const hits = rows.flatMap((item) => {
      if (!terms.every((term) => item.haystack.includes(term))) return [];
      const score = terms.reduce((sum, term) => sum + (item.heading.includes(term) ? 6 : 0) + (item.title.includes(term) ? 3 : 0) + 1, 0);
      return [{ item, score }];
    }).sort((a, b) => b.score - a.score).slice(0, 12);
    hits.forEach(({ item }, i) => {
      const [id, title, heading, anchor, text, lang] = item.row;
      const li = document.createElement('li');
      li.id = `search-option-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      const link = document.createElement('a');
      link.href = `/${lang}/docs/${encodeURIComponent(id)}/${anchor ? `#${anchor}` : ''}`;
      link.tabIndex = -1;
      const top = document.createElement('span');
      top.className = 'hit-title';
      highlight(top, heading === title ? title : `${title} › ${heading}`, terms);
      const detail = document.createElement('span');
      detail.className = 'hit-text';
      highlight(detail, snippet(text, terms), terms);
      link.append(top, detail);
      li.append(link);
      li.addEventListener('pointermove', () => { if (active !== i) setActive(i); });
      list.append(li);
    });
    const countTemplate = data.resultsCount ?? '{n} results';
    status.textContent = hits.length === 0
      ? data.noResults ?? 'No results'
      : countTemplate.replace(/\{n\}/g, String(hits.length));
    input.setAttribute('aria-expanded', String(hits.length > 0));
    setActive(hits.length > 0 ? 0 : -1);
  };

  const open = () => {
    if (!dialog.open) dialog.showModal();
    input.select();
    if (!rows && !loading) status.textContent = data.loading ?? 'Loading…';
    void load()?.then(() => { if (rows) render(); });
  };
  document.querySelectorAll('[data-search-open]').forEach((button) => button.addEventListener('click', open));
  document.addEventListener('keydown', (event) => {
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (shortcut || (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target))) {
      event.preventDefault();
      open();
    }
  });
  input.addEventListener('input', render);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive(active + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive(active - 1); }
    else if (event.key === 'Enter') {
      event.preventDefault();
      list.children[active]?.querySelector('a')?.click();
    }
  });
  list.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => { input.value = ''; render(); status.textContent = ''; });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) {
    document.querySelectorAll('.search-btn kbd').forEach((kbd) => { kbd.textContent = '⌘ K'; });
  }
}
