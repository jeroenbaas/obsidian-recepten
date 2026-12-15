// scripts/audit-tables.mjs — controleer per .cook of de tabelfundering klopt.
//
//   node scripts/audit-tables.mjs            rapport (ingen wijzigingen)
//   node scripts/audit-tables.mjs --fix      zet ingrediëntdeclaraties in de
//                                            volgorde van eerste gebruik in de
//                                            bereiding (alleen binnen zuivere
//                                            declaratieblokken)
//
// Het rooster zelf hangt niet van de declaratievolgorde af (cook-table.js
// herkent de eerste noeming in de stappen), maar een lijst in gebruiksvolgorde
// leest beter én geeft de fallback-groepering de juiste onderlinge volgorde.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import matter from 'gray-matter';
import { parseCook } from '../cook-parser.js';
import { buildTable, resolveRef } from '../cook-table.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECEPTEN = path.resolve(__dirname, '../../Recepten');
const fix = process.argv.includes('--fix');

function quoteInlineTags(s) {
  return s.replace(/tags:\s*\[(.*?)\]/g, (m, inner) => {
    const q = inner.split(',').map((t) => (t.trim().startsWith('"') || t.trim().startsWith("'") ? t.trim() : `"${t.trim()}"`)).join(', ');
    return `tags: [${q}]`;
  });
}

const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.cook') && !f.toLowerCase().startsWith('template') && !f.startsWith('_')) files.push(p);
  }
})(RECEPTEN);

// Eerste gebruik per ingrediënt: attributie uit het rooster.
// Volgorde van het bestand: declaratievolgorde per sectie.
// Verschil = (gebruiksvolgorde binnen één sectieblok) != (declaratievolver).

let problems = 0;
for (const file of files) {
  const raw = fs.readFileSync(file, 'utf-8');
  const parsed = matter(quoteInlineTags(raw));
  const cook = parseCook(parsed.content);
  const res = buildTable(cook);
  const rel = path.relative(RECEPTEN, file);
  if (!res.ok) {
    console.log(`GEEN TABEL  ${rel}: ${res.error}`);
    problems++;
    continue;
  }
  const attrib = res.grid.attribution;
  const unmatched = res.notes.filter((n) => n.includes('niet genoemd'));
  if (unmatched.length) problems++;

  // Zijpan-detectie: een benoemde declaratiesectie die in één stap wordt
  // gemaakt en later met eigen naam terugkeert, is een pan die apart ging —
  // maar de builder raadt dat nooit uit kale tekst (meerdere ingredienten).
  // De audit wijst de schrijver op de ene verwijzing die het recht zet.
  const subpans = res.grid.mode === 'tree' ? [] : findSubpans(cook, attrib);
  if (subpans.length) problems++;

  // Inversie: ingrediënt A staat vóór B in dezelfde sectie, maar wordt later
  // gebruikt dan B (alleen tellen als beide een atributie hebben).
  const bySection = new Map();
  cook.ingredients.forEach((ing, i) => {
    if (attrib[i] === null || attrib[i] === undefined) return;
    const key = ing.section ?? '';
    if (!bySection.has(key)) bySection.set(key, []);
    bySection.get(key).push({ i, use: attrib[i], name: ing.name });
  });
  const inversions = [];
  bySection.forEach((list) => {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        if (list[a].use > list[b].use) inversions.push(`${list[a].name} (gebruik stap ${list[a].use + 1}) vóór ${list[b].name} (stap ${list[b].use + 1})`);
      }
    }
  });

  if (unmatched.length || inversions.length || subpans.length) {
    console.log(`\n${rel}`);
    for (const n of unmatched) console.log(`  los:  ${n}`);
    for (const v of inversions.slice(0, 6)) console.log(`  volgorde: ${v}`);
    if (inversions.length > 6) console.log(`  ... en ${inversions.length - 6} inversies meer`);
    for (const sp of subpans) console.log(`  zijpan: ${sp}`);
    if (fix && inversions.length) rewriteOrder(file, raw, cook, attrib);
  }
}

if (fix) console.log('\n(herordenen staat aan)');
console.log(`\n${files.length} bestanden, ${problems} met een punt.`);

// --- zijpan-detectie ---------------------------------------------------------

function findSubpans(cook, attrib) {
  const norm = (x) =>
    String(x || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const steps = [];
  const stepRefs = []; // per stap: de oplosbare verwijzing-doelen
  for (const s of cook.sections) {
    for (const st of s.steps || []) {
      const i = steps.length;
      steps.push(
        norm(
          st.tokens
            .map((t) => (t.type === 'text' ? t.value : t.type === 'ingredient' ? cook.ingredients[t.index]?.name : t.type === 'ref' ? t.name : ''))
            .join(' ')
        )
      );
      stepRefs.push(
        st.tokens.filter((t) => t.type === 'ref').map((t) => resolveRef(t.ref, i)).filter((x) => x !== null)
      );
    }
  }
  const out = [];
  for (const s of cook.sections) {
    if (!s.name || (s.steps || []).length) continue; // alleen zuivere declaratielijsten
    const memberIdx = cook.ingredients
      .map((ing, i) => [ing, i])
      .filter(([ing]) => ing.section === s.name)
      .map(([, i]) => i);
    if (memberIdx.length < 2) continue; // single-ingredient panden raden we zelf
    const homes = new Set(memberIdx.map((i) => attrib[i]).filter((x) => x !== null && x !== undefined));
    if (homes.size !== 1) continue; // verdeeld: de tabel volgt ze al apart
    const making = [...homes][0];
    const words = norm(s.name).split(' ').filter((w) => w.length >= 3);
    if (!words.length) continue;
    for (let r = making + 1; r < steps.length; r++) {
      if (!words.every((w) => steps[r].includes(w))) continue;
      if (stepRefs[r].includes(making)) break; // de schrijver heeft de tak al gezet
      const echteTussen = attrib.some((a) => a > making && a < r);
      if (echteTussen) {
        const refName = s.name.toLowerCase().replace(/[{}@#~]/g, '').trim();
        out.push(
          `sectie "${s.name}" wordt in stap ${making + 1} gemaakt en keert in stap ${r + 1} terug — ` +
            `zet op stap ${r + 1} de verwijzing \`@&(${making + 1})${refName}{}\` zodat de pan een eigen tak wordt`
        );
      }
      break;
    }
  }
  return out;
}

// --- herordenen --------------------------------------------------------------

function rewriteOrder(file, raw, cook, attrib) {
  // Alleen zuivere declaratieblokken aanraken: aaneengesloten regels die met
  // '@' beginnen (plus doorloop-regels zonder symbool), binnen de body na de
  // frontmatter. Alles erbuiten blijft byte-voor-byte gelijk.
  const fmEnd = raw.indexOf('---\n', 4);
  if (fmEnd < 0) return;
  const head = raw.slice(0, fmEnd + 4);
  const body = raw.slice(fmEnd + 4);
  const lines = body.split('\n');

  // Secties in documentvolgorde, met de declaratievolgorde per sectie.
  // Een declaratieregel is '@…' en hoort bij de sectie die erboven staat.
  let currentSection = null;
  // Ingredient-index per (sectie, regelstart) via de bronregel-selfie: we
  // mappen declaratieregel → ingrediënt op naam (de parser registreerde ze in
  // deze volgorde, en binnen een sectie komen de namen in lijstvolgorde voor).
  const declLines = []; // {start, end, section}
  const sectionNames = [];
  let block = null;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    const sec = t.match(/^=\s*(.+?)\s*=*\s*$/);
    if (sec) {
      if (block) {
        declLines.push(block);
        block = null;
      }
      sectionNames.push(sec[1].trim());
      currentSection = sec[1].trim();
      continue;
    }
    if (t.startsWith('@')) {
      if (!block || block.end !== i - 1 || block.section !== currentSection) {
        if (block) declLines.push(block);
        block = { start: i, end: i, section: currentSection };
      } else {
        block.end = i;
      }
    } else if (block && t && !t.startsWith('>') && !t.startsWith('=')) {
      block.end = i; // doorloopregel van de vorige declaratie
    } else if (block) {
      declLines.push(block);
      block = null;
    }
  }
  if (block) declLines.push(block);

  // Per aaneengesloten blok: sorteer de entries op (gebruikstap, huidige plek).
  // Ingrediënten vinden via sectie + naam van de '@naam' vooraan de regel.
  let changed = 0;
  for (const d of declLines) {
    const entries = [];
    let cur = null;
    for (let i = d.start; i <= d.end; i++) {
      if (lines[i].trim().startsWith('@')) {
        cur = { lines: [i] };
        entries.push(cur);
      } else if (cur) cur.lines.push(i);
    }
    if (entries.length < 2) continue;
    const keyed = entries.map((e, pos) => {
      const m = lines[e.lines[0]].trim().match(/^@([^{}]+)\{?/);
      const name = m ? m[1].trim().toLowerCase() : null;
      const ing = name ? cook.ingredients.find((x) => x.name.toLowerCase() === name && (x.section ?? '') === (d.section ?? '')) : null;
      const use = ing ? attrib[cook.ingredients.indexOf(ing)] : undefined;
      return { e, pos, use: use === undefined || use === null ? Infinity : use };
    });
    const sorted = keyed.slice().sort((a, b) => (a.use - b.use) || (a.pos - b.pos));
    if (sorted.every((s, i) => s === keyed[i])) continue;
    const blockLines = [];
    for (const s of sorted) for (const li of s.e.lines) blockLines.push(lines[li]);
    for (let i = 0; i < blockLines.length; i++) lines[d.start + i] = blockLines[i];
    changed++;
  }
  if (changed) {
    fs.writeFileSync(file, head + lines.join('\n'));
    console.log(`  → ${changed} declaratieblok(ken) herordend`);
  }
}
