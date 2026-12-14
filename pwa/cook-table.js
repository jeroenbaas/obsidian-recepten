// cook-table.js — bouwt van de parse-output (cook-parser.js) een tabelrooster,
// naar het voorbeeld van https://github.com/johnhkchen/tabular-recipes
// (daar: src/lib/tree.ts, layout.ts, label.ts, step-refs.ts — hier vertaald
// naar onze eigen parser en naar Nederlandse recepttekst).
//
// Het idee: de grondstoffen staan linksonder in de tabel, de handelingen lopen
// naar rechts. Elke ingrediëntenrij is een blad van de samenvoegboom, elke
// cel een handeling die precies de rijen beslaat die erin samenkomen.
//
// Twee modi:
//   'tree'  — het recept schrijft cooklang-stapverwijzingen (@&(3)beslag{} of
//             @&(~1)ui{}); die verwijzingen zijn de randen van de boom.
//   'chain' — geen (of geen geldige) verwijzingen: de stappen worden als één
//             keten gelezen. Elk ingrediënt krijgt een rij bij de eerste stap
//             waarin het genoemd wordt — via een @-token of via naamherkenning
//             in de prosa. De tabel wordt dan de klassische aflopende trap.
//
// Puur (geen fs, geen DOM), draait bij de build in Node en is er direct
// mee te testen: node --test pwa/cook-table.test.js

// ---------------------------------------------------------------------------
// Stapverwijzingen (@&(3) / @&(~1))
// ---------------------------------------------------------------------------

// `3` telt vanaf de bovenkant van het recept (_prep-stappen meegerekend),
// `~1` telt terug vanaf de verwijzende stap. null = wijst nergens heen.
export function resolveRef(token, stepIndex) {
  const relative = String(token).startsWith('~');
  const n = Number(relative ? String(token).slice(1) : token);
  if (!Number.isInteger(n)) return null;
  const target = relative ? stepIndex - n : n - 1;
  return target >= 0 && target < stepIndex ? target : null;
}

// ---------------------------------------------------------------------------
// Label-cleaning (naar src/lib/label.ts, met Nederlandse stopwoorden)
// ---------------------------------------------------------------------------

// Losse woorden die overblijven als de ingrediënten uit de zin geschrapt
// zijn ("meng … met", "voeg … toe").
const CONNECTIVES = new Set([
  'met', 'en', 'de', 'het', 'een', 'om', 'voor', 'door', 'tot', 'aan', 'van',
  'in', 'op', 'dan', 'daarna', 'vervolgens', 'naar', 'als', 'bij', 'uit',
  'over', 'onder', 'plus', 'samen', 'toe',
]);

export function cleanLabel(raw) {
  const tidied = String(raw || '')
    .replace(/,\s*en\b/gi, ',') // "a, b, en c" -> "a, b, c"
    .replace(/\s*,\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.!?;:]+|[.!?;:,]+$/g, '')
    .trim();

  // Eerst reekzen losse woordjes invouwen: "meng met en in een kom" is na
  // het schrappen van de namen een voorzetsel-staart; het laatste echte
  // voorzetsel blijft staan, lidwoorden eraan geplakt ook. Eén woord op een
  // rij ("snijd en bak") laat met rust.
  let words = tidied.split(' ').filter(Boolean);
  const ARTICLES = new Set(['de', 'het', 'een']);
  const grouped = [];
  let run = [];
  const flushRun = () => {
    if (!run.length) return;
    if (run.length === 1) grouped.push(...run);
    else {
      let lastNonArticle = -1;
      run.forEach((w, i) => {
        if (!ARTICLES.has(w.toLowerCase())) lastNonArticle = i;
      });
      if (lastNonArticle === -1) grouped.push(...run);
      else {
        grouped.push(run[lastNonArticle]);
        for (let i = lastNonArticle + 1; i < run.length; i++) grouped.push(run[i]);
      }
    }
    run = [];
  };
  for (const w of words) {
    if (CONNECTIVES.has(w.toLowerCase())) run.push(w);
    else {
      flushRun();
      grouped.push(w);
    }
  }
  flushRun();
  words = grouped;

  // Eén losse staart, geen veger: "klop het door" moet "door" kunnen houden,
  // maar "meng met" is geen label.
  while (words.length > 1 && CONNECTIVES.has(words.at(-1).toLowerCase())) words.pop();
  return words.join(' ');
}

// ---------------------------------------------------------------------------
// Teksthulpjes
// ---------------------------------------------------------------------------

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// Naamwoorden die nooit alleen als herkenningswoord deugen.
const STOPWORDS = new Set([
  'of', 'en', 'de', 'het', 'een', 'voor', 'om', 'naar', 'aan', 'op', 'in',
  'uit', 'bij', 'met', 'door', 'tot', 'van', 'dan', 'toe', 'al', 'nog',
  'even', 'af', 'ter', 'per', 'vanaf',
]);

// Stonthoofd: "uien" bij "ui", "eieren" bij "ei", "aardappelen" bij
// "aardappel". Alleen als begin-of-einde van het ingrediëntwoord, met een
// kortplussief, nooit als losse substring (anders matcht "de" op
// "cacaopoeder").
function stemHit(short, word) {
  if (STOPWORDS.has(short) || short.length < 2 || short === word) return false;
  return (word.startsWith(short) || word.endsWith(short)) && word.length - short.length <= 6;
}

function nameWords(name) {
  return norm(name)
    .split(' ')
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

// "200 g", "1,5 el", "2 pakjes (200g each)" — zoals de tabel het links toont.
export function quantityText(item) {
  if (!item) return '';
  const amount = item.amount || '';
  const unit = item.unit || '';
  if (!amount && !unit) return '';
  if (!amount) return unit;
  const joiner = /^[^\p{L}]/u.test(unit) ? '' : ' '; // "180°C" dicht, "200 g" uit
  return `${amount}${unit ? joiner + unit : ''}`;
}

// De stap als platte regeltekst, inclusief de namen van @-tokens, zodat
// naamherkenning dezelfde woorden ziet als de lezer.
function stepProse(step, cook) {
  return step.tokens
    .map((t) => {
      if (t.type === 'text') return t.value;
      if (t.type === 'ingredient') return cook.ingredients[t.index]?.name || '';
      if (t.type === 'ref') return t.name || '';
      if (t.type === 'cookware') return cook.cookware[t.index]?.name || '';
      return ''; // timers: die plakken we apart achter het label
    })
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stepTimers(step, cook) {
  return step.tokens
    .filter((t) => t.type === 'timer')
    .map((t) => cook.timers[t.index])
    .filter(Boolean);
}

function timerText(timer) {
  const qty = quantityText(timer);
  if (!timer.name) return qty;
  return qty ? `${timer.name} ${qty}` : timer.name;
}

// De stap als zin zonder de ingrediënten: kookgerei en klokjes blijven staan,
// dat hoort in de cel ("bak in de oven 30 min").
const DE_ARTIKEL = '(?:de|het|een)';

function ingredientlessText(step, cook, namesToRemove) {
  let text = '';
  for (const t of step.tokens) {
    if (t.type === 'text') text += t.value;
    else if (t.type === 'cookware') text += ` ${cook.cookware[t.index]?.name || ''} `;
    else if (t.type === 'timer') text += ` ${timerText(cook.timers[t.index])} `;
    // ingrediënten en verwijzingen zijn de randen van de boom, niet de celtekst
  }
  for (const name of namesToRemove) {
    const core = norm(String(name).split(/\s*--\s*/)[0]);
    if (!core) continue;
    // Neem het lidwoord vóór de naam mee weg: "de ui en de boter" moet
    // "en" (als rest) opleveren, niet "de en de".
    const re = new RegExp(
      `\\b(?:${DE_ARTIKEL}\\s+)?${escapeRe(core).replace(/ +/g, '[- ]')}\\b`,
      'gi'
    );
    text = text.replace(re, ' ');
  }
  return text.replace(/\s+/g, ' ').trim();
}

// Het label voor een cel of een volle-breedte-rij van een stap.
// asCell: korter (werkwoord, val-colon-kop, afgekapt); rij: de hele zin.
function stepLabel(step, cook, ingNames, { asCell = true } = {}) {
  if (!step || !Array.isArray(step.tokens)) return step && step.label ? cap(step.label) : '';
  if (step.label) return asCell ? cap(step.label) : step.label;

  const prose = stepProse(step, cook);

  // 1. Samenvattend kopje: "Maak de saus: …", "Serveer: …" — de auteur heeft
  //    de werkwoordsclausule al voorgezet.
  if (asCell) {
    const parts = prose.split(':');
    if (parts.length > 1) {
      const head = parts[0].trim();
      if (head && head.split(' ').length <= 5 && head.length <= 45) return cap(cleanLabel(head));
    }
  }

  // 2. De zin, ontdaan van ingrediëntnamen.
  let label = asCell ? cleanLabel(ingredientlessText(step, cook, ingNames)) : cleanLabel(ingredientlessText(step, cook, []));

  // 3. Timers horen in de cel ("bak 30 min"), tenzij de tekst ze al noemt.
  for (const t of stepTimers(step, cook).map(timerText).filter(Boolean)) {
    const num = (t.match(/\d[\d.,]*/) || [])[0];
    if (num && label.includes(num)) continue;
    label = label ? `${label} · ${t}` : t;
  }

  if (asCell && label.length > 72) {
    const cut = label.slice(0, 72);
    label = cut.slice(0, Math.max(cut.lastIndexOf(' '), 24)) + '…';
  }
  return cap(label);
}

// ---------------------------------------------------------------------------
// De samenvoegboom (naar src/lib/tree.ts)
// ---------------------------------------------------------------------------

const makeOp = (stepIndex) => ({
  kind: 'op',
  stepIndex,
  children: [],
  col: 0,
  row: 0,
  rowSpan: 0,
  parent: null,
});
const makeLeaf = (ingIndex) => ({
  kind: 'ingredient',
  ingIndex,
  col: 1,
  row: 0,
  rowSpan: 1,
  parent: null,
});

// col(op) = 1 + max(kolommen van de kinderen); ingrediënten staan altijd op kolom 1.
function assignColumns(node) {
  if (node.kind === 'ingredient') return 1;
  node.col = 1 + Math.max(...node.children.map(assignColumns));
  return node.col;
}

// Rijen: de bladen in diepte-eerst-volgorde, diepste kind eerst. Die volgorde
// maakt van de keten de klassische aflopende trap en komt overeen met hoe
// deze tabelen met de hand getekend worden: de langste keten loopt bovenlangs.
function assignRows(node, leaves) {
  if (node.kind === 'ingredient') {
    node.row = leaves.length;
    leaves.push(node);
    return;
  }
  node.children.sort((a, b) => b.col - a.col);
  const start = leaves.length;
  for (const child of node.children) assignRows(child, leaves);
  node.row = start;
  node.rowSpan = leaves.length - start;
}

// ---------------------------------------------------------------------------
// Roster (naar src/lib/layout.ts)
// ---------------------------------------------------------------------------

// De cellen: per blad één ingrediëntcel, per operatie één cel met
// rowspan, en de kolommen die een later instappend ingrediënt overslaat
// worden samengevoegde lege cellen.
function layoutCells(root, leaves, cook, attributed) {
  const cells = [];

  for (const leaf of leaves) {
    const ing = cook.ingredients[leaf.ingIndex];
    cells.push({
      row: leaf.row,
      col: 1,
      rowSpan: 1,
      colSpan: 1,
      kind: 'ingredient',
      id: `i${leaf.row}`,
      parts: {
        quantity: quantityText(ing),
        note: ing?.note || null,
        name: ing?.name || '',
      },
    });
  }

  (function walk(node) {
    if (node.kind !== 'op') return;
    const ingNames = [...(attributed.get(node.stepIndex) || [])].map(
      (idx) => cook.ingredients[idx]?.name
    );
    cells.push({
      row: node.row,
      col: node.col,
      rowSpan: node.rowSpan,
      colSpan: 1,
      kind: 'op',
      id: `s${node.stepIndex}`,
      text: stepLabel(node.__step, cook, ingNames.filter(Boolean)),
    });

    // Gaten tussen de kolom van een kind en de kolom van deze operatie.
    // Opeenvolgende kinderen die dezelfde kolommen overslaan worden één cel.
    let run = null;
    const flush = () => {
      if (!run) return;
      cells.push({
        row: run.row,
        col: run.from,
        rowSpan: run.span,
        colSpan: run.to - run.from + 1,
        kind: 'blank',
        id: `b${run.row}-${run.from}`,
      });
      run = null;
    };
    for (const child of node.children) {
      const from = child.col + 1;
      const to = node.col - 1;
      if (to < from) {
        flush();
        continue;
      }
      if (run && run.from === from && run.to === to) run.span += child.rowSpan;
      else {
        flush();
        run = { from, to, row: child.row, span: child.rowSpan };
      }
    }
    flush();

    for (const child of node.children) walk(child);
  })(root);

  return cells;
}

// Elk (rij, kolom) moet exact één keer gedekt worden, anders reflowt de
// browser de tabel naar onzin. Goedkoop om te controleren, dus doen we het.
export function findTilingErrors(rowCount, colCount, cells) {
  const seen = Array.from({ length: rowCount }, () => new Array(colCount + 1).fill(0));
  const errors = [];
  for (const cell of cells) {
    for (let r = cell.row; r < cell.row + cell.rowSpan; r++) {
      for (let c = cell.col; c < cell.col + cell.colSpan; c++) {
        if (r >= rowCount || c > colCount) {
          errors.push(`cel ${cell.kind} op ${cell.row},${cell.col} valt buiten de tabel`);
          continue;
        }
        if (seen[r][c]++) errors.push(`rij ${r}, kolom ${c} wordt tweemaal gedekt`);
      }
    }
  }
  for (let r = 0; r < rowCount; r++) {
    for (let c = 1; c <= colCount; c++) {
      if (!seen[r][c]) errors.push(`rij ${r}, kolom ${c} blijft leeg`);
    }
  }
  return errors;
}

// ---------------------------------------------------------------------------
// Hoofd-ingang
// ---------------------------------------------------------------------------

/**
 * @param {object} cook output van parseCook()
 * @returns {{ok: boolean, grid?: object, error?: string, notes?: string[]}}
 *          grid = {mode, colCount, rowCount, cells, prepRows}
 */
export function buildTable(cook) {
  const notes = [];
  if (!cook || !Array.isArray(cook.sections)) return { ok: false, error: 'geen cook-structuur', notes };

  // 1. Alle stappen in schrijfvolgorde. De index in deze lijst is waar
  //    @&(…) naar verwijst — prep-stappen meegerekend, net als bij cooklang.
  const entries = []; // {step, section}
  for (const section of cook.sections) {
    for (const step of section.steps || []) entries.push({ step, section: section.name || null });
  }
  if (!entries.length) return { ok: false, error: 'geen stappen', notes };

  // 2. Ingrediënt → eerste noeming. Eerst de @-tokens in de stappen, daarna
  //    naamherkenning in de prosa (onze bereidingen noemen de ingrediënten
  //    vaak in gewoon tekst zonder @).
  const inlineFirst = new Map(); // ingIdx -> stepIdx
  entries.forEach(({ step }, i) => {
    for (const t of step.tokens) {
      if (t.type === 'ingredient' && !inlineFirst.has(t.index)) inlineFirst.set(t.index, i);
    }
  });

  const proseWords = entries.map((e) => new Set(norm(stepProse(e.step, cook)).split(' ').filter(Boolean)));

  const firstMention = new Map(); // ingIdx -> stepIdx | undefined (nooit genoemd)
  cook.ingredients.forEach((ing, ingIdx) => {
    if (inlineFirst.has(ingIdx)) {
      firstMention.set(ingIdx, inlineFirst.get(ingIdx));
      return;
    }
    const words = nameWords(ing.name);
    if (!words.length) {
      firstMention.set(ingIdx, undefined);
      return;
    }
    let best;
    let bestScore = 0;
    for (let i = 0; i < entries.length; i++) {
      const set = proseWords[i];
      let score = 0;
      for (const w of words) if (set.has(w)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    // Geen exacte vangst: stam- en meervoudherkenning. "uien" bij "ui",
    // "eieren" bij "ei", "olijfolie" bij "olie". Nooit willekeurige
    // substrings: dat gaf "cacaopoeder" op een "de" en "havermout" op "af".
    if (best === undefined) {
      for (let i = 0; i < entries.length; i++) {
        const ws = [...proseWords[i]];
        let score = 0;
        for (const w of words) {
          if (
            ws.some(
              (sw) =>
                stemHit(sw, w) ||
                stemHit(w, sw) ||
                (w.length >= 5 && sw.length >= 4 && !STOPWORDS.has(sw) && w.includes(sw))
            )
          ) {
            score += 1;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          best = i;
        }
      }
    }
    firstMention.set(ingIdx, best);
  });

  const attributed = new Map(); // stepIdx -> Set(ingIdx)
  // Indexvolgorde aanhouden: de rijen binnen een stap volgen de boodschappenlijst.
  cook.ingredients.forEach((ing, ingIdx) => {
    let stepIdx = firstMention.get(ingIdx);
    if (stepIdx === undefined) return; // later, onder de laatste stap
    if (!attributed.has(stepIdx)) attributed.set(stepIdx, new Set());
    attributed.get(stepIdx).add(ingIdx);
  });

  // 3. Verwijzingen. Eén kapotte verwijzing maakt de tree-modus verdacht;
  //    dan ketenen we en melden we waarom.
  let hasBadRef = false;
  const refs = entries.map(({ step }, i) => {
    const targets = new Set();
    for (const t of step.tokens) {
      if (t.type !== 'ref') continue;
      const target = resolveRef(t.ref, i);
      if (target === null) {
        notes.push(`@&(${t.ref}) in stap ${i + 1} wijst nergens heen`);
        hasBadRef = true;
      } else {
        targets.add(target);
      }
    }
    return [...targets];
  });
  const hasRefs = hasBadRef || refs.some((r) => r.length);
  const refsOk = hasRefs && !hasBadRef;

  // 4. Ingrediënten die in geen enkele stap terugkeren. Een benoemde
  //    declaratiesectie ("= Browniebeslag =", lijst zonder eigen stappen)
  //    schaart zich onder de handeling die al de meeste van haar ingrediënten
  //    verbruikt — de "Doe alle ingrediënten in de keukenmachine"-stijl.
  //    Geen enkele noeming: dan de stap waarin de sectienaam zelf voorkomt
  //    ("Maak het deeg …"), en anders de eerste handeling. Opsmuk ("om te
  //    serveren", garnering) en lijsten zonder sectienaam blijven onder de
  //    laatste stap.
  const GARNISH_NOTE = /garner|serveren|topping|bestrooi|doorheen|opscheppen/i;
  const declOnly = new Map();
  for (const s of cook.sections) {
    if (s.name != null) declOnly.set(s.name, !(s.steps || []).length);
  }

  const knownOps = new Set();
  attributed.forEach((_set, i) => knownOps.add(i));
  refs.forEach((targets, i) => {
    if (targets.length) knownOps.add(i);
  });
  const firstKnownOp = knownOps.size ? Math.min(...knownOps) : null;
  const lastKnownOp = knownOps.size ? Math.max(...knownOps) : null;

  const mentionsPerSection = new Map(); // sectie -> Map(op -> aantal)
  attributed.forEach((set, op) => {
    for (const idx of set) {
      const sec = cook.ingredients[idx]?.section;
      if (sec == null || !declOnly.get(sec)) continue;
      if (!mentionsPerSection.has(sec)) mentionsPerSection.set(sec, new Map());
      const m = mentionsPerSection.get(sec);
      m.set(op, (m.get(op) || 0) + 1);
    }
  });
  const sectionTarget = new Map();
  mentionsPerSection.forEach((m, sec) => {
    let bestOp;
    let bestN = 0;
    for (const op of [...m.keys()].sort((a, b) => a - b)) {
      if (m.get(op) > bestN) {
        bestN = m.get(op);
        bestOp = op;
      }
    }
    if (bestOp !== undefined) sectionTarget.set(sec, bestOp);
  });
  const sectionAnchor = new Map();
  for (const sec of declOnly.keys()) {
    const words = norm(sec).split(' ').filter((w) => w.length >= 3);
    if (!words.length) continue;
    for (let i = 0; i < entries.length; i++) {
      if (words.every((w) => proseWords[i].has(w))) {
        sectionAnchor.set(sec, i);
        break;
      }
    }
  }

  // In tree-modus schrijft de auteur de randen zelf; losse invoegingen erbij
  // zouden de boom breken. Daar blijven ongenoemde ingrediënten buiten de tabel.
  if (!hasRefs) {
    cook.ingredients.forEach((ing, ingIdx) => {
      if (firstMention.get(ingIdx) !== undefined) return;
      const named = ing.section != null && declOnly.get(ing.section);
      let target = lastKnownOp;
      if (named && !GARNISH_NOTE.test(ing.note || '')) {
        // De sectienaam in een stap ("alle ingrediënten voor de dressing") is
        // een expliciet signaal van de auteur en wint van verspreide
        // led-noemingen: "zout" en "olie" duiken toevallig overal op.
        target = sectionAnchor.get(ing.section) ?? sectionTarget.get(ing.section) ?? firstKnownOp;
      }
      if (target === null || target === undefined) target = entries.length - 1; // alles ongenoemd: alles in de laatste stap
      // Eerlijk melden wat gegokt is: Garnering hoort klaar, een ingredient in
      // een naamloze lijst die nergens terugkomt is een blinde plek.
      if (!named && !GARNISH_NOTE.test(ing.note || '')) {
        notes.push(`"${ing.name}" niet genoemd in de stappen — onder de laatste stap geplaatst`);
      }
      if (!attributed.has(target)) attributed.set(target, new Set());
      attributed.get(target).add(ingIdx);
    });
  }

  // 5. Welke stappen worden cellen? Alles wat ingrediënten of verwijzingen
  //    binnenkrijgt.
  const opStepIdxs = new Set();
  attributed.forEach((_set, i) => opStepIdxs.add(i));
  refs.forEach((targets, i) => {
    if (targets.length) opStepIdxs.add(i);
  });
  if (!opStepIdxs.size) return { ok: false, error: 'geen enkele stap gebruikt ingrediënten', notes };

  let lastOp = -1;
  for (const i of opStepIdxs) lastOp = Math.max(lastOp, i);

  const grid = refsOk
    ? buildTree(entries, opStepIdxs, attributed, refs)
    : { ok: false, error: hasRefs ? 'stapverwijzingen ongeldig' : 'geen stapverwijzingen' };
  let mode = 'tree';
  if (!grid.ok) {
    if (refsOk) notes.push('boom uit verwijzingen niet geldig — terugval op keten');
    mode = 'chain';
    Object.assign(grid, buildChain(entries, opStepIdxs, attributed));
  }
  if (!grid.ok) return { ok: false, error: grid.error, notes };

  const { root, leaves } = grid;
  assignColumns(root);
  assignRows(root, leaves);
  const cells = layoutCells(root, leaves, cook, attributed);

  const errors = findTilingErrors(leaves.length, root.col, cells);
  if (errors.length) return { ok: false, error: `rooster dekt zich niet: ${errors[0]}`, notes };

  // 5. Volledige-breedte-rijen: sectienamen en stappen die geen ingrediënt
  //    raken (oven voorverwarmen, "serveer met"). Ze schuiven tussen de
  //    ingrediëntenrijen op de plek waar het recept ze schrijft. Een cel die
  //    over zo'n rij heen loopt wordt er in gesplitst (segmenten), zodat de
  //    tabel zonder gaten of dubbele bedekking opbouwt; de celtekst gaat in
  //    het langste segment.
  const rowOfIngredient = new Map(leaves.map((l) => [l.ingIndex, l.row]));
  const prepRows = [];
  let pending = [];
  let prevSection = null;

  const flushPending = (at) => {
    for (const item of pending) prepRows.push({ at, ...item });
    pending = [];
  };

  entries.forEach(({ step, section }, i) => {
    if (section && section !== prevSection) {
      pending.push({ kind: 'section', text: section });
      prevSection = section;
    }
    if (opStepIdxs.has(i)) {
      const own = attributed.get(i);
      let at = leaves.length;
      if (own && own.size) {
        const rows = [...own].map((idx) => rowOfIngredient.get(idx)).filter((r) => r !== undefined);
        if (rows.length) at = Math.min(...rows);
      }
      flushPending(at);
    } else {
      const text = stepLabel(step, cook, [], { asCell: false });
      if (text) pending.push({ kind: 'prep', text });
    }
  });
  flushPending(leaves.length);
  prepRows.forEach((p, i) => {
    p.id = `x${i}`;
  });

  // Splits operatie- en lege cellen op de prep-posities.
  const cuts = new Set(prepRows.map((p) => p.at));
  const pieces = [];
  for (const cell of cells) {
    if (cell.rowSpan === 1 || (cell.kind !== 'op' && cell.kind !== 'blank')) {
      pieces.push(cell);
      continue;
    }
    const ends = cell.row + cell.rowSpan;
    const inside = [...cuts].filter((p) => p > cell.row && p < ends).sort((a, b) => a - b);
    let from = cell.row;
    const segs = [];
    for (const p of inside) {
      segs.push([from, p]);
      from = p;
    }
    segs.push([from, ends]);
    const widest = Math.max(...segs.map(([a, b]) => b - a));
    let textPlaced = false;
    for (const [a, b] of segs) {
      const isWidest = b - a === widest;
      pieces.push({
        ...cell,
        row: a,
        rowSpan: b - a,
        text: cell.kind === 'op' ? (isWidest && !textPlaced ? cell.text : '') : '',
      });
      if (isWidest) textPlaced = true;
    }
  }

  // Fysieke rijen: prep-rijen en ingrediëntrijen om en om.
  const byRow = new Map();
  for (const cell of pieces) {
    if (!byRow.has(cell.row)) byRow.set(cell.row, []);
    byRow.get(cell.row).push(cell);
  }
  const byAt = new Map();
  for (const p of prepRows) {
    if (!byAt.has(p.at)) byAt.set(p.at, []);
    byAt.get(p.at).push(p);
  }

  const rows = [];
  for (let r = 0; r <= leaves.length; r++) {
    for (const p of byAt.get(r) || []) rows.push({ type: 'prep', prep: p });
    if (r === leaves.length) break;
    const cells = (byRow.get(r) || []).slice().sort((a, b) => a.col - b.col);
    rows.push({ type: 'row', cells });
  }

  return {
    ok: true,
    notes,
    grid: {
      mode,
      colCount: root.col,
      rowCount: leaves.length,
      rows,
      // per ingrediënt-index de stap waar het blad aan hangt (audit-hulp)
      attribution: cook.ingredients.map((_, i) => {
        for (const [op, set] of attributed) if (set.has(i)) return op;
        return null;
      }),
    },
  };
}

// --- modus A: de boom zoals het recept hem schrijft -------------------------

function buildTree(entries, opStepIdxs, attributed, refs) {
  const ops = new Map();
  for (const i of opStepIdxs) {
    const node = makeOp(i);
    node.__step = entries[i].step;
    ops.set(i, node);
  }

  for (const i of ops.keys()) {
    const node = ops.get(i);
    for (const target of refs[i]) {
      const child = ops.get(target);
      if (!child) return { ok: false, error: `stap ${i + 1} verwijst naar stap ${target + 1}, die maakt niets` };
      if (child.parent) {
        return { ok: false, error: `stap ${target + 1} wordt door twee latere stappen gebruikt — een boom kent één ouder` };
      }
      child.parent = node;
      node.children.push(child);
    }
    for (const ingIdx of attributed.get(i) || []) node.children.push(makeLeaf(ingIdx));
  }

  const roots = [...ops.values()].filter((op) => !op.parent);
  if (roots.length !== 1) {
    return { ok: false, error: `${roots.length} eindstappen in plaats van één — voeg @&(…) verwijzingen toe` };
  }
  return { ok: true, root: roots[0], leaves: [] };
}

// --- modus B: de keten, elke stap bouwt voort op de vorige -------------------

function buildChain(entries, opStepIdxs, attributed) {
  let prev = null;
  let root = null;
  for (const i of [...opStepIdxs].sort((a, b) => a - b)) {
    const node = makeOp(i);
    node.__step = entries[i].step;
    if (prev) {
      prev.parent = node;
      node.children.push(prev);
    }
    for (const ingIdx of attributed.get(i) || []) node.children.push(makeLeaf(ingIdx));
    prev = node;
    root = node;
  }
  return { ok: true, root, leaves: [] };
}
