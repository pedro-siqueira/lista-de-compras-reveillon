import { CATEGORIES, ITEMS, LIST_META } from './list-data.js';
import {
  STATUS,
  canBePartial,
  createEmptyEntries,
  defaultPartialQty,
  getStats,
  normalizeEntry,
  parseQtyInput,
  roundQty,
  sanitizeEntries,
} from './list-state.js';

const QTY_FORMATTER = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

const NOTE_START_RE = /^\s*(?:obs\.?|observa[cç][aã]o)\s*:\s?(.*)$/i;
const NOTE_CONTINUATION_RE = /^\s*↳\s?(.*)$/;

const SECTION_LABELS = Object.freeze({
  [STATUS.BOUGHT]: '✅ COMPRADOS',
  [STATUS.PARTIAL]: '🟡 PARCIAIS',
  [STATUS.PENDING]: '⬜ PENDENTES',
});

/** Formata quantidades no padrão brasileiro, com até duas casas decimais. */
export function formatQty(value) {
  const number = roundQty(Number(value));
  return QTY_FORMATTER.format(Number.isFinite(number) ? number : 0);
}

export function formatPlannedQty(item) {
  return `${formatQty(item.qty)} ${item.unit}`;
}

/** Resumo curto usado nos cartões e no diálogo de exportação. */
export function formatEntryQty(item, entry) {
  const safe = entry || { status: STATUS.PENDING, boughtQty: 0 };
  if (safe.status === STATUS.BOUGHT) return formatPlannedQty(item);
  if (safe.status === STATUS.PARTIAL) {
    return `${formatQty(safe.boughtQty)} de ${formatQty(item.qty)} ${item.unit}`;
  }
  return formatPlannedQty(item);
}

export function formatDateTime(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} às ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function normalizeKey(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stripMarkup(text) {
  return String(text ?? '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
}

function noteLines(note) {
  const lines = String(note).replace(/\r\n?/g, '\n').split('\n');
  return lines.map((line, index) => {
    if (index === 0) return line ? `  Obs.: ${line}` : '  Obs.:';
    return line ? `  ↳ ${line}` : '  ↳';
  });
}

function itemSummaryLine(item, entry) {
  if (entry.status === STATUS.PARTIAL) {
    const remaining = roundQty(Math.max(0, item.qty - entry.boughtQty));
    return `• ${item.name} — ${formatQty(entry.boughtQty)} de ${formatQty(item.qty)} ${item.unit} (faltam ${formatQty(remaining)})`;
  }
  return `• ${item.name} — ${formatQty(item.qty)} ${item.unit}`;
}

/**
 * Monta a mensagem de texto (pronta para o WhatsApp) com o estado completo da lista.
 * O mesmo texto é aceito por parseWhatsAppMessage.
 */
export function buildWhatsAppMessage(entries, now = new Date()) {
  const clean = sanitizeEntries(entries);
  const stats = getStats(clean);
  const lines = [
    `🛒 *LISTA DE COMPRAS — ${LIST_META.title.toUpperCase()}*`,
    `_${LIST_META.people} pessoas · ${stats.total} itens_`,
    `_Atualizada em ${formatDateTime(now)}_`,
    '',
    '*RESUMO*',
    `✅ Comprados: ${stats.bought} de ${stats.total}`,
    `🟡 Parciais: ${stats.partial}`,
    `⬜ Pendentes: ${stats.pending}`,
  ];

  for (const status of [STATUS.BOUGHT, STATUS.PARTIAL, STATUS.PENDING]) {
    const groups = CATEGORIES.map((category) => ({
      category,
      items: ITEMS.filter(
        (item) => item.sectionId === category.id && clean[item.id].status === status,
      ),
    })).filter((group) => group.items.length > 0);

    if (groups.length === 0) continue;

    const count = groups.reduce((sum, group) => sum + group.items.length, 0);
    lines.push('', `*${SECTION_LABELS[status]} (${count})*`);

    for (const group of groups) {
      lines.push(`▫️ _${group.category.name}_`);
      for (const item of group.items) {
        const entry = clean[item.id];
        lines.push(itemSummaryLine(item, entry));
        if (entry.note.trim()) lines.push(...noteLines(entry.note));
      }
    }
  }

  return lines.join('\n');
}

/** Detecta um cabeçalho de seção, com ou sem a formatação do WhatsApp. */
function detectSection(line) {
  const raw = String(line).trim();
  if (!raw || raw.startsWith('```')) return null;

  let text = raw.replace(/^[*_~`\s]+|[*_~`\s]+$/g, '');
  text = text.replace(/^[^\p{L}]+/u, '');
  text = text.replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
  const key = normalizeKey(text);

  if (/^comprados(?: \(\d+(?: itens?)?\))?$/.test(key)) return STATUS.BOUGHT;
  if (/^(?:parciais|parcialmente comprados)(?: \(\d+(?: itens?)?\))?$/.test(key)) {
    return STATUS.PARTIAL;
  }
  if (/^(?:(?:ainda )?faltam|pendentes)(?: \(\d+(?: itens?)?\))?$/.test(key)) {
    return STATUS.PENDING;
  }
  return null;
}

function parseItemLine(line) {
  const match = String(line).match(/^\s*[•▪●◦*\-–—]\s+(.+?)\s+(?:—|–|-)\s+(.+?)\s*$/);
  if (!match) return null;
  return { name: match[1].trim(), detail: match[2].trim() };
}

const ITEM_BY_KEY = new Map(ITEMS.map((item) => [normalizeKey(item.name), item]));

function findItem(rawName) {
  const candidates = [rawName, stripMarkup(rawName), rawName.replace(/^[*_~`]+|[*_~`]+$/g, '')];
  for (const candidate of candidates) {
    const item = ITEM_BY_KEY.get(normalizeKey(candidate));
    if (item) return item;
  }
  return null;
}

function detectTimestamp(line) {
  const clean = normalizeKey(stripMarkup(line));
  const match = clean.match(/atualizada em (\d{1,2}\/\d{1,2}\/\d{2,4})(?: as (\d{1,2}:\d{2}))?/);
  if (!match) return null;
  return match[2] ? `${match[1]} às ${match[2]}` : match[1];
}

/**
 * Lê uma mensagem gerada por buildWhatsAppMessage e devolve o estado completo.
 * Itens ausentes na mensagem voltam para "pendente". Nunca altera o estado atual.
 */
export function parseWhatsAppMessage(text) {
  const warnings = [];
  const emptyError = 'Cole uma mensagem para analisar.';
  if (typeof text !== 'string' || !text.trim()) {
    return { ok: false, error: emptyError, warnings };
  }

  const rawLines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const drafts = new Map();
  const seen = new Set();
  let section = null;
  let current = null;
  let timestampText = null;
  let foundAnySection = false;

  const finishCurrent = () => {
    if (!current) return;
    const draft = current;
    current = null;

    const note = draft.noteLines.join('\n');
    let entry;

    if (draft.section === STATUS.BOUGHT) {
      entry = normalizeEntry(draft.item, { status: STATUS.BOUGHT, boughtQty: draft.item.qty, note });
    } else if (draft.section === STATUS.PARTIAL) {
      if (!canBePartial(draft.item)) {
        warnings.push(
          `“${draft.item.name}” é um item de quantidade única e não pode ser parcial; ficou pendente.`,
        );
        entry = normalizeEntry(draft.item, { status: STATUS.PENDING, note });
      } else if (!draft.hasQty) {
        const fallbackQty = defaultPartialQty(draft.item);
        warnings.push(
          `Quantidade não reconhecida em “${draft.item.name}”; usei ${formatQty(fallbackQty)} ${draft.item.unit}.`,
        );
        entry = normalizeEntry(draft.item, {
          status: STATUS.PARTIAL,
          boughtQty: fallbackQty,
          note,
        });
      } else {
        entry = normalizeEntry(draft.item, {
          status: STATUS.PARTIAL,
          boughtQty: draft.qty,
          note,
        });
      }
    } else {
      entry = normalizeEntry(draft.item, { status: STATUS.PENDING, note });
    }

    drafts.set(draft.item.id, entry);
  };

  for (let index = 0; index < rawLines.length; index += 1) {
    const raw = rawLines[index];
    if (!raw.trim()) continue;

    if (!timestampText) {
      const timestamp = detectTimestamp(raw);
      if (timestamp) timestampText = timestamp;
    }

    const noteStart = raw.match(NOTE_START_RE);
    if (noteStart) {
      if (current) {
        current.noteLines.push(noteStart[1]);
        current.hasNote = true;
      }
      continue;
    }

    const noteContinuation = raw.match(NOTE_CONTINUATION_RE);
    if (noteContinuation) {
      if (current) {
        current.noteLines.push(noteContinuation[1]);
        current.hasNote = true;
      }
      continue;
    }

    if (/^\s*```/.test(raw)) continue;

    const nextSection = detectSection(raw);
    if (nextSection) {
      finishCurrent();
      section = nextSection;
      foundAnySection = true;
      continue;
    }

    if (!section) continue;

    const parsedItem = parseItemLine(raw);
    if (parsedItem) {
      finishCurrent();

      const item = findItem(parsedItem.name);
      if (!item) {
        warnings.push(`Item não reconhecido: “${parsedItem.name}” (linha ${index + 1}).`);
        continue;
      }

      if (seen.has(item.id)) {
        warnings.push(`“${item.name}” apareceu mais de uma vez; considerei a última ocorrência.`);
      }
      seen.add(item.id);

      const draft = {
        item,
        section,
        qty: null,
        hasQty: false,
        noteLines: [],
        hasNote: false,
      };

      if (section === STATUS.PARTIAL) {
        const qtyMatch = parsedItem.detail.match(/^\s*([+-]?[\d.,]+)\s+de\b/i) ||
          parsedItem.detail.match(/^\s*([+-]?[\d.,]+)\b/);
        if (qtyMatch) {
          const qty = parseQtyInput(qtyMatch[1]);
          if (Number.isFinite(qty)) {
            draft.qty = qty;
            draft.hasQty = true;
          }
        }
      }

      current = draft;
      continue;
    }

    const trimmed = raw.trim();
    if (/^[•▪●◦]\s*/.test(trimmed)) {
      const preview = trimmed.length > 70 ? `${trimmed.slice(0, 67)}...` : trimmed;
      warnings.push(`Linha não reconhecida (${index + 1}): “${preview}”.`);
    }

    // Linhas comuns dentro de uma seção são títulos de categoria (ex.: "▫️ Açougue").
    finishCurrent();
  }

  finishCurrent();

  if (!foundAnySection || seen.size === 0) {
    return {
      ok: false,
      error:
        'Não consegui reconhecer itens da lista nessa mensagem. Cole o texto completo exportado pelo botão “Exportar p/ WhatsApp”.',
      warnings,
    };
  }

  const entries = createEmptyEntries();
  for (const [id, entry] of drafts) entries[id] = entry;

  return {
    ok: true,
    entries,
    stats: getStats(entries),
    warnings,
    timestampText,
    recognized: seen.size,
  };
}
