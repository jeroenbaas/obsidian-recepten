// One-shot migration: Recepten/**/*.md -> Recepten/**/*.cook
//
// Usage (run from pwa/):
//   node migrate-to-cook.js --dry-run            # report only, no writes
//   node migrate-to-cook.js                      # convert, write .cook, delete .md
//   node migrate-to-cook.js --keep-md            # convert but keep originals
//   node migrate-to-cook.js --file path/to/x.md  # convert a single file
//
// Conversion rules (matches the current Template.md layout):
//   - YAML frontmatter is preserved verbatim.
//   - `## Ingrediënten` tables/bullets -> `@naam{aantal%eenheid -- opmerking}`
//     declarations; `### Groep` -> `= Groep =` sections.
//   - `## Bereiding` numbered/paragraph steps -> plain paragraphs (step numbers
//     are implicit in Cooklang), under `= Bereiding =`.
//   - Tips/Maaltijdlog/other sections -> `> notitie` lines in their own section.
//   - Markdown noise is stripped (`**bold**`, `[tekst](url)` -> `tekst (url)`).
// Ambiguous lines are collected per file and printed for manual review.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RECEPTEN_DIR = path.resolve(__dirname, '../Recepten');

const argv = process.argv.slice(2);
const DRY_RUN = argv.includes('--dry-run');
const KEEP_MD = argv.includes('--keep-md');
const ONLY_FILE = argv.includes('--file') ? argv[argv.indexOf('--file') + 1] : null;

const FRACTIONS = {
  '⅛': '0.125', '¼': '0.25', '⅓': '0.33', '½': '0.5',
  '⅔': '0.67', '¾': '0.75', '⅕': '0.2', '⅖': '0.4',
};

// Emoji (incl. variation selectors / ZWJ) found in template section headers.
// eslint-disable-next-line no-misleading-character-class -- we intentionally strip the code points individually
const EMOJI_RE = /[\u200d\uFE0F\u2600-\u27BF\u{1F000}-\u{1FAFF}]/gu;

function normalizeAmount(raw) {
  let s = String(raw || '').trim();
  // Mixed fraction directly after a digit ("1½" -> "1.5"), then standalone ones.
  s = s.replace(/(\d)\s*([⅛¼⅓½⅔¾⅕⅖])/g, (_, whole, frac) => String(parseFloat(whole) + parseFloat(FRACTIONS[frac])));
  for (const [frac, dec] of Object.entries(FRACTIONS)) s = s.split(frac).join(dec);
  return s;
}

// "450g" / "1,5 kop" / "1-2 teentjes" / "" -> { amount, unit } (unit optional)
function splitQuantity(raw) {
  const s = normalizeAmount(raw);
  if (!s) return { amount: null, unit: null };
  let m = s.match(/^([\d]+(?:[.,/]\d+)?(?:\s*-\s*[\d]+(?:[.,/]\d+)?)?)\s*([a-zA-Z°µ%]{1,10})$/);
  if (m) return { amount: m[1], unit: m[2] };
  m = s.match(/^([\d]+(?:[.,/]\d+)?(?:\s*-\s*[\d]+(?:[.,/]\d+)?)?)\s+([a-zA-ZÀ-ÿ°µ%]{1,10})$/);
  if (m) return { amount: m[1], unit: m[2] };
  return { amount: s, unit: null };
}

function declaration(name, rawQuantity, note) {
  const { amount, unit } = splitQuantity(rawQuantity);
  const cleanNote = (note || '').trim();
  let inner = amount == null ? '' : amount;
  if (amount != null && unit) inner += `%${unit}`;
  else if (amount != null && /[ ()]/.test(amount)) inner = amount; // non-numeric, keep whole as amount
  if (cleanNote) inner += ` -- ${cleanNote}`;
  return `@${name.trim()}{${inner}}`;
}

function cleanInline(text) {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$)/g, '$1$2')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(EMOJI_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function tableCells(line) {
  const m = line.match(/^\|(.*)\|\s*$/);
  if (!m) return null;
  return m[1].split('|').map((c) => c.trim());
}

function isSeparatorRow(cells) {
  return cells.every((c) => c === '' || /^:?-{2,}:?$/.test(c));
}

const UNITS_NL = new Set([
  'el', 'eetlepel', 'eetlepels', 'tl', 'theelepel', 'theelepels', 'kl', 'ds',
  'kop', 'kops', 'theekop', 'koffiekop', 'ml', 'cl', 'dl', 'l', 'liter', 'liters',
  'g', 'gram', 'kg', 'snuf', 'snufje', 'handvol', 'handjes', 'scheut', 'scheutjes',
  'teen', 'tenen', 'teentje', 'teentjes', 'stuk', 'stuks', 'bol', 'bolletje',
  'tak', 'takjes', 'x', 'cm', 'mm', 'pack', 'pakje', 'pakjes', 'blik', 'blikje',
  'zak', 'zakje', 'bak', 'pot', 'potten', 'flacon', 'kloof', 'vinger', 'worst',
]);

function convertFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf-8');
  const fmMatch = raw.match(/^---\n([\s\S]*?)\n---\n?/);
  let frontmatter;
  if (fmMatch) {
    frontmatter = `---\n${fmMatch[1]}\n---\n\n`;
  } else {
    // Legacy files without frontmatter: synthesize minimal metadata from
    // the H1 title (if any) and the containing category folder.
    const h1 = raw.match(/^#\s+(.+)$/m);
    const title = (h1 ? h1[1] : path.basename(filePath, '.md'))
      .replace(EMOJI_RE, '')
      .trim();
    frontmatter = `---\ntitle: "${title.replace(/"/g, '\\"')}"\ncategory: ${path.basename(path.dirname(filePath))}\n---\n\n`;
  }
  const body = fmMatch ? raw.slice(fmMatch[0].length) : raw;

  const issues = [];
  const out = [];
  let mode = 'intro'; // intro | ing | steps | notes
  let pendingPara = [];
  let stepsHeaderWritten = false;

  const flushPara = () => {
    if (!pendingPara.length) return;
    const text = cleanInline(pendingPara.join(' '));
    pendingPara = [];
    if (!text) return;
    if (mode === 'steps') {
      if (!stepsHeaderWritten) { out.push('', '= Bereiding =', ''); stepsHeaderWritten = true; }
      out.push(text, '');
    } else {
      out.push(`> ${text}`, '');
    }
  };

  const emitDeclaration = (line, ctx) => {
    if (!line) return;
    out.push(line);
    if (ctx) issues.push(ctx);
  };

  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const t = line.trim();

    if (!t) { flushPara(); continue; }

    const h = t.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara();
      const level = h[1].length;
      const title = cleanInline(h[2]);
      const lower = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (level === 1) continue; // recipe title lives in frontmatter
      if (level === 2) {
        if (lower.includes('ingredient')) { mode = 'ing'; stepsHeaderWritten = false; continue; }
        if (lower.includes('bereid')) { mode = 'steps'; continue; }
        mode = 'notes';
        out.push('', `= ${title} =`, '');
        continue;
      }
      // level 3/4
      if (mode === 'ing') {
        out.push('', `= ${title} =`, '');
      } else {
        if (mode !== 'steps') mode = 'notes';
        out.push('', `= ${title} =`, '');
      }
      continue;
    }

    if (/^([-*_]\s*){3,}$/.test(t)) { flushPara(); continue; } // horizontal rules

    const cells = tableCells(t);
    if (cells) {
      flushPara();
      if (isSeparatorRow(cells)) continue;
      if (!cells.some(Boolean)) continue;
      const cleanCells = cells.map((c) => cleanInline(c));
      const head = cells.join(' ').toLowerCase();
      if (head.includes('ingrediënt') || head.includes('hoeveelheid')) continue;
      if (head.includes('datum') || head.includes('gelegenheid')) continue;
      if (mode === 'ing' && cleanCells.length >= 2 && cleanCells[0] && !cleanCells[0].toLowerCase().includes('opmerking')) {
        emitDeclaration(declaration(cleanCells[0], cleanCells[1], cleanCells[2] || ''));
      } else {
        out.push(`> ${cleanCells.filter(Boolean).join(' — ')}`, '');
      }
      continue;
    }

    if (mode === 'ing' && /^[-*]\s+/.test(t)) {
      flushPara();
      const item = normalizeAmount(cleanInline(t.replace(/^[-*]\s+/, '')));
      const m = item.match(/^([\d]+(?:[.,/]\d+)?(?:\s*-\s*[\d]+(?:[.,/]\d+)?)?)\s*(?:([a-zA-ZÀ-ÿ°µ%]{1,10})\s+)?(.+)$/);
      if (m && m[3]) {
        const hasKnownUnit = m[2] && UNITS_NL.has(m[2].toLowerCase());
        const qty = hasKnownUnit || !m[2] ? `${m[1]} ${m[2] || ''}`.trim() : m[1];
        const name = hasKnownUnit || !m[2] ? m[3] : `${m[2]} ${m[3]}`;
        emitDeclaration(declaration(name, qty, ''));
        issues.push(`bullet-ingredient: "${item}"`);
      } else {
        emitDeclaration(declaration(item, '', ''));
        issues.push(`ingredient zonder hoeveelheid: "${item}"`);
      }
      continue;
    }

    if (mode === 'steps' && /^\d+[.)]\s+/.test(t)) {
      flushPara();
      if (!stepsHeaderWritten) { out.push('', '= Bereiding =', ''); stepsHeaderWritten = true; }
      out.push(cleanInline(t.replace(/^\d+[.)]\s+/, '')), '');
      continue;
    }

    if (mode === 'steps' && /^[-*]\s+/.test(t)) {
      flushPara(); // every bullet is its own step, never joined into one paragraph
      out.push(cleanInline(t.replace(/^[-*]\s+/, '')), '');
      continue;
    }

    if (mode === 'notes' && /^[-*]\s+/.test(t)) {
      flushPara();
      out.push(`> ${cleanInline(t.replace(/^[-*]\s+/, ''))}`, '');
      continue;
    }

    if (/^>+/.test(t)) { flushPara(); out.push(t.trim().replace(/^>+\s*/, '> '), ''); continue; }

    if (mode === 'intro') {
      flushPara();
      out.push(`> ${cleanInline(t)}`, '');
      continue;
    }

    pendingPara.push(t); // step paragraph continuation
  }
  flushPara();

  const cook = frontmatter + out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
  return { cook, issues };
}

function findMarkdownFiles(dir, fileList = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) findMarkdownFiles(full, fileList);
    else if (entry.name.endsWith('.md')) fileList.push(full);
  }
  return fileList;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isMain) {
  const targets = ONLY_FILE
    ? [path.resolve(ONLY_FILE)]
    : findMarkdownFiles(RECEPTEN_DIR).filter(
        (f) => !path.basename(f).toLowerCase().startsWith('template') && !path.basename(f).startsWith('_')
      );

  let totalIssues = 0;
  for (const file of targets) {
    const { cook, issues } = convertFile(file);
    totalIssues += issues.length;
    const rel = path.relative(path.resolve(__dirname, '..'), file);
    if (issues.length) {
      console.log(`\n${rel} (${issues.length} review-punten):`);
      for (const iss of issues.slice(0, 12)) console.log(`  - ${iss}`);
      if (issues.length > 12) console.log(`  - ... en nog ${issues.length - 12}`);
    }
    if (!DRY_RUN) {
      const dest = file.replace(/\.md$/, '.cook');
      fs.writeFileSync(dest, cook);
      if (!KEEP_MD) fs.unlinkSync(file);
    }
  }
  console.log(
    `\n${DRY_RUN ? '[dry-run] ' : ''}${targets.length} bestanden verwerkt, ${totalIssues} regels voor review.`
  );
}

export { convertFile };
