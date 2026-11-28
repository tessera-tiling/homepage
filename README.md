# Tessera website

The Astro site builds its documentation from the Markdown pages in `wiki/`.
`wiki/` is a git submodule of the Tessera wiki repository
(`git@github.com:tessera-tiling/tessera-tilling.wiki.git`, branch `launch`).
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
To move the wiki to its latest `launch`: `git submodule update --remote wiki`.

## Publish

The Pages workflow checks out the submodule and moves it to the latest wiki
`launch` before it builds, so a wiki change is published by the next run.

Publishing is locked. A push to `main` or a pull request only runs `build`.
To publish, the owner must set the repository variable
`SITE_PUBLISH_AUTHORIZED=true` and then run the workflow manually
(`workflow_dispatch`) with the `publish` input checked. Both are required;
otherwise `Configure Pages`, `Upload site` and `deploy` are skipped.

The `CNAME` file prepares `tesseratilling.app`; a working deployment also
requires a configured GitHub Pages site, domain verification and DNS. The file
itself does not change external settings or prove publication.

## Sync releases

`.github/workflows/sync-release.yml` keeps `src/data/release.json` and `src/data/channels.json` aligned with the latest published GitHub release of `tessera-tiling/tessera-tilling`:

- `src/data/release.json` stores `{ version, date, url, notes_url }`, where `url` is the GitHub release asset download base and `notes_url` is the release notes page.
- `src/data/channels.json` lists download and installation channels (`artifact`, `thirdparty`, `source`) rendered on `/<locale>/download`.
- Triggered by `tessera-tiling/tessera-tilling` via `repository_dispatch` (`tessera-release`) or manually via `workflow_dispatch`.
- Executes `node scripts/sync-release.mjs`, runs `npm run check`, and opens or updates a PR (`release/sync-v<version>`) when a new release or asset changes.
- Verify the sync logic locally with `npm run test:sync`.

## Assets copied from the app repo

These files come from the Tessera app repo (`tessera`). The site does not need
that repo; to refresh them, copy the files again.

| Source in the app repo | Destination here |
| --- | --- |
| `crates/tessera-ui/assets/icons/app.tesseratilling.Tessera.svg`, `tessera-window.svg`, `tessera-tray.svg`, `tessera-tray-24.svg`, `tessera.ico` | `src/assets/app/icons/` |
| `crates/tessera-ui/assets/icons/app.tesseratilling.Tessera-{about,agents,application,areas,layouts,mouse,rules,shortcuts,spacing}-symbolic.svg` | `src/assets/app/icons/` |
| `crates/tessera-ui/assets/layouts/*.svg` | `src/assets/app/layouts/` |
| `docs/compatibility/support-manifest.yaml` | `src/data/support-manifest.yaml` |
| `LICENSE` | `LICENSE` |
