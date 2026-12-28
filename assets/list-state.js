import { ITEMS } from './list-data.js';

export const STATUS = Object.freeze({
  PENDING: 'pending',
  PARTIAL: 'partial',
  BOUGHT: 'bought',
});

export const STATUS_LABELS = Object.freeze({
  [STATUS.PENDING]: 'Pendente',
  [STATUS.PARTIAL]: 'Parcial',
  [STATUS.BOUGHT]: 'Comprado',
});

export const NOTE_MAX_LENGTH = 500;

const FRACTIONAL_UNITS = new Set(['kg', 'L']);

/** Arredonda para no máximo duas casas decimais, sem lixo de ponto flutuante. */
export function roundQty(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round((Number(value) + Number.EPSILON) * factor) / factor;
}

export function allowsFraction(item) {
  return FRACTIONAL_UNITS.has(item.unit);
}

/** Itens de quantidade única (ex.: 1 un) não têm estado "parcial". */
export function canBePartial(item) {
  return allowsFraction(item) || item.qty > 1;
}

/** Incremento dos botões +/−. */
export function stepFor(item) {
  if (!allowsFraction(item)) return 1;
  if (item.qty < 1) return 0.1;
  return Number.isInteger(item.qty * 2) ? 0.5 : 0.1;
}

/** Quantidade inicial sugerida ao escolher "Parcial" (metade, alinhada ao passo). */
export function defaultPartialQty(item) {
  if (!canBePartial(item)) return 0;
  const step = stepFor(item);
  // Arredonda a razão antes do Math.round para evitar erros de ponto flutuante
  // (ex.: 0,3 / 2 / 0,1 = 1,4999999999999998 deve virar 2 passos, não 1).
  const halfSteps = Math.round(roundQty(item.qty / 2 / step, 6));
  let qty = roundQty(halfSteps * step);
  if (qty <= 0) qty = roundQty(step);
  if (qty >= item.qty) qty = roundQty(item.qty - step);
  return clampQty(item, qty);
}

/** Limita a quantidade entre 0 e o planejado; unidades contáveis viram inteiros. */
export function clampQty(item, value) {
  let qty = Number(value);
  if (!Number.isFinite(qty)) return 0;
  if (!allowsFraction(item)) qty = Math.round(qty);
  qty = roundQty(qty);
  return Math.min(item.qty, Math.max(0, qty));
}

/**
 * Lê quantidades digitadas em português ou com ponto decimal.
 * Ex.: "2,5" → 2.5 · "0.3" → 0.3 · "1.000" → 1000 · "abc" → NaN
 */
export function parseQtyInput(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  let text = String(raw ?? '').trim().replace(/\s+/g, '');
  if (!text) return NaN;
  if (!/^[+-]?[\d.,]+$/.test(text)) return NaN;

  const hasComma = text.includes(',');
  const hasDot = text.includes('.');
  if (hasComma && hasDot) {
    const decimal = text.lastIndexOf(',') > text.lastIndexOf('.') ? ',' : '.';
    const thousands = decimal === ',' ? '.' : ',';
    text = text.split(thousands).join('').replace(decimal, '.');
  } else if (hasComma) {
    text = text.replace(',', '.');
  } else if (hasDot && (text.match(/\./g) || []).length > 1) {
    text = text.replace(/\./g, '');
  }

  const value = Number(text);
  return Number.isFinite(value) ? value : NaN;
}

export function createEmptyEntry() {
  return { status: STATUS.PENDING, boughtQty: 0, note: '' };
}

export function createEmptyEntries() {
  return Object.fromEntries(ITEMS.map((item) => [item.id, createEmptyEntry()]));
}

/** Garante que uma entrada (vinda do armazenamento ou de uma importação) respeite as regras. */
export function normalizeEntry(item, raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const note = typeof source.note === 'string' ? source.note.slice(0, NOTE_MAX_LENGTH) : '';
  const status = Object.values(STATUS).includes(source.status) ? source.status : STATUS.PENDING;

  if (status === STATUS.BOUGHT) {
    return { status: STATUS.BOUGHT, boughtQty: item.qty, note };
  }

  if (status === STATUS.PARTIAL && canBePartial(item)) {
    const qty = clampQty(item, source.boughtQty);
    if (qty <= 0) return { status: STATUS.PENDING, boughtQty: 0, note };
    if (qty >= item.qty) return { status: STATUS.BOUGHT, boughtQty: item.qty, note };
    return { status: STATUS.PARTIAL, boughtQty: qty, note };
  }

  return { status: STATUS.PENDING, boughtQty: 0, note };
}

/** Normaliza um mapa de entradas, sempre devolvendo todos os itens da lista. */
export function sanitizeEntries(rawEntries) {
  const source = rawEntries && typeof rawEntries === 'object' ? rawEntries : {};
  return Object.fromEntries(
    ITEMS.map((item) => [item.id, normalizeEntry(item, source[item.id])]),
  );
}

/** Aplica uma situação ao item, mantendo a observação e ajustando a quantidade. */
export function withStatus(item, entry, status) {
  const current = normalizeEntry(item, entry);

  if (status === STATUS.BOUGHT) {
    return { ...current, status: STATUS.BOUGHT, boughtQty: item.qty };
  }

  if (status === STATUS.PARTIAL) {
    if (!canBePartial(item)) return current;
    const qty =
      current.status === STATUS.PARTIAL && current.boughtQty > 0 && current.boughtQty < item.qty
        ? current.boughtQty
        : defaultPartialQty(item);
    return { ...current, status: STATUS.PARTIAL, boughtQty: qty };
  }

  return { ...current, status: STATUS.PENDING, boughtQty: 0 };
}

/**
 * Define a quantidade comprada. A situação é derivada dela:
 * 0 → pendente · entre 0 e o planejado → parcial · planejado → comprado.
 */
export function withBoughtQty(item, entry, value) {
  const current = normalizeEntry(item, entry);
  const qty = clampQty(item, value);
  if (qty <= 0) return { ...current, status: STATUS.PENDING, boughtQty: 0 };
  if (qty >= item.qty) return { ...current, status: STATUS.BOUGHT, boughtQty: item.qty };
  return { ...current, status: STATUS.PARTIAL, boughtQty: qty };
}

/** Soma (direction = 1) ou subtrai (direction = -1) um passo da quantidade comprada. */
export function adjustBoughtQty(item, entry, direction) {
  const current = normalizeEntry(item, entry);
  if (current.status === STATUS.PENDING && direction < 0) return current;
  const base = current.status === STATUS.PENDING ? 0 : current.boughtQty;
  const next = roundQty(base + direction * stepFor(item));
  return withBoughtQty(item, current, next);
}

export function withNote(entry, note) {
  const current = entry && typeof entry === 'object' ? entry : createEmptyEntry();
  return { ...current, note: String(note ?? '').slice(0, NOTE_MAX_LENGTH) };
}

/** Estatísticas gerais. O progresso (%) pondera os parciais pela quantidade comprada. */
export function getStats(entries) {
  let bought = 0;
  let partial = 0;
  let pending = 0;
  let noted = 0;
  let progressUnits = 0;

  for (const item of ITEMS) {
    const entry = normalizeEntry(item, entries?.[item.id]);
    if (entry.status === STATUS.BOUGHT) {
      bought += 1;
      progressUnits += 1;
    } else if (entry.status === STATUS.PARTIAL) {
      partial += 1;
      progressUnits += item.qty > 0 ? entry.boughtQty / item.qty : 0;
    } else {
      pending += 1;
    }
    if (entry.note.trim()) noted += 1;
  }

  const total = ITEMS.length;
  const progress = total > 0 ? Math.min(1, Math.max(0, progressUnits / total)) : 0;
  let percent = Math.round(progress * 100);
  if (progress >= 1) percent = 100;
  else if (percent >= 100) percent = 99;
  return {
    total,
    bought,
    partial,
    pending,
    noted,
    progress,
    percent,
  };
}

/** Quantidade que ainda falta comprar de um item. */
export function remainingQty(item, entry) {
  const current = normalizeEntry(item, entry);
  if (current.status === STATUS.PENDING) return item.qty;
  return roundQty(Math.max(0, item.qty - current.boughtQty));
}
