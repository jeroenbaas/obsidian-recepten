// Render-smoke-test: de nieuwe componenten door react-dom/server jagen met
// een geëxporteerde index-e entry, zonder browser.
import { createServer } from 'vite';
import idx from '../public/recipes_index.json' with { type: 'json' };

const React = (await import('react')).default;
const { renderToString } = await import('react-dom/server');
// zelfde instanties als vite's SSR later externaliseert:
const { MemoryRouter, Routes, Route } = await import('react-router-dom');

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
try {
  const RecipePage = (await vite.ssrLoadModule('/src/pages/RecipePage.jsx')).default;

  const withTable = idx.filter((r) => r.table);
  const targets = [withTable[0], withTable[withTable.length - 1], idx.find((r) => !r.table) || withTable[1]];
  for (const r of targets) {
    const el = React.createElement(
      MemoryRouter,
      { initialEntries: [`/recipe/${encodeURIComponent(r.id)}`] },
      React.createElement(
        Routes,
        null,
        React.createElement(Route, {
          path: '/recipe/*',
          element: React.createElement(RecipePage, { recipes: [r], buildTime: '2026-12-14T00:00:00Z' }),
        })
      )
    );
    // Render beide views door het localStorage-voorteken te forceren.
    for (const v of ['table', 'steps']) {
      global.localStorage = { getItem: () => v, setItem: () => {}, removeItem: () => {} };
      const html = renderToString(el);
      const marker = v === 'table' ? 'recipe-table' : 'cook-body';
      if (!html.includes(marker)) throw new Error(`${r.title}: ${v}-view mist ${marker}`);
      if (v === 'table' && !html.includes('cell--ingredient')) throw new Error(`${r.title}: geen ingrediëntcellen`);
    }
    console.log('OK', r.title, `(${r.table ? r.table.mode : 'geen tabel'})`);
  }
  console.log('SMOKE OK');
} finally {
  await vite.close();
}
