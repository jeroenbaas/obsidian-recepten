// scripts/render-one.mjs — ASCII-voorbeeld van de tabel van één recept.
// Gebruik: node scripts/render-one.mjs Taarten/Rabarbertaart
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import matter from 'gray-matter';
import { parseCook } from '../cook-parser.js';
import { buildTable } from '../cook-table.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const arg = process.argv[2] || '';
const ROOT = path.resolve(__dirname, '../../Recepten');
let file = null;
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.cook') && path.basename(p, '.cook').includes(arg)) file ??= p;
  }
})(ROOT);
if (!file) {
  console.error('geen recept gevonden voor', arg);
  process.exit(1);
}
const raw = fs.readFileSync(file, 'utf-8').replace(/tags:\s*\[(.*?)\]/g, (m, inner) => {
  const quoted = inner
    .split(',')
    .map((t) => t.trim())
    .map((t) => (t.startsWith('"') || t.startsWith("'") ? t : `"${t}"`))
    .join(', ');
  return `tags: [${quoted}]`;
});
const cook = parseCook(matter(raw).content);
const res = buildTable(cook);
console.log(file.replace(ROOT + '/', ''), '— ok:', res.ok, res.grid ? `${res.grid.rowCount}×${res.grid.colCount} ${res.grid.mode}` : res.error);
if (!res.ok) process.exit(1);
for (const n of res.notes) console.log('  note:', n);
let r = -1;
for (const row of res.grid.rows) {
  if (row.type === 'prep') {
    console.log(` [rij] ${row.prep.text}`);
    continue;
  }
  r++;
  const parts = row.cells.map((c) =>
    c.kind === 'ingredient'
      ? `[${c.parts.quantity} ${c.parts.name}]`.padEnd(20)
      : c.kind === 'op'
        ? ` ${c.text || '·'} ${`(${c.rowSpan}r)`}`.padEnd(24)
        : ' '.repeat(20)
  );
  console.log(`rij ${String(r).padStart(2)} ${parts.join('|')}`);
}
