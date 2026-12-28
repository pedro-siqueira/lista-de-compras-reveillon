import test from 'node:test';
import assert from 'node:assert/strict';

import { CATEGORIES, ITEMS, LIST_META } from '../assets/list-data.js';
import {
  NOTE_MAX_LENGTH,
  STATUS,
  adjustBoughtQty,
  allowsFraction,
  canBePartial,
  clampQty,
  createEmptyEntries,
  createEmptyEntry,
  defaultPartialQty,
  getStats,
  normalizeEntry,
  parseQtyInput,
  remainingQty,
  roundQty,
  sanitizeEntries,
  stepFor,
  withBoughtQty,
  withNote,
  withStatus,
} from '../assets/list-state.js';

const item = (id) => ITEMS.find((entry) => entry.id === id);
const CARVAO = item('carvao'); // 6 sacos 5 kg
const PEITO = item('peito-de-frango'); // 3,9 kg
const ALHO = item('alho'); // 0,3 kg
const PICANHA = item('picanha'); // 4 kg
const KETCHUP = item('ketchup'); // 1 un
const CORACAO = item('coracao-de-frango'); // 1 kg
const PAO_DE_ALHO = item('pao-de-alho'); // 6 pacotes
const LONG_NOTE = 'a'.repeat(NOTE_MAX_LENGTH + 50);

function entry(status = STATUS.PENDING, boughtQty = 0, note = '') {
  return { status, boughtQty, note };
}

test('dados da planilha: 80 itens, 10 seções, ids e nomes únicos', () => {
  assert.equal(LIST_META.people, 12);
  assert.equal(LIST_META.itemCount, 80);
  assert.equal(ITEMS.length, 80);
  assert.equal(CATEGORIES.length, 10);
  assert.equal(new Set(ITEMS.map((i) => i.id)).size, 80);
  assert.equal(new Set(ITEMS.map((i) => i.name)).size, 80);

  const categoryIds = new Set(CATEGORIES.map((c) => c.id));
  for (const category of CATEGORIES) {
    assert.ok(ITEMS.some((i) => i.sectionId === category.id), `seção ${category.name} tem itens`);
  }
  for (const i of ITEMS) {
    assert.ok(categoryIds.has(i.sectionId), `seção válida para ${i.name}`);
    assert.ok(i.qty > 0, `quantidade positiva para ${i.name}`);
    assert.equal(typeof i.unit, 'string');
    assert.equal(typeof i.planning, 'string');
  }

  // Ordem original da planilha (amostras).
  assert.equal(ITEMS[0].name, 'Picanha');
  assert.equal(ITEMS[0].sectionId, 'acougue');
  assert.equal(ITEMS.at(-1).name, 'Papel higiênico');
  assert.equal(ITEMS.at(-1).sectionId, 'descartaveis-e-higiene');
  // Acentuação preservada.
  assert.equal(item('linguica-toscana').name, 'Linguiça toscana');
  assert.equal(item('pao-de-alho').planning, '3 por dia de churrasco');
  assert.equal(item('ovos').planning.includes('5 dúzias'), true);
});

test('estado inicial: todos pendentes e estatísticas zeradas', () => {
  const entries = createEmptyEntries();
  assert.equal(Object.keys(entries).length, 80);
  for (const i of ITEMS) {
    assert.deepEqual(entries[i.id], entry(STATUS.PENDING, 0, ''));
  }
  const stats = getStats(entries);
  assert.deepEqual(stats, {
    total: 80,
    bought: 0,
    partial: 0,
    pending: 80,
    noted: 0,
    progress: 0,
    percent: 0,
  });
});

test('regras de quantidade: unidades fracionáveis x contáveis', () => {
  assert.equal(allowsFraction(PICANHA), true);
  assert.equal(allowsFraction(item('oleo')), true);
  assert.equal(allowsFraction(CARVAO), false);
  assert.equal(allowsFraction(KETCHUP), false);

  assert.equal(canBePartial(CORACAO), true, '1 kg pode ser parcial');
  assert.equal(canBePartial(item('azeite')), true, '1 L pode ser parcial');
  assert.equal(canBePartial(KETCHUP), false, '1 un não pode ser parcial');
  assert.equal(canBePartial(item('oregano')), false, '1 pacote não pode ser parcial');
  assert.equal(canBePartial(PAO_DE_ALHO), true, '6 pacotes pode ser parcial');

  assert.equal(stepFor(CARVAO), 1);
  assert.equal(stepFor(PAO_DE_ALHO), 1);
  assert.equal(stepFor(PICANHA), 0.5);
  assert.equal(stepFor(CORACAO), 0.5);
  assert.equal(stepFor(PEITO), 0.1);
  assert.equal(stepFor(ALHO), 0.1);
  assert.equal(stepFor(item('azeite')), 0.5);
});

test('clampQty e roundQty limitam e arredondam corretamente', () => {
  assert.equal(clampQty(CARVAO, 4), 4);
  assert.equal(clampQty(CARVAO, 3.6), 4, 'contável arredonda para inteiro');
  assert.equal(clampQty(CARVAO, 99), 6);
  assert.equal(clampQty(CARVAO, -3), 0);
  assert.equal(clampQty(CARVAO, NaN), 0);
  assert.equal(clampQty(ALHO, 0.1 + 0.2), 0.3);
  assert.equal(clampQty(PEITO, 2.345), 2.35);
  assert.equal(clampQty(PEITO, 100), 3.9);
  assert.equal(roundQty(0.1 + 0.2), 0.3);
  assert.equal(roundQty(1.005), 1.01);
});

test('parseQtyInput aceita vírgula, ponto e entradas inválidas', () => {
  assert.equal(parseQtyInput('2,5'), 2.5);
  assert.equal(parseQtyInput('2.5'), 2.5);
  assert.equal(parseQtyInput(' 0,15 '), 0.15);
  assert.equal(parseQtyInput('.5'), 0.5);
  assert.equal(parseQtyInput('60'), 60);
  assert.equal(parseQtyInput('1.000,5'), 1000.5);
  assert.equal(parseQtyInput('1,000.5'), 1000.5);
  assert.ok(Number.isNaN(parseQtyInput('')));
  assert.ok(Number.isNaN(parseQtyInput('   ')));
  assert.ok(Number.isNaN(parseQtyInput('abc')));
  assert.ok(Number.isNaN(parseQtyInput('2kg')));
  assert.ok(Number.isNaN(parseQtyInput('1,2,3')));
  assert.ok(Number.isNaN(parseQtyInput(null)));
});

test('quantidade parcial padrão fica entre 0 e o planejado', () => {
  assert.equal(defaultPartialQty(CARVAO), 3);
  assert.equal(defaultPartialQty(PAO_DE_ALHO), 3);
  assert.equal(defaultPartialQty(PICANHA), 2);
  assert.equal(defaultPartialQty(PEITO), 2);
  assert.equal(defaultPartialQty(ALHO), 0.2);
  assert.equal(defaultPartialQty(CORACAO), 0.5);
  assert.equal(defaultPartialQty(KETCHUP), 0);

  for (const i of ITEMS) {
    if (!canBePartial(i)) continue;
    const qty = defaultPartialQty(i);
    assert.ok(qty > 0 && qty < i.qty, `${i.name}: ${qty} entre 0 e ${i.qty}`);
    assert.equal(roundQty(qty), qty);
  }
});

test('withStatus mantém observação e aplica quantidades coerentes', () => {
  const noted = entry(STATUS.PENDING, 0, 'levar sacola');

  const bought = withStatus(CARVAO, noted, STATUS.BOUGHT);
  assert.deepEqual(bought, entry(STATUS.BOUGHT, 6, 'levar sacola'));

  const partial = withStatus(CARVAO, noted, STATUS.PARTIAL);
  assert.deepEqual(partial, entry(STATUS.PARTIAL, 3, 'levar sacola'));

  const stillPartial = withBoughtQty(CARVAO, partial, 4);
  assert.deepEqual(withStatus(CARVAO, stillPartial, STATUS.PARTIAL), entry(STATUS.PARTIAL, 4, 'levar sacola'));

  assert.deepEqual(withStatus(CARVAO, stillPartial, STATUS.PENDING), entry(STATUS.PENDING, 0, 'levar sacola'));
  assert.deepEqual(withStatus(CARVAO, stillPartial, STATUS.BOUGHT), entry(STATUS.BOUGHT, 6, 'levar sacola'));
  assert.deepEqual(withStatus(CARVAO, bought, STATUS.PARTIAL), entry(STATUS.PARTIAL, 3, 'levar sacola'));

  // Item de quantidade única não vira parcial.
  assert.deepEqual(withStatus(KETCHUP, noted, STATUS.PARTIAL), noted);
});

test('withBoughtQty deriva a situação da quantidade', () => {
  const base = entry();
  assert.deepEqual(withBoughtQty(CARVAO, base, 0), entry(STATUS.PENDING, 0));
  assert.deepEqual(withBoughtQty(CARVAO, base, 2), entry(STATUS.PARTIAL, 2));
  assert.deepEqual(withBoughtQty(CARVAO, base, 6), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(withBoughtQty(CARVAO, base, 99), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(withBoughtQty(CARVAO, base, -1), entry(STATUS.PENDING, 0));
  assert.deepEqual(withBoughtQty(CARVAO, base, 2.6), entry(STATUS.PARTIAL, 3), 'contável arredonda');
  assert.deepEqual(withBoughtQty(ALHO, base, 0.1), entry(STATUS.PARTIAL, 0.1));
  assert.deepEqual(withBoughtQty(ALHO, base, 0.3), entry(STATUS.BOUGHT, 0.3));
  assert.deepEqual(withBoughtQty(KETCHUP, base, 0.4), entry(STATUS.PENDING, 0), '0,4 un arredonda para 0');
  assert.deepEqual(withBoughtQty(KETCHUP, base, 0.6), entry(STATUS.BOUGHT, 1));
  assert.equal(withBoughtQty(CARVAO, entry(STATUS.BOUGHT, 6, 'x'), 4).note, 'x');
});

test('adjustBoughtQty soma/subtrai um passo e converte situações nas bordas', () => {
  const partial4 = entry(STATUS.PARTIAL, 4, 'obs');
  assert.deepEqual(adjustBoughtQty(CARVAO, partial4, 1), entry(STATUS.PARTIAL, 5, 'obs'));
  assert.deepEqual(adjustBoughtQty(CARVAO, partial4, -1), entry(STATUS.PARTIAL, 3, 'obs'));

  assert.deepEqual(adjustBoughtQty(CARVAO, entry(STATUS.PARTIAL, 5), 1), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(adjustBoughtQty(CARVAO, entry(STATUS.PARTIAL, 1), -1), entry(STATUS.PENDING, 0));
  assert.deepEqual(adjustBoughtQty(CARVAO, entry(STATUS.PENDING, 0), -1), entry(STATUS.PENDING, 0));
  assert.deepEqual(adjustBoughtQty(CARVAO, entry(STATUS.PENDING, 0), 1), entry(STATUS.PARTIAL, 1));
  assert.deepEqual(adjustBoughtQty(CARVAO, entry(STATUS.BOUGHT, 6), 1), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(adjustBoughtQty(CARVAO, entry(STATUS.BOUGHT, 6), -1), entry(STATUS.PARTIAL, 5));

  const peito = entry(STATUS.PARTIAL, 2.7);
  assert.deepEqual(adjustBoughtQty(PEITO, peito, 1), entry(STATUS.PARTIAL, 2.8));
  assert.deepEqual(adjustBoughtQty(PEITO, entry(STATUS.PARTIAL, 3.8), 1), entry(STATUS.BOUGHT, 3.9));
  assert.deepEqual(adjustBoughtQty(PEITO, entry(STATUS.BOUGHT, 3.9), -1), entry(STATUS.PARTIAL, 3.8));
  assert.deepEqual(adjustBoughtQty(ALHO, entry(STATUS.PARTIAL, 0.1), -1), entry(STATUS.PENDING, 0));
});

test('observações: withNote limita o tamanho e preserva quebras de linha', () => {
  const updated = withNote(entry(STATUS.PARTIAL, 2, 'antiga'), LONG_NOTE);
  assert.equal(updated.note.length, NOTE_MAX_LENGTH);
  assert.equal(updated.status, STATUS.PARTIAL);
  assert.equal(updated.boughtQty, 2);
  assert.equal(withNote(updated, 'linha 1\nlinha 2').note, 'linha 1\nlinha 2');
  assert.equal(withNote(undefined, 'sem entrada').note, 'sem entrada');
});

test('normalizeEntry repara estados inválidos e respeita as regras', () => {
  assert.deepEqual(normalizeEntry(CARVAO, undefined), entry());
  assert.deepEqual(normalizeEntry(CARVAO, { status: 'qualquer', boughtQty: 5, note: 42 }), entry());
  assert.deepEqual(normalizeEntry(CARVAO, { status: STATUS.PARTIAL, boughtQty: 0 }), entry());
  assert.deepEqual(normalizeEntry(CARVAO, { status: STATUS.PARTIAL, boughtQty: 6 }), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(normalizeEntry(CARVAO, { status: STATUS.PARTIAL, boughtQty: 99 }), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(normalizeEntry(CARVAO, { status: STATUS.PARTIAL, boughtQty: 2.4 }), entry(STATUS.PARTIAL, 2));
  assert.deepEqual(normalizeEntry(CARVAO, { status: STATUS.BOUGHT, boughtQty: 1 }), entry(STATUS.BOUGHT, 6));
  assert.deepEqual(normalizeEntry(KETCHUP, { status: STATUS.PARTIAL, boughtQty: 0.5 }), entry(), 'não parcial');
  assert.deepEqual(normalizeEntry(CARVAO, { status: STATUS.PENDING, boughtQty: 4, note: 'oi' }), entry(STATUS.PENDING, 0, 'oi'));
  assert.equal(normalizeEntry(CARVAO, { status: STATUS.PENDING, note: LONG_NOTE }).note.length, NOTE_MAX_LENGTH);
});

test('sanitizeEntries devolve todos os itens e descarta ids desconhecidos', () => {
  const sanitized = sanitizeEntries({
    picanha: { status: STATUS.BOUGHT, boughtQty: 1, note: 'ok' },
    carvao: { status: STATUS.PARTIAL, boughtQty: 4, note: '' },
    ketchup: { status: STATUS.PARTIAL, boughtQty: 0.5, note: '' },
    inexistente: { status: STATUS.BOUGHT, boughtQty: 10, note: 'x' },
  });
  assert.equal(Object.keys(sanitized).length, 80);
  assert.equal('inexistente' in sanitized, false);
  assert.deepEqual(sanitized.picanha, entry(STATUS.BOUGHT, 4, 'ok'));
  assert.deepEqual(sanitized.carvao, entry(STATUS.PARTIAL, 4, ''));
  assert.deepEqual(sanitized.ketchup, entry());
  assert.deepEqual(sanitizeEntries(null), createEmptyEntries());
  assert.deepEqual(sanitizeEntries('nada'), createEmptyEntries());
});

test('remainingQty e getStats ponderam os parciais pela quantidade', () => {
  const entries = createEmptyEntries();
  assert.equal(remainingQty(CARVAO, entries.carvao), 6);
  entries.picanha = entry(STATUS.BOUGHT, 4);
  entries.carvao = entry(STATUS.PARTIAL, 4);
  entries['peito-de-frango'] = entry(STATUS.PARTIAL, 2.7, 'nota');
  entries.alho = entry(STATUS.PARTIAL, 0.1);
  assert.equal(remainingQty(CARVAO, entries.carvao), 2);
  assert.equal(remainingQty(PEITO, entries['peito-de-frango']), 1.2);
  assert.equal(remainingQty(PICANHA, entries.picanha), 0);
  assert.equal(remainingQty(ALHO, entries.alho), 0.2);

  const stats = getStats(entries);
  const expectedProgress = (1 + 4 / 6 + 2.7 / 3.9 + 0.1 / 0.3) / 80;
  assert.equal(stats.bought, 1);
  assert.equal(stats.partial, 3);
  assert.equal(stats.pending, 76);
  assert.equal(stats.noted, 1);
  assert.ok(Math.abs(stats.progress - expectedProgress) < 1e-12);
  assert.equal(stats.percent, Math.round(expectedProgress * 100)); // 3%
  assert.equal(getStats({}).total, 80);
});

test('percentual nunca mostra 100% antes de tudo comprado', () => {
  const entries = createEmptyEntries();
  for (const i of ITEMS) entries[i.id] = entry(STATUS.BOUGHT, i.qty);
  assert.equal(getStats(entries).percent, 100);
  assert.equal(getStats(entries).progress, 1);

  // Último item quase completo: progresso > 99,5%, mas ainda não 100%.
  entries.alho = entry(STATUS.PARTIAL, 0.2);
  const almost = getStats(entries);
  assert.equal(almost.bought, 79);
  assert.equal(almost.partial, 1);
  assert.equal(almost.pending, 0);
  assert.ok(almost.progress > 0.995 && almost.progress < 1);
  assert.equal(almost.percent, 99);

  // Observação só de espaços não conta como observação.
  entries.alho = entry(STATUS.PENDING, 0, '   \n  ');
  assert.equal(getStats(entries).noted, 0);
  entries.alho = entry(STATUS.PENDING, 0, '  x  ');
  assert.equal(getStats(entries).noted, 1);
});
