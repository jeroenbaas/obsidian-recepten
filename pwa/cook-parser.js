// Minimal Cooklang (.cook) parser, used at PWA build time.
//
// Supported subset (enough for our vault; kept deliberately simple, a more
// complete parser may replace this later):
//   @ingrediënt{hoeveelheid%eenheid -- notitie}   ingredients
//   @&(3)beslag{} / @&(~1)ui{}                     stap-referenties (cooklang
//                                                  intermediate preparations;
//                                                  de tabularweergave bouwt hier
//                                                  de samenvoegboom op, zie
//                                                  cook-table.js)
//   #keukenhulpmiddel{}                            cookware
//   ~{15%min} / ~weken{2%uur}                      timers
//   = Sectie =                                     section headers
//   > notitie                                      notes / comments
//   >> step: label                                 overschrijft de cel-label van
//                                                  de volgende stap (tabelweergave)
//
// A paragraph consisting only of ingredient declarations (plus punctuation)
// is treated as an ingredient list entry, not a step.

const MAX_NAME_LEN = 60;

function parseMetaQuantity(meta) {
  // meta: "450%g", "1,5%kop", "2 pakjes (200g each)", "naar smaak", ""
  let note = null;
  let rest = meta == null ? '' : String(meta);
  const noteSplit = rest.split(/\s*--\s+/);
  if (noteSplit.length > 1) {
    rest = noteSplit[0];
    note = noteSplit.slice(1).join(' — ').trim() || null;
  }
  let amount = rest.trim();
  let unit = null;
  const pct = amount.indexOf('%');
  if (pct !== -1) {
    unit = amount.slice(pct + 1).trim() || null;
    amount = amount.slice(0, pct).trim();
  }
  const num = parseFloat((amount || '').replace(',', '.'));
  return { amount: amount || null, unit, note, value: Number.isFinite(num) ? num : null };
}

function tokenize(text, store, resolveMultiWord) {
  const tokens = [];
  let buf = '';
  let i = 0;

  const flushText = () => {
    if (buf.trim()) tokens.push({ type: 'text', value: buf });
    buf = '';
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch !== '@' && ch !== '#' && ch !== '~') {
      buf += ch;
      i += 1;
      continue;
    }

    const rest = text.slice(i + 1);

    // Stap-referentie: @&(3)beslag{} of @&(~1)ui{} — eerst, want hieronder zou
    // "&(3)beslag" als gewone ingrediëntnaam door de braces-match lopen.
    if (ch === '@') {
      // cooklang-eis: een verwijzing heeft accolades, @&(1)naam{}. De naam is
      // het luie stuk tussen de haak en de accolade.
      const ref = rest.match(/^&\((~?\d+)\)([^{}\n]{0,58}?)\{([^{}]*)\}/);
      if (ref) {
        flushText();
        const meta = parseMetaQuantity(ref[3]);
        tokens.push({ type: 'ref', ref: ref[1], name: ref[2].trim() || null, meta });
        i += 1 + ref[0].length;
        continue;
      }
    }

    // Prefer a braced form: symbol + name (may contain spaces) + {...}
    // '~' staat niet in de naam-klasse: anders slikt "#pan ~{10%min}" de
    // kookwekker in als deel van de hulpmiddelnaam.
    const braced = rest.match(/^([^{}@#~\n]{0,60}?)\{([^{}]*)\}/);
    if (braced && braced[1].length <= MAX_NAME_LEN && !/[.!?]/.test(braced[1])) {
      const name = braced[1].trim();
      const meta = parseMetaQuantity(braced[2]);
      flushText();
      tokens.push(store(ch, name, meta));
      i += 1 + braced[0].length;
      continue;
    }

    // Bare single word: @zout (no quantity)
    const bare = rest.match(/^[^\s{}@#~.,;:!?)\]]+/);
    if (bare && bare[0].length <= MAX_NAME_LEN) {
      let name = bare[0].trim();
      let consumed = bare[0].length;
      // Extend to a full declared multi-word name: "@zwart sesamzaad" without braces
      if (ch === '@' && resolveMultiWord) {
        const full = resolveMultiWord(rest);
        if (full > consumed) {
          name = rest.slice(0, full).trim();
          consumed = full;
        }
      }
      flushText();
      tokens.push(store(ch, name, parseMetaQuantity(null)));
      i += 1 + consumed;
      continue;
    }

    buf += ch;
    i += 1;
  }
  flushText();
  return tokens;
}

export function parseCook(source) {
  const ingredients = [];
  const cookware = [];
  const timers = [];
  const ingByName = new Map();
  const cwByName = new Map();

  let stepCounter = 0;

  const registerIngredient = (name, meta) => {
    const key = name.toLowerCase();
    if (ingByName.has(key)) {
      const existing = ingredients[ingByName.get(key)];
      if (!existing.amount && meta.amount) Object.assign(existing, meta, { name: existing.name });
      return { type: 'ingredient', index: ingByName.get(key) };
    }
    ingredients.push({ name, section: null, ...meta });
    ingByName.set(key, ingredients.length - 1);
    return { type: 'ingredient', index: ingredients.length - 1 };
  };
  const registerCookware = (name, meta) => {
    const key = name.toLowerCase();
    if (cwByName.has(key)) return { type: 'cookware', index: cwByName.get(key) };
    cookware.push({ name, ...meta });
    cwByName.set(key, cookware.length - 1);
    return { type: 'cookware', index: cookware.length - 1 };
  };
  const registerTimer = (name, meta) => {
    timers.push({ name: name || null, ...meta });
    return { type: 'timer', index: timers.length - 1 };
  };

  const store = (ch, name, meta) => {
    if (name) {
      if (ch === '@') return registerIngredient(name, meta);
      if (ch === '#') return registerCookware(name, meta);
    }
    return registerTimer(name, meta);
  };

  // If `rest` starts with an already-declared multi-word ingredient name
  // (followed by a word boundary), return its length so the bare token spans
  // the whole name instead of only the first word. 0 = no match.
  const resolveMultiWord = (rest) => {
    let best = 0;
    for (const key of ingByName.keys()) {
      if (key.length <= best || !key.includes(' ')) continue;
      if (rest.length >= key.length && rest.slice(0, key.length).toLowerCase() === key) {
        const next = rest[key.length];
        if (next === undefined || /[\s,.;:!?)\]]/.test(next)) best = key.length;
      }
    }
    return best;
  };

  const sections = [];
  let current = { name: null, ingredients: [], steps: [], notes: [] };
  let pendingLabel = null; // -- van een ">> step:"-regel, geldt voor de volgende stap

  const lines = String(source).replace(/\r\n/g, '\n').split('\n');
  let para = [];

  const flushPara = () => {
    if (!para.length) return;
    const text = para.join(' ').trim();
    para = [];
    if (!text) return;
    const step = tokenize(text, store, resolveMultiWord);
    // Ingredient declaration: paragraph consists only of ingredients/text-with-no-words
    const isDeclaration =
      step.some((t) => t.type === 'ingredient') &&
      step.every((t) => t.type === 'ingredient' || !/[a-zà-ü0-9]/i.test(t.value.replace(/[,;–—-]/g, ' ')));
    if (isDeclaration) {
      for (const t of step) {
        const idx = t.index;
        if (!current.ingredients.includes(idx)) current.ingredients.push(idx);
        if (ingredients[idx].section == null) ingredients[idx].section = current.name;
      }
    } else {
      current.steps.push({ number: (stepCounter += 1), tokens: step, label: pendingLabel });
      pendingLabel = null;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      continue;
    }
    const section = line.match(/^=\s*(.+?)\s*=*\s*$/);
    if (section) {
      flushPara();
      sections.push(current);
      current = { name: section[1].trim(), ingredients: [], steps: [], notes: [] };
      continue;
    }
    const stepLabel = line.match(/^>>\s*step\s*:\s*(.+)$/i);
    if (stepLabel) {
      flushPara();
      pendingLabel = stepLabel[1].trim();
      continue;
    }
    if (/^>+/.test(line)) {
      flushPara();
      const noteText = line.replace(/^>+\s*/, '').trim();
      if (noteText) current.notes.push(noteText);
      continue;
    }
    para.push(line);
  }
  flushPara();
  sections.push(current);

  return {
    ingredients,
    cookware,
    timers,
    sections: sections.filter(
      (s) => s.name != null || s.ingredients.length || s.steps.length || s.notes.length
    ),
  };
}

// Extracts the fields we index from a recipe's frontmatter.
// Shared by generate-index.js (.cook builds) so both source formats stay equal.
export function readEntryFields(data) {
  const d = data || {};
  return {
    title: d.title || '',
    category: d.category || '',
    cuisine: d.cuisine || '',
    difficulty: d.difficulty || '',
    time: d.time || '',
    portions: d.portions || d.servings || d.personen || '',
    dietary: d.dietary || [],
    tags: d.tags || [],
    source: d.source || '',
  };
}

// Flattened plain text, used for full-text search in recipes_index.json.
export function cookToText(cook) {
  const parts = [];
  for (const ing of cook.ingredients) parts.push(ing.name);
  for (const section of cook.sections) {
    if (section.name) parts.push(section.name);
    for (const step of section.steps) {
      parts.push(
        step.tokens
          .map((t) => {
            if (t.type === 'text') return t.value;
            if (t.type === 'ingredient') return cook.ingredients[t.index]?.name || '';
            if (t.type === 'ref') return t.name || '';
            if (t.type === 'cookware') return cook.cookware[t.index]?.name || '';
            if (t.type === 'timer') return `${cook.timers[t.index]?.amount || ''}%${cook.timers[t.index]?.unit || ''}`;
            return '';
          })
          .join(' ')
      );
    }
    parts.push(...section.notes);
  }
  return parts.filter(Boolean).join('\n');
}
