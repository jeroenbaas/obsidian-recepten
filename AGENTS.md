# AGENTS.md

Obsidian vault of Dutch recipes (`Recepten/`) plus a React + Vite PWA (`pwa/`) that publishes them to GitHub Pages.

## Layout

- `Recepten/` — the single source of truth for recipes. Subfolders are categories: `Bakken`, `Bijgerechten`, `Desserts`, `Hoofdgerechten`, `Overig`, `Soepen`, `Taarten`. New recipes follow `Recepten/Template.md` (YAML frontmatter + Dutch headings).
- `Maaltijdlog/` — one file per day, `YYYY-MM-DD.md`, logging meals cooked (wiki-links like `[[Receptnaam]]`).
- `_Instructies_Receptenbeheer.md` — the workflow for adding recipes from a shared URL: check duplicates by title + source, categorize, tag (`#recept/...`, `#dieet/...`, `#keuken/...`), file into the right `Recepten/` subfolder, update Maaltijdlog if applicable. (Its folder list is outdated; `Bakken` and `Taarten` also exist.)
- `pwa/public/recipes/`, `pwa/public/recipes_index.json`, `pwa/public/build_info.json` — **generated but committed** artifacts. Never hand-edit these; edit `Recepten/` and regenerate.

## PWA commands (run in `pwa/`)

- `npm run dev` / `npm run build` — both auto-run `node generate-index.js` first (via `predev`/`prebuild`), which copies `Recepten/*.md` into `public/recipes/` and rebuilds `recipes_index.json`.
- `npm run lint` — uses **oxlint**, not eslint. There is no test suite.
- After recipe changes you want live: regenerate (`node generate-index.js`), commit the regenerated `pwa/public/` artifacts, and push — GitHub Actions (`.github/workflows/deploy.yml`) builds on push to `main` and deploys to GitHub Pages.

## Quirks

- `generate-index.js` skips files named `template.md` or starting with `_`, and repairs Obsidian's unquoted `#tags` in inline YAML arrays before parsing — so keep frontmatter compatible with `Recepten/Template.md` rather than hand-tuning the generator for one file.
- The PWA is served under base path `/obsidian-recepten/` and uses `HashRouter`; fetches must go through `import.meta.env.BASE_URL` (e.g. `recipes_index.json`), not root-relative paths.
- `vite-plugin-pwa` caches assets with `registerType: 'autoUpdate'` — stale content on phones is a caching issue, not a code bug; the app's refresh button forces a service-worker update + reload.
- Language: recipe content, folder names, tags, and commit messages are in Dutch. Keep it that way.
- `.obsidian/workspace*.json` and plugin `data.json` are gitignored; don't commit them.
