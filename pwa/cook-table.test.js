// node --test pwa/cook-table.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCook } from './cook-parser.js';
import { buildTable, resolveRef, cleanLabel } from './cook-table.js';

/* ---- eenheid: verwijzingen ---- */

test('resolveRef telt absoluut vanaf 1 en relatief terug', () => {
  assert.equal(resolveRef('1', 3), 0);
  assert.equal(resolveRef('3', 3), 2); // mag niet naar zichzelf
  assert.equal(resolveRef('~1', 3), 2);
  assert.equal(resolveRef('~4', 3), null);
  assert.equal(resolveRef('99', 3), null);
  assert.equal(resolveRef('0', 3), null);
});

test('cleanLabel knipt losse woordjes', () => {
  assert.equal(cleanLabel('Meng met'), 'Meng');
  assert.equal(cleanLabel('Voeg de toe, en bak 10 min.'), 'Voeg toe bak 10 min');
  assert.equal(cleanLabel('Meng met en in een kom'), 'Meng in een kom');
});

/* ---- parser: verwijzingen en step-labels ---- */

test('parseCook herkent @&(…) als ref-token', () => {
  const cook = parseCook('Meng @&(~1)eiwit{} met @suiker{50%g}.');
  const tokens = cook.sections[0].steps[0].tokens;
  const ref = tokens.find((t) => t.type === 'ref');
  assert.ok(ref, 'ref-token bestaat');
  assert.equal(ref.ref, '~1');
  assert.equal(ref.name, 'eiwit');
});

test('parseCook pakt ">> step:" als label van de volgende stap', () => {
  const cook = parseCook('>> step: laat rusten\nZet het weg voor de nacht.');
  const steps = cook.sections[0].steps;
  assert.equal(steps.length, 1);
  assert.equal(steps[0].label, 'laat rusten');
});

/* ---- tabel: ketenmodus (onze bestaande recepten) ---- */

const CHAIN_RECIPE = `
@ui{2%tenen}
@boter{50%g}

= Bereiding =

Verwarm de oven voor op 180°C.

Bak de ui en de boter 10 minuten in een pan.

Voeg @paneermeel{100%g} toe en bak nog 5 minuten.
`;

test('ketenmodus: traptabel met kopje, sections en rij spans', () => {
  const res = buildTable(parseCook(CHAIN_RECIPE));
  assert.equal(res.ok, true, res.error);
  const grid = res.grid;
  assert.equal(grid.mode, 'chain');
  assert.equal(grid.rowCount, 3); // ui, boter, paneermeel
  assert.equal(grid.colCount, 3); // drie kolommen: ingrediënt + 2 operaties

  const cellRows = grid.rows.filter((r) => r.type === 'row');
  const allCells = cellRows.flatMap((r) => r.cells);

  // De voorverwarm-stap en de sectietitel zijn volle-breedte-rijen.
  const preps = grid.rows.filter((r) => r.type === 'prep').map((r) => r.prep);
  assert.equal(preps.length, 2);
  assert.ok(preps.some((p) => p.text.includes('180')));
  assert.ok(preps.some((p) => p.kind === 'section' && p.text === 'Bereiding'));
  // De sectietitel staat vóór de eerste ingrediëntenrij.
  assert.equal(grid.rows[0].type, 'prep');

  // Tweede operatie (voeg toe) beslaat alle drie rijen, eerste alleen ui+boter.
  const ops = allCells.filter((c) => c.kind === 'op');
  const bak = ops.find((c) => c.id === 's1');
  const voeg = ops.find((c) => c.id === 's2');
  assert.equal(bak.rowSpan, 2);
  assert.equal(voeg.rowSpan, 3);
  // paneermeel skip de eerste operatie → één lege cel.
  const blanks = allCells.filter((c) => c.kind === 'blank');
  assert.equal(blanks.length, 1);
  assert.equal(blanks[0].colSpan, 1);
});

/* ---- tabel: tree-modus (@&-verwijzingen) ---- */

const TREE_RECIPE = `
Smelt @ongezouten boter{115%g} in een pan.

Meng @&(1)gesmolten boter{} met @suiker{200%g} en @vanille{0.5%tl}.

Klop @ei{2} los en voeg toe aan @&(2)beslag{}.
`;

test('tree-modus: verwijzingen worden boomranden', () => {
  const res = buildTable(parseCook(TREE_RECIPE));
  assert.equal(res.ok, true, res.error);
  assert.equal(res.grid.mode, 'tree');
  // bladeren: boter, suiker, vanille, ei → 4 rijen; vier kolommen.
  assert.equal(res.grid.rowCount, 4);
  assert.equal(res.grid.colCount, 4);
});

test('boom met twee wortels valt terug op keten', () => {
  const res = buildTable(parseCook(`
  Bak @spek{100%g} uit.

  Kook @aardappelen{500%g} in 20 minuten gaar.
  `));
  assert.equal(res.ok, true);
  // geen refs → altijd keten
  assert.equal(res.grid.mode, 'chain');
});

test('kapotte verwijzing geeft warning en keten', () => {
  const res = buildTable(parseCook('Meng @&(9)onbestaand{} met @meel{200%g}.'));
  assert.equal(res.ok, true);
  assert.equal(res.grid.mode, 'chain');
  assert.ok(res.notes.some((n) => n.includes('nergens')));
});

test('cel-labels houden kokervoer en timers vast', () => {
  const res = buildTable(parseCook('Bak @ui{2} in de #oven ~{20%min}.'));
  assert.equal(res.ok, true);
  const op = res.grid.rows
    .filter((r) => r.type === 'row')
    .flatMap((r) => r.cells)
    .find((c) => c.kind === 'op');
  assert.match(op.text, /oven/);
  assert.match(op.text, /20 min/);
});

test('prep-rij splitst operatiecellen op de knip', () => {
  const res = buildTable(parseCook(`
Meng @meel{200%g} met @water{200%ml}.

Laat het beslag 30 minuten rusten.

Voeg @zout{1%tl} toe en bak het af.
`));
  assert.equal(res.ok, true, res.error);
  const grid = res.grid;
  const types = grid.rows.map((r) => r.type);
  // rij meel, rij water, PREP-rij (rusten), rij zout
  assert.deepEqual(types, ['row', 'row', 'prep', 'row']);
  // De rootcel (bak) ligt over de knip: twee segmenten, tekst in één.
  const opPieces = grid.rows
    .filter((r) => r.type === 'row')
    .flatMap((r) => r.cells)
    .filter((c) => c.kind === 'op' && c.id === 's2');
  assert.equal(opPieces.length, 2);
  assert.equal(opPieces.filter((c) => c.text).length, 1);
});

test('declaratiesecties scharen onder de verbruikende stap ("alle ingrediënten")', () => {
  const res = buildTable(parseCook(`
= Deeg =

@Bloem{200%g}
@Zout{snufje}

= Vulling =

@Appel{2}

= Bereiding =

Week de rozijnen in hete rum.

Maak het deeg door alle ingrediënten voor het deeg door elkaar te kneden.

Schep de rozijnen door de appel.
`));
  assert.equal(res.ok, true, res.error);
  const { attribution } = res.grid;
  assert.equal(attribution[0], 1); // bloem → kneden
  assert.equal(attribution[1], 1); // zout → kneden
  assert.equal(attribution[2], 2); // appel → schep... (noeming vulling? "appel" staat in stap 3)
});

test('substrings van korte lidwoorden matchen geen ingrediënten', () => {
  const res = buildTable(parseCook(`
@Cacaopoeder{2%el}

Roer het door de hitte.

Bak het 10 minuten.
`));
  // "cacaopoeder" bevat "de" en "hitte" is geen ingredient — maar mag alsnog
  // niet aan stap 1 hangen via 'de'. Het blijft ongenoemd → onder de laatste stap.
  assert.equal(res.ok, true, res.error);
  assert.equal(res.grid.attribution[0], 1);
});

test('parallelle pan: aparte tak die later terugkeert', () => {
  const res = buildTable(parseCook(`
@Aardperen{300%g}
@Pasta{400%g}
@Walnoten{50%g}

= Bereiding =

Was de aardperen goed.

Kook de pasta in ruim water gaar.

Fruit de aardperen 10 minuten in boter.

Giet de pasta af en schep door de aardperen.

Bestrooi met de walnoten.
`));
  assert.equal(res.ok, true, res.error);
  const grid = res.grid;
  const opCells = grid.rows.filter((r) => r.type === 'row').flatMap((r) => r.cells).filter((c) => c.kind === 'op');
  // "Kook de pasta" beslaát maar één rij: de pasta-pan raakt de hoofdstroom
  // pas bij "Giet de pasta af".
  const kook = opCells.find((c) => /kook/i.test(c.text || ''));
  assert.ok(kook, 'kook-cel bestaat');
  assert.equal(kook.rowSpan, 1);
  // De af-giet-cel is een knooppunt: die wel breed.
  const giet = opCells.find((c) => /giet/i.test(c.text || ''));
  assert.ok(giet.rowSpan > 1);
  // De rijen: aardperen boven, pasta apart, walnoten onder.
  const orden = grid.rows
    .filter((r) => r.type === 'row')
    .map((r) => r.cells.find((c) => c.kind === 'ingredient')?.parts?.name);
  assert.deepEqual(orden, ['Aardperen', 'Pasta', 'Walnoten']);
});

test('meer-ingredienten pan springt niet: beslag blijft de hoofdlijn', () => {
  const res = buildTable(parseCook(`
@Boter{150%g}
@Suiker{150%g}
@Eieren{3}

= Bereiding =

Maak een cakebeslag door de boter met de suiker te mixen.

Voeg de eieren één voor één toe terwijl je blijft mixen.

Leg het beslag in de vorm en bestrooi met de amandelen.
`));
  assert.equal(res.ok, true, res.error);
  const rows = res.grid.rows.filter((r) => r.type === 'row');
  // boter+suiker is één stap met twee bladen: geen sprong, de rootcel
  // beslaat alle rijen van de trap.
  const root = rows[0].cells.filter((c) => c.kind === 'op').at(-1);
  assert.equal(root.rowSpan, res.grid.rowCount);
});

test('één verwijzing in ketenmodus hint een parallelle pan aan', () => {
  const res = buildTable(parseCook(`
@Wortels{2%st}
@Ui{1%stuk}
@Pindakaas{2%el}
@Limoensap{1%el}

= Bereiding =

Meng @pindakaas{} met @limoen{} tot een gladde saus.

Bak de @worstels{} en de @ui{} 10 minuten in de pan.

Schep de @&(1)saus{} door de worstels.
`));
  assert.equal(res.ok, true, res.error);
  assert.equal(res.grid.mode, 'chain'); // niet alles verwezen → keten met hints
  const cells = res.grid.rows.filter((r) => r.type === 'row').flatMap((r) => r.cells);
  // De saus-pan (pindakaas, limoen) raakt de bakstappen niet: haar cellen
  // spannen geen rijen van wortels/ui, en andersom.
  const sausIng = cells.filter((c) => c.kind === 'ingredient').find((c) => c.parts.name.toLowerCase() === 'pindakaas');
  const rijSaus = sausIng.row;
  const opOpDieRij = cells.filter((c) => c.kind === 'op' && c.row <= rijSaus && c.row + c.rowSpan > rijSaus);
  // Alleen 'meng', 'schep de saus' en de finale cel raken de saus-rij; de
  // bak-cel moet de saus-rij MEDE nemen? Nee: bak begint na meng — de sprong
  // maakt dat meng-cel (own 2) klein blijft en bak niet over saus rijt.
  const bak = opOpDieRij.find((c) => /bak/i.test(c.text || ''));
  assert.ok(!bak, 'bak-cel raakt de sausrij niet');
});

test('geen stappen of geen ingrediënten → ok:false', () => {
  assert.equal(buildTable(parseCook('> alleen een notitie')).ok, false);
  assert.equal(buildTable(parseCook('Roer goed door.')).ok, false);
});
