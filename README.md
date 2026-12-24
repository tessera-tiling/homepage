# Tessera website

The Astro site builds its documentation from the Markdown pages in `wiki/`.
`wiki/` is a git submodule of the Tessera wiki repository
(`https://github.com/tessera-tiling/tessera-tiling.wiki.git`, branch `master`).
English is the reference; translated wiki pages use `<locale>--<page>.md`.
Links to an untranslated page go to the English page.

## Develop

Tool versions are managed with [mise](https://mise.jdx.dev):

```sh
git clone --recurse-submodules <this repo>
cd homepage
mise install        # Node from mise.toml
mise run install    # npm ci
mise run dev        # astro dev
mise run build      # static site in dist/
mise run check      # build and every check script
```

Without a submodule checkout, run `git submodule update --init --recursive`.
To move the wiki to its latest `master`: `git submodule update --remote wiki`.

## Publish

The Pages workflow checks out the submodule and moves it to the latest wiki
`master` before it builds, so a wiki change is published by the next run.

Pushes to `main` and manual `workflow_dispatch` runs build and deploy to
GitHub Pages automatically. Pull requests only run `build`.

The `CNAME` file prepares `tesseratiling.app`; a working deployment also
requires a configured GitHub Pages site, domain verification and DNS. The file
itself does not change external settings or prove publication.

## Sync releases

`.github/workflows/sync-release.yml` keeps `src/data/release.json` and `src/data/channels.json` aligned with the latest published GitHub release of `tessera-tiling/tessera-tiling`:

- `src/data/release.json` stores `{ version, date, url, notes_url }`, where `url` is the GitHub release asset download base and `notes_url` is the release notes page.
- `src/data/channels.json` lists download and installation channels (`artifact`, `thirdparty`, `source`). Only the check and sync scripts read it: `/<locale>/download` redirects to `https://pkg.tesseratiling.app/`.
- Triggered by `tessera-tiling/tessera-tiling` via `repository_dispatch` (`tessera-release`) or manually via `workflow_dispatch`.
- Executes `node scripts/sync-release.mjs`, runs `npm run check`, and opens or updates a PR (`release/sync-v<version>`) when a new release or asset changes.
- Verify the sync logic locally with `npm run test:sync`.

## Assets copied from the app repo

These files come from the Tessera app repo (`tessera-tiling`). The site does not need
that repo; to refresh them, copy the files again.

| Source in the app repo | Destination here |
| --- | --- |
| `crates/tessera-ui/assets/icons/app.tesseratiling.Tessera.svg`, `tessera-window.svg`, `tessera-tray.svg`, `tessera-tray-24.svg`, `tessera.ico` | `src/assets/app/icons/` |
| `crates/tessera-ui/assets/icons/app.tesseratiling.Tessera-{about,application,areas,layouts,mouse,rules,shortcuts,spacing}-symbolic.svg` | `src/assets/app/icons/` |
| `crates/tessera-pro/features/assets/icons/app.tesseratiling.Tessera-agents-symbolic.svg` | `src/assets/app/icons/` |
| `crates/tessera-ui/assets/layouts/*.svg` | `src/assets/app/layouts/` |
| `crates/tessera-pro/EULA.txt` | `src/data/EULA.txt` (change the digest in `scripts/check-agreement.mjs` in the same commit) |

## Cards for shared links

`public/og/home-<language>.png` (light, for the site) and `docs-<language>.png` (dark, for the documentation) are drawn by
`scripts/og/render.mjs` and committed. The build does not draw them, because some languages use fonts of the computer that
drew them. After a change of the page title, run `npm run build`, then
`NOTO_SERIF_KR=<path of NotoSerifKR[wght].ttf> npm run render-og`, look at the pictures and commit them. The Korean font is
Noto Serif KR (SIL Open Font License 1.1); it is not part of this repository.

## License

`LICENSE` (MIT) covers only this website. It does not cover Tessera, whose
licenses are on `/license/`.
