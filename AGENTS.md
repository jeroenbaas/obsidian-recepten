# AGENTS.md

Recipe vault (`Recepten/`, Cooklang `.cook` files) plus a React + Vite PWA (`pwa/`) that publishes them to GitHub Pages. Obsidian is a legacy label — the vault is not actively used as one; `.cook` is the canonical recipe format since the 2026-12 migration.

## Layout

- `Recepten/` — single source of truth. Recipes are `.cook` files (Cooklang: `@ingredient{amount%unit -- note}`, `#cookware`, `~{timer}`, `= Section =`, `> note`) with YAML frontmatter for `title/category/cuisine/difficulty/time/portions/source/author/dietary/tags/rating/last_made`. Subfolders are categories: `Bakken`, `Bijgerechten`, `Desserts`, `Hoofdgerechten`, `Overig`, `Soepen`, `Taarten`. New recipes follow `Recepten/Template.cook`.
- `pwa/cook-parser.js` — minimal Cooklang parser (deliberately simple; runs at build time in Node, no dependencies). It is the single parse implementation — reuse it, don't add a second one. Supports `@&(N)`/`@&(~N)` step references and `>> step:` label overrides for the tabular view.
- `pwa/cook-table.js` — turns parsed cook into a tabular grid (ingredients down the left, operations as rowspan cells), ported/adapted from github.com/johnhkchen/tabular-recipes (`tree.ts`, `layout.ts`, `label.ts`, `step-refs.ts`). `tree` mode uses written `@&()` references as merge edges; `chain` mode (default for our reference-less recipes) places each ingredient on its first mention (by `@`-token or by Dutch name/stem matching in prose) and auto-detects parallel pans: a step owning exactly one ingredient that is mentioned again later becomes a branch joining at that re-mention. Deliberate limitation: multi-ingredient sub-pots (a sauce blended separately) cannot be told apart from the main pot by text alone — but a single written `@&(N)` reference at the return step is honored even in chain mode as the author's declaration of that branch. Runs at build time; output shape `{mode, colCount, rowCount, rows, attribution}` is stored per recipe as `entry.table` in `recipes_index.json`. Tests: `node --test pwa/cook-table.test.js`.
- `Maaltijdlog/` — one `.md` file per day, `YYYY-MM-DD.md`, logging meals cooked (wiki-links like `[[Receptnaam]]`).
- `pwa/scripts/audit-tables.mjs` — per-recipe table sanity audit ("los" = ingredient not found in any step; "volgorde" = declaration order vs first-use order; "zijpan" = named section made in one step and returned by name later — suggest the `@&(N)` reference to make it a branch; skip when it is a second method or a false match). `--fix` reorders declaration blocks in the `.cook` sources to use-order. `pwa/scripts/render-one.mjs <naam>` renders one table as ASCII for a visual check.
- `_Instructies_Receptenbeheer.md` — workflow for adding recipes from a shared URL: check duplicates by title + source, categorize, tag (`#recept/...`, `#dieet/...`, `#keuken/...`), file into the right `Recepten/` subfolder, update Maaltijdlog if applicable.
- `pwa/public/recipes/`, `pwa/public/recipes_index.json`, `pwa/public/build_info.json` — **generated but committed** artifacts (fully regenerated each run; stale copies are cleaned). Never hand-edit; edit `Recepten/` and regenerate.

## Commands (run in `pwa/`)

- `npm run dev` / `npm run build` — auto-run `node generate-index.js` first (via `predev`/`prebuild`): parses every `.cook`, copies them to `public/recipes/`, and writes `recipes_index.json` with frontmatter fields + `cook` structure + plain-text `content` for fuse.js search.
- `npm run lint` — **oxlint**, not eslint. No test suite; render-smoke-test with `vite.ssrLoadModule` + `react-dom/server` if needed.
- `node migrate-to-cook.js [--dry-run|--file path|--keep-md]` — one-shot md→cook converter (kept for future legacy imports; prints review points for ambiguous ingredient lines).
- Deploy: commit + push the recipe change **including the regenerated `pwa/public/` artifacts**; GitHub Actions (`.github/workflows/deploy.yml`) builds `pwa/` on push to `main` → GitHub Pages.

## Quirks

- The PWA renders recipes **from the parsed `cook` structure** (`src/components/CookRenderer.jsx`), not from markdown — `recipes_index.json` must be regenerated for changes to appear. Recipe pages toggle between the tabular view (`src/components/RecipeTable.jsx`, fed by `entry.table`) and the classic step list; the choice persists in `localStorage` (`recepten:table-view`), and check-off marks per recipe in `recepten:table:<id>`. Recipes without a usable `entry.table` (legacy `.md`, or a build error) only get the step list. Advanced features (portions scaling, timers, shopping lists) are planned to build on that structure; keep the parser output shape stable or update the renderer together.
- `node scripts/smoke-table.mjs` — SSR render smoke-test of both views against the generated index (no test framework in this repo).
- The generator skips files named `template.*` or starting with `_`, and repairs Obsidian's unquoted `#tags` in inline YAML arrays.
- 3 legacy recipes (`Orzo Caprese`, `Pittige Viscurry met Koriander`, `Kokos Dal`) were converted from bullet-list markdown; some ingredient names embed prep notes ("gedroogde rode linzen, goed gespoeld") — candidates for manual cleanup.
- Served under base path `/obsidian-recepten/` with `HashRouter`; fetches must use `import.meta.env.BASE_URL`, not root-relative paths.
- `vite-plugin-pwa` precaches with `registerType: 'autoUpdate'` — stale content on phones is a cache issue, not a code bug; the in-app refresh button forces a service-worker update + reload.
- Language: recipe content, section headers, tags, and commit messages are in Dutch. Keep it that way.
- `.obsidian/workspace*.json` and plugin `data.json` are gitignored; don't commit them.
