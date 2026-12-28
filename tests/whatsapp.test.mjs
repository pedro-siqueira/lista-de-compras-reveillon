import test from 'node:test';
import assert from 'node:assert/strict';

import { ITEMS } from '../assets/list-data.js';
import {
  STATUS,
  createEmptyEntries,
  defaultPartialQty,
  getStats,
  normalizeEntry,
  sanitizeEntries,
  withStatus,
} from '../assets/list-state.js';
import {
  buildWhatsAppMessage,
  formatDateTime,
  formatEntryQty,
  formatPlannedQty,
  formatQty,
  normalizeKey,
  parseWhatsAppMessage,
} from '../assets/whatsapp.js';

const DATE = new Date(2026, 11, 28, 14, 35);
const item = (id) => ITEMS.find((entry) => entry.id === id);

function setEntry(entries, id, status, boughtQty = 0, note = '') {
  const target = item(id);
  assert.ok(target, `item ${id} existe`);
  entries[id] = normalizeEntry(target, { status, boughtQty, note });
  return entries;
}

function build(entries, date = DATE) {
  return buildWhatsAppMessage(entries, date);
}

function assertEntriesEqual(actual, expected, message = '') {
  assert.equal(Object.keys(actual).length, 80, `${message} 80 entradas`);
  for (const i of ITEMS) {
    assert.deepEqual(actual[i.id], expected[i.id], `${message} item ${i.name}`);
  }
}

test('formatação de quantidades, datas e chaves', () => {
  assert.equal(formatQty(4), '4');
  assert.equal(formatQty(2.5), '2,5');
  assert.equal(formatQty(2.7), '2,7');
  assert.equal(formatQty(0.15), '0,15');
  assert.equal(formatQty(3.9), '3,9');
  assert.equal(formatQty(60), '60');
  assert.equal(formatQty(0), '0');
  assert.equal(formatQty(0.1 + 0.2), '0,3');

  assert.equal(formatPlannedQty(item('carvao')), '6 sacos 5 kg');
  assert.equal(formatEntryQty(item('carvao'), { status: STATUS.PENDING, boughtQty: 0 }), '6 sacos 5 kg');
  assert.equal(formatEntryQty(item('carvao'), { status: STATUS.PARTIAL, boughtQty: 4 }), '4 de 6 sacos 5 kg');
  assert.equal(formatEntryQty(item('carvao'), { status: STATUS.BOUGHT, boughtQty: 6 }), '6 sacos 5 kg');

  assert.equal(formatDateTime(DATE), '28/12/2026 às 14:35');
  assert.equal(formatDateTime(new Date(2026, 0, 2, 9, 5)), '02/01/2026 às 09:05');

  assert.equal(normalizeKey('  Pão   de Açúcar  '), 'pao de acucar');
  assert.equal(normalizeKey('PEITO DE FRANGO'), 'peito de frango');
  assert.equal(normalizeKey('Carvão\nSacos'), 'carvao sacos');
});

test('mensagem do estado inicial: só pendentes, legível e reimportável', () => {
  const entries = createEmptyEntries();
  const message = build(entries);

  assert.ok(message.startsWith('🛒 *LISTA DE COMPRAS — RÉVEILLON*\n_12 pessoas · 80 itens_\n_Atualizada em 28/12/2026 às 14:35_\n'));
  assert.ok(message.includes('\n*RESUMO*\n✅ Comprados: 0 de 80\n🟡 Parciais: 0\n⬜ Pendentes: 80\n'));
  assert.ok(message.includes('*⬜ PENDENTES (80)*'));
  assert.ok(!message.includes('COMPRADOS ('));
  assert.ok(!message.includes('PARCIAIS ('));
  assert.equal((message.match(/^• /gm) || []).length, 80, '80 linhas de item');
  assert.equal((message.match(/^▫️ _/gm) || []).length, 10, '10 títulos de seção');
  assert.ok(message.includes('▫️ _Açougue_\n• Picanha — 4 kg\n• Fraldinha — 3 kg'));
  assert.ok(message.includes('▫️ _Descartáveis e higiene_\n• Copo descartável 300 ml — 300 un'));
  assert.ok(message.endsWith('• Papel higiênico — 32 rolos'));
  assert.ok(message.length < 4000, 'mensagem inicial cabe tranquilamente no WhatsApp');

  const parsed = parseWhatsAppMessage(message);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.timestampText, '28/12/2026 às 14:35');
  assert.equal(parsed.recognized, 80);
  assert.deepEqual(parsed.stats, getStats(entries));
  assertEntriesEqual(parsed.entries, entries, 'estado inicial');
  assert.equal(build(parsed.entries), message);
});

test('mensagem com comprados, parciais e observações: formato e conteúdo', () => {
  const entries = createEmptyEntries();
  setEntry(entries, 'picanha', STATUS.BOUGHT);
  setEntry(entries, 'pao-de-alho', STATUS.BOUGHT);
  setEntry(entries, 'peito-de-frango', STATUS.PARTIAL, 2.7, 'Strogonoff + yakissoba + pizza\nComprar no açougue da esquina');
  const carvaoNote = '4 sacos na promoção • Levar sacola\n*urgente* _hoje_ Obs.: sair cedo\n\nÚltima linha 🎉';
  setEntry(entries, 'carvao', STATUS.PARTIAL, 4, carvaoNote);
  setEntry(entries, 'alho', STATUS.PARTIAL, 0.1);
  setEntry(entries, 'bacon', STATUS.PENDING, 0, 'Comprar na promoção');
  setEntry(entries, 'ovos', STATUS.PENDING, 0, '   \n  '); // só espaços: não deve ser exportado

  const message = build(entries);
  assert.ok(message.includes('*RESUMO*\n✅ Comprados: 2 de 80\n🟡 Parciais: 3\n⬜ Pendentes: 75\n'));

  const expectedBought = [
    '*✅ COMPRADOS (2)*',
    '▫️ _Açougue_',
    '• Picanha — 4 kg',
    '▫️ _Churrasco_',
    '• Pão de alho — 6 pacotes',
  ].join('\n');
  const expectedPartial = [
    '*🟡 PARCIAIS (3)*',
    '▫️ _Açougue_',
    '• Peito de frango — 2,7 de 3,9 kg (faltam 1,2)',
    '  Obs.: Strogonoff + yakissoba + pizza',
    '  ↳ Comprar no açougue da esquina',
    '▫️ _Hortifruti_',
    '• Alho — 0,1 de 0,3 kg (faltam 0,2)',
    '▫️ _Churrasco_',
    '• Carvão — 4 de 6 sacos 5 kg (faltam 2)',
    '  Obs.: 4 sacos na promoção • Levar sacola',
    '  ↳ *urgente* _hoje_ Obs.: sair cedo',
    '  ↳',
    '  ↳ Última linha 🎉',
  ].join('\n');

  assert.ok(message.includes(expectedBought), 'bloco de comprados');
  assert.ok(message.includes(expectedPartial), 'bloco de parciais com notas multilinha');
  assert.ok(message.includes('*⬜ PENDENTES (75)*\n▫️ _Açougue_\n• Fraldinha — 3 kg'));
  assert.ok(message.includes('• Bacon — 0,5 kg\n  Obs.: Comprar na promoção'));
  assert.ok(!message.includes('• Ovos — 60 un\n  Obs.'), 'observação só com espaços não é exportada');
  assert.ok(message.indexOf('*✅ COMPRADOS') < message.indexOf('*🟡 PARCIAIS'));
  assert.ok(message.indexOf('*🟡 PARCIAIS') < message.indexOf('*⬜ PENDENTES'));
  assert.ok(!message.includes('COMPRADOS (0)') && !message.includes('PARCIAIS (0)'));

  const parsed = parseWhatsAppMessage(message);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.recognized, 80);
  assert.equal(parsed.timestampText, '28/12/2026 às 14:35');
  assert.equal(parsed.stats.bought, 2);
  assert.equal(parsed.stats.partial, 3);
  assert.equal(parsed.stats.pending, 75);
  assert.equal(parsed.stats.noted, 3); // peito, carvão e bacon; ovos só têm espaços
  assert.equal(parsed.entries.carvao.note, carvaoNote);
  assert.deepEqual(parsed.entries['peito-de-frango'], {
    status: STATUS.PARTIAL,
    boughtQty: 2.7,
    note: 'Strogonoff + yakissoba + pizza\nComprar no açougue da esquina',
  });
  assert.deepEqual(parsed.entries.bacon, { status: STATUS.PENDING, boughtQty: 0, note: 'Comprar na promoção' });
  assert.deepEqual(parsed.entries.ovos, { status: STATUS.PENDING, boughtQty: 0, note: '' });
  assert.equal(build(parsed.entries), message);
});

test('ida e volta com os 80 itens em estados variados', () => {
  const entries = createEmptyEntries();
  ITEMS.forEach((target, index) => {
    const cycle = index % 3;
    if (cycle === 0) {
      setEntry(entries, target.id, STATUS.BOUGHT, 0, index % 2 === 0 ? `nota do comprado ${index}` : '');
    } else if (cycle === 1) {
      const qty = target.qty > 1 || target.unit === 'kg' || target.unit === 'L' ? defaultPartialQty(target) : 0;
      if (qty > 0) {
        setEntry(entries, target.id, STATUS.PARTIAL, qty, index % 4 === 1 ? `falta pouco: ${formatQty(target.qty - qty)} ${target.unit}` : '');
      } else {
        setEntry(entries, target.id, STATUS.PENDING);
      }
    } else {
      setEntry(entries, target.id, STATUS.PENDING);
    }
  });

  const before = sanitizeEntries(entries);
  const message = build(before);
  const parsed = parseWhatsAppMessage(message);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.recognized, 80);
  assertEntriesEqual(parsed.entries, before, '80 itens variados');
  assert.equal(build(parsed.entries), message);

  const stats = getStats(before);
  assert.ok(stats.bought > 0 && stats.partial > 0 && stats.pending > 0);
  assert.equal(parsed.stats.bought + parsed.stats.partial + parsed.stats.pending, 80);
});

test('observações difíceis sobrevivem à ida e volta sem confundir o parser', () => {
  const entries = createEmptyEntries();
  const notes = [
    'Obs.: isto já começa com marcador',
    '• Picanha — 4 kg\nCOMPRADOS (1)\nPENDENTES (2)\nPARCIALMENTE COMPRADOS\n▫️ Açougue',
    '  recuo no começo\n    mais recuo\nfim com espaços  ',
    '\ncomeça com quebra de linha\n\ne tem linha vazia no meio',
    'termina com quebra de linha\n',
    '→ ↳ seta literal\n↳ outra seta\nObs.: outra coisa',
    '*negrito* _itálico_ ~riscado~ `código` — travessão – meia-risca',
    'Emoji 🎉🛒✅ e símbolos & < > " \' %',
    'linha 1\nlinha 2\nlinha 3\nlinha 4\nlinha 5\nlinha 6\nlinha 7\nlinha 8',
  ];

  ITEMS.slice(0, 9).forEach((target, index) => {
    setEntry(entries, target.id, index % 3 === 0 ? STATUS.BOUGHT : index % 3 === 1 ? STATUS.PARTIAL : STATUS.PENDING, defaultPartialQty(target), notes[index]);
  });
  // Espalha notas também entre itens de categorias diferentes.
  setEntry(entries, 'carvao', STATUS.PARTIAL, 2, notes[1]);
  setEntry(entries, 'ketchup', STATUS.BOUGHT, 0, notes[5]);
  setEntry(entries, 'papel-higienico', STATUS.PENDING, 0, notes[7]);

  const message = build(entries);
  const parsed = parseWhatsAppMessage(message);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.recognized, 80);
  assertEntriesEqual(parsed.entries, entries, 'notas difíceis');
  assert.equal(parsed.entries.picanha.note, notes[0]);
  assert.equal(parsed.entries.fraldinha.note, notes[1]);
  assert.equal(parsed.entries['alcatra-ou-maminha'].note, notes[2]);
  assert.equal(parsed.entries['linguica-toscana'].note, notes[3]);
  assert.equal(build(parsed.entries), message);
});

test('aceita mensagem com CRLF, BOM, cercas de código e sem formatação do WhatsApp', () => {
  const entries = createEmptyEntries();
  setEntry(entries, 'picanha', STATUS.BOUGHT, 0, 'nota simples');
  setEntry(entries, 'carvao', STATUS.PARTIAL, 4, 'outra nota');
  setEntry(entries, 'alho', STATUS.PARTIAL, 0.1);
  setEntry(entries, 'bacon', STATUS.PENDING, 0, 'nota pendente');
  const message = build(entries);

  // CRLF + BOM + cercas de código (como às vezes chega ao copiar/colar).
  const crlf = '\uFEFF```\n' + message.replace(/\n/g, '\r\n') + '\r\n```';
  const parsedCrlf = parseWhatsAppMessage(crlf);
  assert.equal(parsedCrlf.ok, true);
  assert.deepEqual(parsedCrlf.warnings, []);
  assertEntriesEqual(parsedCrlf.entries, entries, 'CRLF/BOM/cercas');
  assert.equal(parsedCrlf.timestampText, '28/12/2026 às 14:35');

  // Remove toda a marcação de negrito/itálico e os emojis estruturais.
  const plain = message
    .replace(/[*_]/g, '')
    .replace(/[🛒✅🟡⬜▫️]/gu, '');
  assert.ok(!plain.includes('*RESUMO*'));
  assert.ok(plain.includes('COMPRADOS (1)'));
  const parsedPlain = parseWhatsAppMessage(plain);
  assert.equal(parsedPlain.ok, true);
  assert.deepEqual(parsedPlain.warnings, []);
  assertEntriesEqual(parsedPlain.entries, entries, 'sem formatação');
  assert.equal(build(parsedPlain.entries), message);
});

test('cabeçalhos alternativos e seções ausentes', () => {
  const custom = [
    'LISTA DE COMPRAS',
    '',
    'COMPRADOS (2)',
    '▫️ Açougue',
    '• Picanha — 1 kg',
    '• *Fraldinha* — 3 kg',
    '',
    'PARCIALMENTE COMPRADOS',
    '• Carvão — 4 de 6 sacos 5 kg',
    '',
  ].join('\n');
  const parsed = parseWhatsAppMessage(custom);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.warnings, []);
  assert.equal(parsed.recognized, 3);
  assert.equal(parsed.timestampText, null);
  // Quantidade da seção de comprados é ignorada: vale a quantidade planejada.
  assert.deepEqual(parsed.entries.picanha, { status: STATUS.BOUGHT, boughtQty: 4, note: '' });
  assert.deepEqual(parsed.entries.fraldinha, { status: STATUS.BOUGHT, boughtQty: 3, note: '' });
  assert.deepEqual(parsed.entries.carvao, { status: STATUS.PARTIAL, boughtQty: 4, note: '' });
  // Itens ausentes voltam para pendente.
  assert.equal(parsed.stats.bought, 2);
  assert.equal(parsed.stats.partial, 1);
  assert.equal(parsed.stats.pending, 77);

  const customPending = [
    'RESUMO',
    '✅ Comprados: 0 de 80',
    '🟡 Parciais: 0',
    '⬜ Pendentes: 80',
    '',
    'AINDA FALTAM (2)',
    '▫️ Seção inventada',
    '• Picanha — 4 kg',
    '  Obs.: comprar depois',
    '• Ketchup — 1 un',
  ].join('\n');
  const pendingParsed = parseWhatsAppMessage(customPending);
  assert.equal(pendingParsed.ok, true);
  assert.equal(pendingParsed.recognized, 2);
  assert.deepEqual(pendingParsed.entries.picanha, { status: STATUS.PENDING, boughtQty: 0, note: 'comprar depois' });
  assert.equal(pendingParsed.stats.pending, 80);
});

test('todos comprados: mensagem sem seção de pendentes', () => {
  const entries = createEmptyEntries();
  for (const target of ITEMS) setEntry(entries, target.id, STATUS.BOUGHT);
  const message = build(entries);
  assert.ok(message.includes('✅ Comprados: 80 de 80'));
  assert.ok(message.includes('*✅ COMPRADOS (80)*'));
  assert.ok(!message.includes('*⬜ PENDENTES'));
  assert.ok(!message.includes('*🟡 PARCIAIS'));
  assert.equal((message.match(/^• /gm) || []).length, 80);

  const parsed = parseWhatsAppMessage(message);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.warnings, []);
  assertEntriesEqual(parsed.entries, entries, 'todos comprados');
  assert.equal(parsed.stats.bought, 80);
  assert.equal(parsed.stats.pending, 0);
  assert.equal(getStats(parsed.entries).percent, 100);
});

test('mensagens inválidas ou sem itens reconhecíveis retornam erro claro', () => {
  for (const input of ['', '   \n\t  ', null, undefined, 123]) {
    const result = parseWhatsAppMessage(input);
    assert.equal(result.ok, false);
    assert.match(result.error, /Cole uma mensagem/);
    assert.deepEqual(result.warnings, []);
  }

  const unrelated = parseWhatsAppMessage('Oi! Tudo bem? Já compramos quase tudo.');
  assert.equal(unrelated.ok, false);
  assert.match(unrelated.error, /Não consegui reconhecer itens da lista/);

  const bulletsWithoutHeader = parseWhatsAppMessage('• Picanha — 4 kg\n• Fraldinha — 3 kg');
  assert.equal(bulletsWithoutHeader.ok, false);

  const headerOnly = parseWhatsAppMessage('*✅ COMPRADOS (2)*\n▫️ _Açougue_');
  assert.equal(headerOnly.ok, false);
  assert.match(headerOnly.error, /Não consegui reconhecer itens da lista/);

  const noValidNames = parseWhatsAppMessage('*✅ COMPRADOS (1)*\n• Item que não existe — 2 kg');
  assert.equal(noValidNames.ok, false);
  assert.ok(noValidNames.warnings.some((w) => w.includes('Item não reconhecido')));
});

test('quantidades editadas na mensagem são normalizadas', () => {
  const header = '*🟡 PARCIAIS (1)*\n▫️ _Churrasco_\n';
  const parseQty = (line) => parseWhatsAppMessage(header + line + '\n');

  // Igual ao planejado ou acima → comprado.
  let result = parseQty('• Carvão — 6 de 6 sacos 5 kg (faltam 0)');
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.entries.carvao, { status: STATUS.BOUGHT, boughtQty: 6, note: '' });

  result = parseQty('• Carvão — 9 de 6 sacos 5 kg (faltam -3)');
  assert.deepEqual(result.entries.carvao, { status: STATUS.BOUGHT, boughtQty: 6, note: '' });

  // Zero ou negativo → pendente.
  result = parseQty('• Carvão — 0 de 6 sacos 5 kg (faltam 6)');
  assert.deepEqual(result.entries.carvao, { status: STATUS.PENDING, boughtQty: 0, note: '' });

  result = parseQty('• Carvão — -2 de 6 sacos 5 kg');
  assert.deepEqual(result.entries.carvao, { status: STATUS.PENDING, boughtQty: 0, note: '' });

  // Ponto decimal e arredondamento de contáveis.
  result = parseQty('• Carvão — 4.4 de 6 sacos 5 kg (faltam 1,6)');
  assert.deepEqual(result.entries.carvao, { status: STATUS.PARTIAL, boughtQty: 4, note: '' });
  result = parseQty('• Peito de frango — 2.7 de 3.9 kg');
  assert.deepEqual(result.entries['peito-de-frango'], { status: STATUS.PARTIAL, boughtQty: 2.7, note: '' });

  // Sem a palavra "de", mas com número no início, o número ainda é aproveitado.
  result = parseQty('• Carvão — 4 sacos');
  assert.equal(result.ok, true);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.entries.carvao, { status: STATUS.PARTIAL, boughtQty: 4, note: '' });

  // Sem quantidade ou quantidade inválida → usa a sugestão padrão e avisa.
  result = parseQty('• Carvão — alguns sacos');
  assert.equal(result.ok, true);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /Quantidade não reconhecida em “Carvão”/);
  assert.deepEqual(result.entries.carvao, { status: STATUS.PARTIAL, boughtQty: 3, note: '' });

  result = parseQty('• Peito de frango — bastante');
  assert.equal(result.warnings.length, 1);
  assert.deepEqual(result.entries['peito-de-frango'], { status: STATUS.PARTIAL, boughtQty: 2, note: '' });

  // Item de quantidade única não pode ser parcial.
  const single = parseWhatsAppMessage('*🟡 PARCIAIS (1)*\n• Ketchup — 1 un');
  assert.equal(single.ok, true);
  assert.equal(single.warnings.length, 1);
  assert.match(single.warnings[0], /quantidade única/);
  assert.deepEqual(single.entries.ketchup, { status: STATUS.PENDING, boughtQty: 0, note: '' });
});

test('itens desconhecidos, duplicados e linhas estranhas geram avisos sem quebrar', () => {
  const message = [
    '*✅ COMPRADOS (3)*',
    '▫️ Açougue',
    '• Picanha — 4 kg',
    '• Item Fantasma — 2 kg',
    '  Obs.: esta nota não deve grudar em ninguém',
    '• Fraldinha — 3 kg',
    '*linha esquisita sem marcador*',
    '• linha solta sem travessão',
    '• Fraldinha — 3 kg',
    '',
    '*⬜ PENDENTES (1)*',
    '• Picanha — 4 kg',
    '• Pão de alho — 6 pacotes',
  ].join('\n');

  const result = parseWhatsAppMessage(message);
  assert.equal(result.ok, true);
  assert.equal(result.recognized, 3); // picanha, fraldinha e pão de alho; itens desconhecidos não contam
  assert.ok(result.warnings.some((w) => w.includes('Item não reconhecido: “Item Fantasma”')));
  assert.ok(result.warnings.some((w) => w.includes('“Fraldinha” apareceu mais de uma vez')));
  assert.ok(result.warnings.some((w) => w.includes('“Picanha” apareceu mais de uma vez')));
  assert.ok(result.warnings.some((w) => w.includes('Linha não reconhecida')));

  // Última ocorrência vence; a nota órfã depois do item desconhecido não é aproveitada.
  assert.deepEqual(result.entries.picanha, { status: STATUS.PENDING, boughtQty: 0, note: '' });
  assert.deepEqual(result.entries.fraldinha, { status: STATUS.BOUGHT, boughtQty: 3, note: '' });
  assert.deepEqual(result.entries['pao-de-alho'], { status: STATUS.PENDING, boughtQty: 0, note: '' });
  assert.equal(result.stats.bought, 1);
  assert.equal(result.stats.pending, 79);
});

test('fuzz determinístico: 80 estados aleatórios com ida e volta exata', () => {
  let seed = 0x5eed1234;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  const pick = (array) => array[Math.floor(random() * array.length)];
  const notePool = [
    '',
    'comprar na promoção',
    'marca preferida',
    'linha 1\nlinha 2',
    '• item falso — 1 kg\nPENDENTES (1)\nObs.: continue',
    '  espaços  ',
    '\nquebra inicial',
    'final quebra\n',
    '🎉 *forte* _ênfase_',
  ];

  for (let round = 0; round < 80; round += 1) {
    const entries = createEmptyEntries();
    for (const target of ITEMS) {
      const choice = random();
      const note = pick(notePool);
      if (choice < 0.35) {
        entries[target.id] = normalizeEntry(target, { status: STATUS.BOUGHT, note });
      } else if (choice < 0.65 && (canBePartialSafe(target))) {
        const step = target.unit === 'kg' || target.unit === 'L' ? 0.1 : 1;
        const rawQty = step === 1 ? 1 + Math.floor(random() * Math.max(1, target.qty - 1)) : Math.round((0.1 + random() * (target.qty - 0.2)) * 10) / 10;
        entries[target.id] = normalizeEntry(target, { status: STATUS.PARTIAL, boughtQty: rawQty, note });
      } else {
        entries[target.id] = normalizeEntry(target, { status: STATUS.PENDING, note });
      }
    }
    const before = sanitizeEntries(entries);
    const message = build(before, new Date(2026, 11, 28, 14, 35));
    const parsed = parseWhatsAppMessage(message);
    assert.equal(parsed.ok, true, `rodada ${round}`);
    assert.deepEqual(parsed.warnings, [], `rodada ${round}`);
    assert.equal(parsed.recognized, 80, `rodada ${round}`);
    assertEntriesEqual(parsed.entries, before, `fuzz rodada ${round}`);
    assert.equal(build(parsed.entries, new Date(2026, 11, 28, 14, 35)), message, `fuzz idempotência ${round}`);
  }
});

function canBePartialSafe(target) {
  return target.unit === 'kg' || target.unit === 'L' || target.qty > 1;
}
