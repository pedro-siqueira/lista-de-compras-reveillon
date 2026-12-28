import { CATEGORIES, ITEMS } from './list-data.js';
import {
  NOTE_MAX_LENGTH,
  STATUS,
  adjustBoughtQty,
  canBePartial,
  clampQty,
  createEmptyEntries,
  getStats,
  parseQtyInput,
  remainingQty,
  sanitizeEntries,
  withBoughtQty,
  withNote,
  withStatus,
} from './list-state.js';
import {
  buildWhatsAppMessage,
  formatDateTime,
  formatEntryQty,
  formatQty,
  normalizeKey,
  parseWhatsAppMessage,
} from './whatsapp.js';

const STORAGE_KEY = 'lista-compras-reveillon:v1';
const STORAGE_VERSION = 1;
const RING_CIRCUMFERENCE = 2 * Math.PI * 50;
const QTY_SYNC_DELAY = 420;

const ITEM_BY_ID = new Map(ITEMS.map((item) => [item.id, item]));
const CATEGORY_BY_ID = new Map(CATEGORIES.map((category) => [category.id, category]));
const ITEMS_BY_CATEGORY = new Map(
  CATEGORIES.map((category) => [category.id, ITEMS.filter((item) => item.sectionId === category.id)]),
);
const STATUS_VALUES = new Set(Object.values(STATUS));
const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)');

const ui = {
  query: '',
  status: 'all',
  category: 'all',
  expanded: new Set(),
  collapsed: new Set(),
};

let state = { entries: createEmptyEntries(), savedAt: null };
let storageOk = true;
let loadWarning = '';
let loadWarningIsError = false;
let pendingImport = null;
let saveIndicatorTimer = null;
let deferredSync = null;
let enterCommitId = null;
let storageErrorToastShown = false;

const $ = (id) => document.getElementById(id);

const dom = {
  saveState: $('save-state'),
  saveText: $('save-state-text'),
  heroBought: $('hero-bought'),
  heroTotal: $('hero-total'),
  heroBoughtLegend: $('hero-bought-legend'),
  heroPartial: $('hero-partial'),
  heroPending: $('hero-pending'),
  heroPercent: $('hero-percent'),
  progressRing: $('progress-ring'),
  ringFill: $('ring-fill'),
  progressHint: $('progress-hint'),
  searchInput: $('search-input'),
  searchClear: $('search-clear'),
  statusFilter: $('status-filter'),
  categoryChips: $('category-chips'),
  resultsText: $('results-text'),
  clearFilters: $('clear-filters'),
  toggleCollapse: $('toggle-collapse'),
  toggleCollapseLabel: $('toggle-collapse-label'),
  shoppingList: $('shopping-list'),
  emptyState: $('empty-state'),
  emptyStateText: $('empty-state-text'),
  exportDialog: $('export-dialog'),
  exportText: $('export-text'),
  exportMeta: $('export-meta'),
  whatsappLink: $('whatsapp-link'),
  importDialog: $('import-dialog'),
  importInput: $('import-input'),
  importError: $('import-error'),
  importPreview: $('import-preview'),
  importPreviewSub: $('import-preview-sub'),
  importPreviewStats: $('import-preview-stats'),
  importWarnings: $('import-warnings'),
  analyzeImport: $('analyze-import'),
  applyImport: $('apply-import'),
  resetDialog: $('reset-dialog'),
  toastRegion: $('toast-region'),
  srAnnouncer: $('sr-announcer'),
};

/* --------------------------------------------------------------------------
   Utilidades
   -------------------------------------------------------------------------- */

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function escSel(value) {
  const text = String(value);
  if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(text);
  return text.replace(/["\\\]]/g, '\\$&');
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

function plural(count, singular, pluralForm) {
  return count === 1 ? singular : pluralForm;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClock(date) {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function scrollBehavior() {
  return REDUCED_MOTION.matches ? 'auto' : 'smooth';
}

/* --------------------------------------------------------------------------
   Armazenamento local
   -------------------------------------------------------------------------- */

function loadState() {
  let raw = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    storageOk = false;
    loadWarning = 'Não foi possível acessar o armazenamento deste navegador. A lista funciona nesta sessão, mas exporte para não perder os dados.';
    loadWarningIsError = true;
    state = { entries: createEmptyEntries(), savedAt: null };
    return;
  }

  if (!raw) {
    state = { entries: createEmptyEntries(), savedAt: null };
    return;
  }

  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object') {
      throw new Error('Formato inesperado');
    }
    state = {
      entries: sanitizeEntries(parsed.entries),
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : null,
    };
  } catch {
    state = { entries: createEmptyEntries(), savedAt: null };
    loadWarning = 'Não foi possível ler os dados salvos anteriormente. A lista foi iniciada do zero.';
    loadWarningIsError = false;
  }
}

function setSaveStatus(mode) {
  if (!dom.saveState) return;
  dom.saveState.classList.toggle('is-saving', mode === 'saving');
  dom.saveState.classList.toggle('is-error', mode === 'error');

  if (mode === 'error') {
    dom.saveText.textContent = 'Não foi possível salvar';
    dom.saveState.title = 'As alterações podem ser perdidas ao fechar a página. Exporte a lista para guardar uma cópia.';
    return;
  }

  if (mode === 'saving') {
    dom.saveText.textContent = 'Salvando…';
    dom.saveState.removeAttribute('title');
    return;
  }

  if (state.savedAt) {
    const date = new Date(state.savedAt);
    if (!Number.isNaN(date.getTime())) {
      dom.saveText.textContent = `Salvo às ${formatClock(date)}`;
      dom.saveState.title = `Último salvamento: ${formatDateTime(date)}`;
      return;
    }
  }

  dom.saveText.textContent = 'Salvamento automático';
  dom.saveState.removeAttribute('title');
}

function saveState() {
  state.savedAt = new Date().toISOString();
  const payload = JSON.stringify({
    version: STORAGE_VERSION,
    savedAt: state.savedAt,
    entries: state.entries,
  });

  try {
    window.localStorage.setItem(STORAGE_KEY, payload);
    storageOk = true;
    window.clearTimeout(saveIndicatorTimer);
    setSaveStatus('saving');
    saveIndicatorTimer = window.setTimeout(() => {
      setSaveStatus(storageOk ? 'saved' : 'error');
    }, 480);
  } catch {
    storageOk = false;
    window.clearTimeout(saveIndicatorTimer);
    setSaveStatus('error');
    if (!storageErrorToastShown) {
      storageErrorToastShown = true;
      showToast(
        'Não foi possível salvar neste navegador. Exporte a lista para não perder os dados.',
        'error',
        6000,
      );
    }
  }
}

/* --------------------------------------------------------------------------
   Toasts e anúncios para leitores de tela
   -------------------------------------------------------------------------- */

function showToast(message, type = 'success', duration = 3400) {
  const toast = document.createElement('div');
  toast.className = `toast${type === 'error' ? ' toast--error' : ''}`;
  toast.innerHTML = `${icon(type === 'error' ? 'alert' : 'check-circle')}<span>${escapeHtml(message)}</span>`;
  dom.toastRegion.appendChild(toast);

  while (dom.toastRegion.children.length > 3) {
    dom.toastRegion.firstElementChild?.remove();
  }

  window.setTimeout(() => {
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 240);
  }, duration);
}

let announceTimer = null;

function announce(message) {
  window.clearTimeout(announceTimer);
  dom.srAnnouncer.textContent = '';
  announceTimer = window.setTimeout(() => {
    dom.srAnnouncer.textContent = message;
  }, 40);
}

/* --------------------------------------------------------------------------
   Estatísticas e filtros
   -------------------------------------------------------------------------- */

function getCategoryStats(categoryId) {
  const items = ITEMS_BY_CATEGORY.get(categoryId) || [];
  let bought = 0;
  let partial = 0;
  let pending = 0;
  let progressUnits = 0;

  for (const item of items) {
    const entry = state.entries[item.id];
    if (entry.status === STATUS.BOUGHT) {
      bought += 1;
      progressUnits += 1;
    } else if (entry.status === STATUS.PARTIAL) {
      partial += 1;
      progressUnits += item.qty > 0 ? entry.boughtQty / item.qty : 0;
    } else {
      pending += 1;
    }
  }

  const total = items.length;
  const progress = total > 0 ? Math.min(1, Math.max(0, progressUnits / total)) : 0;
  let percent = Math.round(progress * 100);
  if (progress >= 1) percent = 100;
  else if (percent >= 100) percent = 99;

  return { total, bought, partial, pending, progress, percent };
}

function isFiltersActive() {
  return ui.query.trim() !== '' || ui.status !== 'all' || ui.category !== 'all';
}

function getFilteredItems() {
  const tokens = normalizeKey(ui.query).split(' ').filter(Boolean);
  const result = [];

  for (const item of ITEMS) {
    if (ui.category !== 'all' && item.sectionId !== ui.category) continue;
    const entry = state.entries[item.id];
    if (ui.status !== 'all' && entry.status !== ui.status) continue;

    if (tokens.length > 0) {
      const category = CATEGORY_BY_ID.get(item.sectionId);
      const haystack = normalizeKey(
        `${item.name} ${item.unit} ${item.planning} ${entry.note} ${category?.name ?? ''}`,
      );
      if (!tokens.every((token) => haystack.includes(token))) continue;
    }

    result.push(item);
  }

  return result;
}

function progressHint(stats) {
  if (stats.bought === stats.total) return 'Tudo comprado. Agora é só celebrar!';
  if (stats.progress <= 0) return 'Toque no círculo de um item para começar.';
  if (stats.partial > 0) return 'Itens parciais contam conforme a quantidade comprada.';
  if (stats.bought >= stats.total * 0.75) return 'Reta final: faltam poucos itens para fechar a lista.';
  return 'Cada item marcado é uma preocupação a menos.';
}

/* --------------------------------------------------------------------------
   Renderização
   -------------------------------------------------------------------------- */

function cancelDeferredSync() {
  if (!deferredSync) return;
  window.clearTimeout(deferredSync.timerId);
  deferredSync = null;
}

function captureFocusRestore(element, preferEnd = false) {
  if (!element || element === document.body || !(element instanceof Element)) return null;
  let selector = null;

  if (element.id) {
    selector = `#${escSel(element.id)}`;
  } else if (element.dataset?.action) {
    selector = `[data-action="${escSel(element.dataset.action)}"]`;
    for (const key of ['id', 'value', 'status', 'dir', 'category', 'dialog']) {
      if (element.dataset[key] !== undefined) {
        selector += `[data-${key}="${escSel(element.dataset[key])}"]`;
      }
    }
  }

  if (!selector) return null;

  let start = null;
  let end = null;
  const isTextField = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
  if (isTextField) {
    const length = element.value.length;
    if (preferEnd) {
      start = length;
      end = length;
    } else {
      start = element.selectionStart ?? length;
      end = element.selectionEnd ?? length;
    }
  }

  return { selector, start, end };
}

function restoreFocus(restore) {
  if (!restore) return;
  let target = null;
  try {
    target = document.querySelector(restore.selector);
  } catch {
    target = null;
  }
  if (!target) return;
  target.focus({ preventScroll: true });
  if (
    restore.start !== null &&
    restore.end !== null &&
    (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
  ) {
    const max = target.value.length;
    const start = Math.min(restore.start, max);
    const end = Math.min(restore.end, max);
    try {
      target.setSelectionRange(start, end);
    } catch {
      // Alguns tipos de input não aceitam seleção; focar já resolve.
    }
  }
}

function flushDeferredSync(preferEnd = false) {
  if (!deferredSync) return;
  cancelDeferredSync();
  const restore = captureFocusRestore(document.activeElement, preferEnd);
  renderAll();
  if (restore) restoreFocus(restore);
}

function scheduleDeferredSync() {
  cancelDeferredSync();
  deferredSync = {
    timerId: window.setTimeout(() => {
      deferredSync = null;
      const restore = captureFocusRestore(document.activeElement, false);
      renderAll();
      if (restore) restoreFocus(restore);
    }, QTY_SYNC_DELAY),
  };
}

function updateSearchClear() {
  dom.searchClear.hidden = ui.query.length === 0;
}

function ensureActiveVisible(container) {
  if (!container) return;
  const active = container.querySelector('[aria-pressed="true"]');
  if (!active) return;
  const box = container.getBoundingClientRect();
  const chip = active.getBoundingClientRect();
  if (chip.left < box.left) {
    container.scrollLeft -= box.left - chip.left + 10;
  } else if (chip.right > box.right) {
    container.scrollLeft += chip.right - box.right + 10;
  }
}

function renderHeader(stats) {
  dom.heroBought.textContent = String(stats.bought);
  dom.heroBoughtLegend.textContent = String(stats.bought);
  dom.heroTotal.textContent = String(stats.total);
  dom.heroPartial.textContent = String(stats.partial);
  dom.heroPending.textContent = String(stats.pending);
  dom.heroPercent.textContent = `${stats.percent}%`;
  dom.ringFill.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - stats.progress));
  dom.progressRing.setAttribute(
    'aria-label',
    `${stats.percent}% do progresso: ${stats.bought} comprados, ${stats.partial} parciais e ${stats.pending} pendentes`,
  );
  dom.progressHint.textContent = progressHint(stats);
}

function statusFilterHTML(stats) {
  const tabs = [
    { value: 'all', label: 'Todos', count: stats.total, dot: null },
    { value: STATUS.PENDING, label: 'Pendentes', count: stats.pending, dot: 'pending' },
    { value: STATUS.PARTIAL, label: 'Parciais', count: stats.partial, dot: 'partial' },
    { value: STATUS.BOUGHT, label: 'Comprados', count: stats.bought, dot: 'bought' },
  ];

  return tabs
    .map(
      (tab) => `
        <button type="button" class="filter-tab" data-action="filter-status" data-value="${tab.value}" aria-pressed="${ui.status === tab.value}" aria-label="${tab.label}: ${tab.count} ${plural(tab.count, 'item', 'itens')}">
          ${tab.dot ? `<span class="mini-dot mini-dot--${tab.dot}" aria-hidden="true"></span>` : ''}
          <span>${tab.label}</span>
          <span class="filter-tab__count" aria-hidden="true">${tab.count}</span>
        </button>`,
    )
    .join('');
}

function categoryChipsHTML() {
  const allChip = `
    <button type="button" class="chip" data-action="filter-category" data-value="all" aria-pressed="${ui.category === 'all'}" aria-label="Tudo: ${ITEMS.length} itens">
      <span>Tudo</span>
      <span class="chip__count" aria-hidden="true">${ITEMS.length}</span>
    </button>`;

  const categoryChips = CATEGORIES.map((category) => {
    const cs = getCategoryStats(category.id);
    const complete = cs.bought === cs.total && cs.total > 0;
    return `
      <button type="button" class="chip" data-action="filter-category" data-value="${category.id}" aria-pressed="${ui.category === category.id}" aria-label="${escapeHtml(category.name)}: ${cs.total} ${plural(cs.total, 'item', 'itens')}${complete ? ', seção completa' : ''}">
        ${complete ? `<span class="chip__done" aria-hidden="true">${icon('check')}</span>` : ''}
        <span>${escapeHtml(category.name)}</span>
        <span class="chip__count" aria-hidden="true">${cs.total}</span>
      </button>`;
  }).join('');

  return allChip + categoryChips;
}

function renderMeta(filteredCount, filtersActive) {
  dom.searchClear.hidden = ui.query.length === 0;
  dom.clearFilters.hidden = !filtersActive;
  dom.toggleCollapse.hidden = filtersActive;

  const allCollapsed = CATEGORIES.every((category) => ui.collapsed.has(category.id));
  dom.toggleCollapseLabel.textContent = allCollapsed ? 'Expandir seções' : 'Recolher seções';

  if (filtersActive) {
    dom.resultsText.textContent =
      filteredCount === 0
        ? 'Nenhum item encontrado'
        : `Mostrando ${filteredCount} de ${ITEMS.length} itens`;
  } else {
    dom.resultsText.textContent = `${ITEMS.length} itens em ${CATEGORIES.length} seções`;
  }
}

function categorySubtitle(cs) {
  if (cs.bought === 0 && cs.partial === 0) {
    return `${cs.total} ${plural(cs.total, 'item', 'itens')}`;
  }
  let text = `${cs.bought} de ${cs.total} comprados`;
  if (cs.partial > 0) {
    text += ` · ${cs.partial} ${cs.partial === 1 ? 'parcial' : 'parciais'}`;
  }
  return text;
}

function renderItemDetails(item, entry) {
  const status = entry.status;
  const partialAllowed = canBePartial(item);
  const showQty = status === STATUS.BOUGHT || status === STATUS.PARTIAL;
  const planningBlock = item.planning
    ? `<div class="planning">
         ${icon('info')}
         <div>
           <span class="planning__label">Para quê / cálculo</span>
           <span class="planning__text">${escapeHtml(item.planning)}</span>
         </div>
       </div>`
    : '';

  const partialTitle = partialAllowed ? '' : ' title="Item de quantidade única: não é possível comprar parcialmente"';
  const partialHint = partialAllowed
    ? ''
    : `<span class="sr-only" id="partial-hint-${item.id}">Este item tem quantidade única e não pode ser comprado parcialmente.</span>`;
  const partialDescribedBy = partialAllowed ? '' : ` aria-describedby="partial-hint-${item.id}"`;

  const segmented = `
    <div class="detail-field">
      <div class="segmented" role="group" aria-label="Situação de ${escapeHtml(item.name)}">
        <button type="button" class="seg-btn seg-btn--pending" data-action="set-item-status" data-id="${item.id}" data-status="${STATUS.PENDING}" aria-pressed="${status === STATUS.PENDING}">
          ${icon('circle')}Pendente
        </button>
        <button type="button" class="seg-btn seg-btn--partial" data-action="set-item-status" data-id="${item.id}" data-status="${STATUS.PARTIAL}" aria-pressed="${status === STATUS.PARTIAL}" ${partialAllowed ? '' : `disabled${partialTitle}${partialDescribedBy}`}>
          ${icon('half')}Parcial
        </button>
        <button type="button" class="seg-btn seg-btn--bought" data-action="set-item-status" data-id="${item.id}" data-status="${STATUS.BOUGHT}" aria-pressed="${status === STATUS.BOUGHT}">
          ${icon('check')}Comprado
        </button>
      </div>
      ${partialHint}
    </div>`;

  let quantityBlock = '';
  if (showQty) {
    const remaining = remainingQty(item, entry);
    const remainingHtml =
      status === STATUS.BOUGHT
        ? `<p class="qty-remaining qty-remaining--done">${icon('check-circle')} Quantidade planejada comprada.</p>`
        : `<p class="qty-remaining">Faltam <strong>${formatQty(remaining)} ${escapeHtml(item.unit)}</strong>.</p>`;

    quantityBlock = `
      <div class="detail-field">
        <div class="field-label-row">
          <label class="field-label" for="qty-${item.id}">Quantidade comprada</label>
        </div>
        <div class="qty-control">
          <button type="button" class="stepper-btn" data-action="step-qty" data-id="${item.id}" data-dir="-1" aria-label="Diminuir quantidade comprada de ${escapeHtml(item.name)}">
            ${icon('minus')}
          </button>
          <div class="qty-input-wrap">
            <input id="qty-${item.id}" class="qty-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" value="${formatQty(entry.boughtQty)}" data-qty-input="${item.id}" aria-label="Quantidade comprada de ${escapeHtml(item.name)}, de ${formatQty(item.qty)} ${escapeHtml(item.unit)}">
            <span class="qty-total">de ${formatQty(item.qty)} ${escapeHtml(item.unit)}</span>
          </div>
          <button type="button" class="stepper-btn" data-action="step-qty" data-id="${item.id}" data-dir="1" aria-label="Aumentar quantidade comprada de ${escapeHtml(item.name)}" ${status === STATUS.BOUGHT ? 'disabled' : ''}>
            ${icon('plus')}
          </button>
        </div>
        ${remainingHtml}
      </div>`;
  }

  const noteBlock = `
    <div class="detail-field">
      <div class="field-label-row">
        <label class="field-label" for="note-${item.id}">Observação <span class="field-optional">opcional</span></label>
        <span class="note-count" data-note-count="${item.id}" aria-hidden="true">${entry.note.length}/${NOTE_MAX_LENGTH}</span>
      </div>
      <textarea id="note-${item.id}" class="note-input" rows="2" maxlength="${NOTE_MAX_LENGTH}" placeholder="Ex.: marca preferida, comprar na promoção, já tenho em casa…" data-note-input="${item.id}">
${escapeHtml(entry.note)}</textarea>
    </div>`;

  return `
    <div class="item__details" id="details-${item.id}">
      ${planningBlock}
      <div class="detail-fields">
        ${segmented}
        ${quantityBlock}
        ${noteBlock}
      </div>
    </div>`;
}

function renderItem(item) {
  const entry = state.entries[item.id];
  const status = entry.status;
  const expanded = ui.expanded.has(item.id);

  const badge =
    status === STATUS.PARTIAL
      ? '<span class="badge badge--partial">Parcial</span>'
      : status === STATUS.BOUGHT
        ? '<span class="badge badge--bought">Comprado</span>'
        : '';

  const noteText = entry.note.trim();
  const collapsedExtras = expanded
    ? ''
    : `${item.planning ? `<span class="item__context">${escapeHtml(item.planning)}</span>` : ''}${
        noteText
          ? `<span class="item__note-preview">${icon('note')}<span>${escapeHtml(noteText.replace(/\s*\n+\s*/g, ' · '))}</span></span>`
          : ''
      }`;

  const quickLabel =
    status === STATUS.BOUGHT
      ? `Desmarcar ${item.name} como comprado`
      : `Marcar ${item.name} como comprado`;
  const quickTitle =
    status === STATUS.BOUGHT
      ? 'Desmarcar (voltar para pendente)'
      : status === STATUS.PARTIAL
        ? 'Marcar como comprado (completar quantidade)'
        : 'Marcar como comprado';
  return `
    <article class="item item--${status}${expanded ? ' is-open' : ''}" data-item-id="${item.id}" data-rendered-status="${status}" data-rendered-qty="${entry.boughtQty}">
      <div class="item__summary">
        <button type="button" class="status-toggle" data-action="quick-toggle" data-id="${item.id}" aria-label="${escapeHtml(quickLabel)}" title="${escapeHtml(quickTitle)}">
          <span class="status-toggle__shape" aria-hidden="true">${icon('check')}</span>
        </button>
        <button type="button" class="item__main" data-action="toggle-details" data-id="${item.id}" aria-expanded="${expanded}" aria-controls="details-${item.id}">
          <span class="sr-only">${expanded ? 'Recolher detalhes:' : 'Abrir detalhes:'}</span>
          <span class="item__info">
            <span class="item__heading">
              <span class="item__name">${escapeHtml(item.name)}</span>
              ${badge}
            </span>
            ${collapsedExtras}
          </span>
          <span class="qty-pill">${escapeHtml(formatEntryQty(item, entry))}</span>
          <span class="item__chevron" aria-hidden="true">${icon('chevron-down')}</span>
        </button>
      </div>
      ${expanded ? renderItemDetails(item, entry) : `<div class="item__details" id="details-${item.id}" hidden></div>`}
    </article>`;
}

function renderList(filteredItems, filtersActive) {
  if (filteredItems.length === 0) {
    dom.shoppingList.innerHTML = '';
    dom.emptyState.hidden = false;
    dom.emptyStateText.textContent = ui.query.trim()
      ? `Não encontramos nada para “${ui.query.trim()}”. Tente outro termo ou limpe os filtros.`
      : 'Não há itens com os filtros selecionados. Experimente outra combinação ou limpe os filtros.';
    return;
  }

  dom.emptyState.hidden = true;
  const groups = [];

  for (const category of CATEGORIES) {
    const items = filteredItems.filter((item) => item.sectionId === category.id);
    if (items.length === 0) continue;

    const cs = getCategoryStats(category.id);
    const collapsed = !filtersActive && ui.collapsed.has(category.id);
    const complete = cs.bought === cs.total && cs.total > 0;
    const index = CATEGORIES.indexOf(category) + 1;
    const progressWidth = `${(cs.progress * 100).toFixed(1)}%`;

    const headStatic = filtersActive;
    const hitButton = headStatic
      ? ''
      : `<button type="button" class="category__hit" data-action="toggle-category" data-category="${category.id}" aria-expanded="${!collapsed}" aria-controls="cat-items-${category.id}" aria-label="${collapsed ? 'Expandir' : 'Recolher'} seção ${escapeHtml(category.name)}">
           ${icon('chevron-down')}
         </button>`;

    groups.push(`
      <section class="category${collapsed ? ' category--collapsed' : ''}" data-category="${category.id}" aria-labelledby="cat-title-${category.id}">
        <div class="category__head${headStatic ? ' category__head--static' : ''}">
          <span class="category__index" aria-hidden="true">${pad2(index)}</span>
          <div class="category__titles">
            <div class="category__name-row">
              <h2 class="category__name" id="cat-title-${category.id}">${escapeHtml(category.name)}</h2>
              ${complete ? `<span class="category__done" aria-hidden="true">${icon('check')}</span>` : ''}
            </div>
            <span class="category__sub">${categorySubtitle(cs)}</span>
          </div>
          <div class="category__progress" aria-hidden="true">
            <span class="category__bar"><span class="category__bar-fill" style="width:${progressWidth}"></span></span>
            <span class="category__percent">${cs.percent}%</span>
          </div>
          ${hitButton}
        </div>
        <div class="category__items" id="cat-items-${category.id}"${collapsed ? ' hidden' : ''}>
          ${collapsed ? '' : items.map(renderItem).join('')}
        </div>
      </section>`);
  }

  dom.shoppingList.innerHTML = groups.join('');
}

function renderAll(focusSelector = null) {
  cancelDeferredSync();

  const stats = getStats(state.entries);
  renderHeader(stats);

  const statusScroll = dom.statusFilter.scrollLeft;
  const chipsScroll = dom.categoryChips.scrollLeft;
  dom.statusFilter.innerHTML = statusFilterHTML(stats);
  dom.categoryChips.innerHTML = categoryChipsHTML();
  dom.statusFilter.scrollLeft = statusScroll;
  dom.categoryChips.scrollLeft = chipsScroll;
  ensureActiveVisible(dom.statusFilter);
  ensureActiveVisible(dom.categoryChips);

  const filteredItems = getFilteredItems();
  const filtersActive = isFiltersActive();
  renderMeta(filteredItems.length, filtersActive);
  renderList(filteredItems, filtersActive);
  updateSearchClear();

  if (focusSelector) {
    let target = null;
    try {
      target = document.querySelector(focusSelector);
    } catch {
      target = null;
    }
    target?.focus({ preventScroll: true });
  }
}

/* --------------------------------------------------------------------------
   Ações dos itens
   -------------------------------------------------------------------------- */

function toggleDetails(id) {
  if (!ITEM_BY_ID.has(id)) return;
  if (ui.expanded.has(id)) ui.expanded.delete(id);
  else ui.expanded.add(id);
  renderAll(`[data-action="toggle-details"][data-id="${escSel(id)}"]`);
}

function quickToggle(id) {
  const item = ITEM_BY_ID.get(id);
  if (!item) return;
  const entry = state.entries[id];
  const nextStatus = entry.status === STATUS.BOUGHT ? STATUS.PENDING : STATUS.BOUGHT;
  const next = withStatus(item, entry, nextStatus);
  if (next.status === entry.status) return;

  state.entries[id] = next;
  saveState();

  const stats = getStats(state.entries);
  announce(
    nextStatus === STATUS.BOUGHT
      ? `${item.name} marcado como comprado. ${stats.bought} de ${stats.total} comprados.`
      : `${item.name} desmarcado e voltou para pendente.`,
  );

  renderAll(`[data-action="quick-toggle"][data-id="${escSel(id)}"]`);
}

function setItemStatus(id, status) {
  const item = ITEM_BY_ID.get(id);
  if (!item || !STATUS_VALUES.has(status)) return;
  if (status === STATUS.PARTIAL && !canBePartial(item)) return;

  const entry = state.entries[id];
  const next = withStatus(item, entry, status);
  if (next.status === entry.status && next.boughtQty === entry.boughtQty) return;

  state.entries[id] = next;
  saveState();

  if (next.status === STATUS.PARTIAL) {
    announce(
      `${item.name} marcado como parcial: ${formatQty(next.boughtQty)} de ${formatQty(item.qty)} ${item.unit}. Ajuste a quantidade comprada se precisar.`,
    );
  } else if (next.status === STATUS.BOUGHT) {
    announce(`${item.name} marcado como comprado.`);
  } else {
    announce(`${item.name} marcado como pendente.`);
  }

  if (next.status === STATUS.PARTIAL) {
    renderAll();
    const qtyInput = document.getElementById(`qty-${id}`);
    if (qtyInput) {
      qtyInput.focus({ preventScroll: true });
      qtyInput.select();
    }
  } else {
    renderAll(
      `[data-action="set-item-status"][data-id="${escSel(id)}"][data-status="${escSel(next.status)}"]`,
    );
  }
}

function stepItemQty(id, direction) {
  const item = ITEM_BY_ID.get(id);
  if (!item || (direction !== 1 && direction !== -1)) return;
  const entry = state.entries[id];
  if (entry.status === STATUS.PENDING) return;

  const next = adjustBoughtQty(item, entry, direction);
  if (next.status === entry.status && next.boughtQty === entry.boughtQty) return;

  state.entries[id] = next;
  saveState();
  renderAll();

  if (next.status === STATUS.PENDING) {
    document
      .querySelector(`[data-action="toggle-details"][data-id="${escSel(id)}"]`)
      ?.focus({ preventScroll: true });
    return;
  }

  const sameButton = document.querySelector(
    `[data-action="step-qty"][data-id="${escSel(id)}"][data-dir="${direction}"]`,
  );
  const otherButton = document.querySelector(
    `[data-action="step-qty"][data-id="${escSel(id)}"][data-dir="${direction === 1 ? -1 : 1}"]`,
  );
  if (sameButton && !sameButton.disabled) {
    sameButton.focus({ preventScroll: true });
  } else if (otherButton && !otherButton.disabled) {
    otherButton.focus({ preventScroll: true });
  } else {
    document.getElementById(`qty-${id}`)?.focus({ preventScroll: true });
  }
}

function isButtonLikeTarget(element) {
  if (!(element instanceof Element)) return false;
  return Boolean(element.closest('button, a[href], [role="button"]'));
}

function visualSyncNeeded(input, entry) {
  const article = input.closest('.item');
  if (!article) return true;
  return (
    article.dataset.renderedStatus !== entry.status ||
    Number(article.dataset.renderedQty) !== entry.boughtQty
  );
}

function syncQtyVisual(input, options = {}) {
  const id = input.dataset.qtyInput;

  // Ao sair do campo com mouse ou Tab, não re-renderizamos neste instante:
  // o foco ainda está indo para o próximo elemento. O foco em um botão dispara
  // o clique normalmente; campos de texto e o temporizador de reserva fazem o sync.
  if (!options.refocus) {
    scheduleDeferredSync();
    return;
  }

  cancelDeferredSync();
  renderAll();

  const newInput = document.getElementById(`qty-${id}`);
  if (newInput) {
    newInput.focus({ preventScroll: true });
    newInput.select();
  } else {
    document
      .querySelector(`[data-action="toggle-details"][data-id="${escSel(id)}"]`)
      ?.focus({ preventScroll: true });
  }
}

function handleQtyInput(input) {
  const id = input.dataset.qtyInput;
  const item = ITEM_BY_ID.get(id);
  if (!item) return;
  const entry = state.entries[id];
  if (entry.status === STATUS.PENDING && input.value.trim() === '') return;

  const parsed = parseQtyInput(input.value);
  if (!Number.isFinite(parsed) || parsed < 0) return;

  const next = withBoughtQty(item, entry, parsed);
  if (next.status === entry.status && next.boughtQty === entry.boughtQty) return;

  state.entries[id] = next;
  saveState();
}

function handleQtyChange(input, options = {}) {
  const id = input.dataset.qtyInput;
  const item = ITEM_BY_ID.get(id);
  if (!item) return;

  const parsed = parseQtyInput(input.value);
  let entry = state.entries[id];

  if (!Number.isFinite(parsed) || parsed < 0) {
    showToast('Digite uma quantidade válida.', 'error');
    input.value = formatQty(entry.boughtQty);
    if (visualSyncNeeded(input, entry)) syncQtyVisual(input, options);
    else if (options.refocus) input.select();
    return;
  }

  const next = withBoughtQty(item, entry, parsed);
  if (next.status !== entry.status || next.boughtQty !== entry.boughtQty) {
    state.entries[id] = next;
    saveState();
    entry = next;
  }

  if (!visualSyncNeeded(input, entry)) {
    input.value = formatQty(entry.boughtQty);
    if (options.refocus) {
      input.focus({ preventScroll: true });
      input.select();
    }
    return;
  }

  syncQtyVisual(input, options);
}

function revertQtyInput(input) {
  const id = input.dataset.qtyInput;
  const article = input.closest('.item');
  if (!article) return;
  const renderedQty = Number(article.dataset.renderedQty);
  const entry = state.entries[id];
  const reverted = clampQty(ITEM_BY_ID.get(id), renderedQty);
  const next = withBoughtQty(ITEM_BY_ID.get(id), entry, reverted);
  if (next.status !== entry.status || next.boughtQty !== entry.boughtQty) {
    state.entries[id] = next;
    saveState();
  }
  input.value = formatQty(next.boughtQty);
  input.select();
}

function handleNoteInput(textarea) {
  const id = textarea.dataset.noteInput;
  if (!ITEM_BY_ID.has(id)) return;
  const note = withNote(state.entries[id], textarea.value);
  if (note.note === state.entries[id].note) return;
  state.entries[id] = note;
  saveState();

  const counter = document.querySelector(`[data-note-count="${escSel(id)}"]`);
  if (counter) counter.textContent = `${note.note.length}/${NOTE_MAX_LENGTH}`;
}

/* --------------------------------------------------------------------------
   Filtros e categorias
   -------------------------------------------------------------------------- */

function filterStatus(value) {
  if (value !== 'all' && !STATUS_VALUES.has(value)) return;
  ui.status = value;
  renderAll(`[data-action="filter-status"][data-value="${escSel(value)}"]`);
}

function filterCategory(value) {
  if (value !== 'all' && !CATEGORY_BY_ID.has(value)) return;
  ui.category = value;
  renderAll(`[data-action="filter-category"][data-value="${escSel(value)}"]`);
}

function clearSearch() {
  ui.query = '';
  dom.searchInput.value = '';
  renderAll('#search-input');
}

function clearFilters() {
  ui.query = '';
  ui.status = 'all';
  ui.category = 'all';
  dom.searchInput.value = '';
  renderAll('#search-input');
}

function toggleCollapseAll() {
  if (isFiltersActive()) return;
  const allCollapsed = CATEGORIES.every((category) => ui.collapsed.has(category.id));
  if (allCollapsed) {
    ui.collapsed.clear();
  } else {
    for (const category of CATEGORIES) ui.collapsed.add(category.id);
  }
  renderAll();
}

function toggleCategory(categoryId) {
  if (isFiltersActive() || !CATEGORY_BY_ID.has(categoryId)) return;
  if (ui.collapsed.has(categoryId)) ui.collapsed.delete(categoryId);
  else ui.collapsed.add(categoryId);
  renderAll(`[data-action="toggle-category"][data-category="${escSel(categoryId)}"]`);
}

/* --------------------------------------------------------------------------
   Diálogos
   -------------------------------------------------------------------------- */

function openDialog(dialog) {
  if (!dialog || dialog.open) return;
  dialog.showModal();
}

function closeDialog(dialogId) {
  const dialog = document.getElementById(dialogId);
  if (dialog?.open) dialog.close();
}

function openExportDialog() {
  flushDeferredSync();
  const now = new Date();
  const message = buildWhatsAppMessage(state.entries, now);

  dom.exportText.value = message;
  dom.exportMeta.textContent = `${ITEMS.length} itens · ${message.length.toLocaleString('pt-BR')} caracteres`;
  dom.whatsappLink.href = `https://wa.me/?text=${encodeURIComponent(message)}`;

  openDialog(dom.exportDialog);
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Cai no método alternativo abaixo.
  }

  try {
    const helper = document.createElement('textarea');
    helper.value = text;
    helper.setAttribute('readonly', '');
    helper.style.position = 'fixed';
    helper.style.top = '0';
    helper.style.left = '-9999px';
    helper.style.opacity = '0';
    document.body.appendChild(helper);
    helper.focus();
    helper.select();
    helper.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    helper.remove();
    return ok;
  } catch {
    return false;
  }
}

async function copyExport() {
  const text = dom.exportText.value;
  if (!text) return;
  const copied = await copyTextToClipboard(text);
  if (copied) {
    showToast('Mensagem copiada. É só colar no WhatsApp.');
    announce('Mensagem copiada.');
    return;
  }

  dom.exportText.focus();
  dom.exportText.select();
  try {
    dom.exportText.setSelectionRange(0, text.length);
  } catch {
    // Ignora.
  }
  showToast(
    'Não foi possível copiar automaticamente. O texto foi selecionado — copie manualmente.',
    'error',
    5200,
  );
}

function downloadExport() {
  const message = dom.exportText.value;
  if (!message) return;
  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  const blob = new Blob(['\uFEFF', message], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `lista-compras-reveillon-${stamp}.txt`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  showToast('Arquivo .txt baixado.');
}

function resetImportUI() {
  pendingImport = null;
  dom.importInput.value = '';
  dom.importError.hidden = true;
  dom.importError.innerHTML = '';
  dom.importPreview.hidden = true;
  dom.importPreviewSub.textContent = '';
  dom.importPreviewStats.innerHTML = '';
  dom.importWarnings.hidden = true;
  dom.importWarnings.innerHTML = '';
  dom.analyzeImport.hidden = false;
  dom.analyzeImport.disabled = true;
  dom.applyImport.hidden = true;
  dom.applyImport.disabled = false;
}

function openImportDialog() {
  flushDeferredSync();
  resetImportUI();
  openDialog(dom.importDialog);
  dom.importInput.focus({ preventScroll: true });
}

function warningsListHtml(warnings) {
  if (!warnings || warnings.length === 0) return '';
  const shown = warnings.slice(0, 6);
  const remaining = warnings.length - shown.length;
  return `<ul>${shown.map((warning) => `<li>${escapeHtml(warning)}</li>`).join('')}${
    remaining > 0 ? `<li>… e mais ${remaining} ${plural(remaining, 'aviso', 'avisos')}.</li>` : ''
  }</ul>`;
}

function invalidateImportPreview() {
  pendingImport = null;
  dom.importError.hidden = true;
  dom.importPreview.hidden = true;
  dom.applyImport.hidden = true;
  dom.analyzeImport.hidden = false;
  dom.analyzeImport.disabled = dom.importInput.value.trim().length === 0;
}

function analyzeImport() {
  const text = dom.importInput.value;
  if (!text.trim()) return;

  const result = parseWhatsAppMessage(text);
  pendingImport = null;
  dom.importError.hidden = true;
  dom.importError.innerHTML = '';
  dom.importPreview.hidden = true;
  dom.applyImport.hidden = true;

  if (!result.ok) {
    dom.importError.innerHTML = `
      <p class="notice__title">Não deu para importar</p>
      <p style="margin:0">${escapeHtml(result.error)}</p>
      ${warningsListHtml(result.warnings)}`;
    dom.importError.hidden = false;
    dom.analyzeImport.hidden = false;
    dom.analyzeImport.disabled = false;
    return;
  }

  pendingImport = result.entries;
  const stats = result.stats;
  const parts = [
    `${result.recognized} de ${stats.total} itens reconhecidos na mensagem`,
  ];
  if (result.timestampText) parts.push(`exportada em ${result.timestampText}`);
  if (stats.noted > 0) parts.push(`${stats.noted} ${plural(stats.noted, 'observação', 'observações')}`);
  dom.importPreviewSub.textContent = parts.join(' · ');

  dom.importPreviewStats.innerHTML = `
    <div class="preview-stat">
      <span class="preview-stat__label"><span class="mini-dot mini-dot--bought" aria-hidden="true"></span>Comprados</span>
      <strong>${stats.bought}</strong>
    </div>
    <div class="preview-stat">
      <span class="preview-stat__label"><span class="mini-dot mini-dot--partial" aria-hidden="true"></span>Parciais</span>
      <strong>${stats.partial}</strong>
    </div>
    <div class="preview-stat">
      <span class="preview-stat__label"><span class="mini-dot mini-dot--pending" aria-hidden="true"></span>Pendentes</span>
      <strong>${stats.pending}</strong>
    </div>`;

  if (result.warnings.length > 0) {
    dom.importWarnings.innerHTML = `
      <p class="notice__title">${result.warnings.length === 1 ? 'Um aviso' : `${result.warnings.length} avisos`}</p>
      ${warningsListHtml(result.warnings)}`;
    dom.importWarnings.hidden = false;
  } else {
    dom.importWarnings.hidden = true;
    dom.importWarnings.innerHTML = '';
  }

  dom.importPreview.hidden = false;
  dom.analyzeImport.hidden = true;
  dom.applyImport.hidden = false;
  dom.applyImport.disabled = false;
  dom.applyImport.focus({ preventScroll: true });
  dom.importPreview.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
}

function applyImport() {
  if (!pendingImport) return;

  state.entries = sanitizeEntries(pendingImport);
  pendingImport = null;
  ui.query = '';
  ui.status = 'all';
  ui.category = 'all';
  ui.expanded.clear();
  ui.collapsed.clear();
  dom.searchInput.value = '';

  saveState();
  closeDialog('import-dialog');
  renderAll();

  const stats = getStats(state.entries);
  const detail = `${stats.bought} ${plural(stats.bought, 'comprado', 'comprados')}${
    stats.partial > 0 ? ` e ${stats.partial} ${plural(stats.partial, 'parcial', 'parciais')}` : ''
  }`;
  showToast(`Lista importada: ${detail}.`, 'success', 4600);
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
}

function confirmReset() {
  state.entries = createEmptyEntries();
  ui.query = '';
  ui.status = 'all';
  ui.category = 'all';
  ui.expanded.clear();
  ui.collapsed.clear();
  dom.searchInput.value = '';

  saveState();
  closeDialog('reset-dialog');
  renderAll();
  showToast('Lista zerada. Todos os itens voltaram para pendente.', 'success', 4200);
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
}

/* --------------------------------------------------------------------------
   Eventos
   -------------------------------------------------------------------------- */

const ACTIONS = {
  'open-export': () => openExportDialog(),
  'copy-export': () => copyExport(),
  'download-export': () => downloadExport(),
  'open-import': () => openImportDialog(),
  'analyze-import': () => analyzeImport(),
  'apply-import': () => applyImport(),
  'open-reset': () => {
    flushDeferredSync();
    openDialog(dom.resetDialog);
  },
  'confirm-reset': () => confirmReset(),
  'close-dialog': (element) => closeDialog(element.dataset.dialog),
  'filter-status': (element) => filterStatus(element.dataset.value),
  'filter-category': (element) => filterCategory(element.dataset.value),
  'clear-filters': () => clearFilters(),
  'clear-search': () => clearSearch(),
  'toggle-collapse-all': () => toggleCollapseAll(),
  'toggle-category': (element) => toggleCategory(element.dataset.category),
  'toggle-details': (element) => toggleDetails(element.dataset.id),
  'quick-toggle': (element) => quickToggle(element.dataset.id),
  'set-item-status': (element) => setItemStatus(element.dataset.id, element.dataset.status),
  'step-qty': (element) => stepItemQty(element.dataset.id, Number(element.dataset.dir)),
};

function bindEvents() {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.dataset.action;
    const handler = ACTIONS[action];
    if (!handler) return;
    if (target instanceof HTMLButtonElement && target.disabled) return;
    event.preventDefault();
    handler(target, event);
  });

  dom.searchInput.addEventListener('input', () => {
    ui.query = dom.searchInput.value;
    renderAll();
  });

  dom.searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && dom.searchInput.value !== '') {
      event.preventDefault();
      clearSearch();
    }
  });

  // Digitação de quantidade: mantém o estado sempre atualizado (mesmo sem perder o foco).
  dom.shoppingList.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.dataset.qtyInput) {
      handleQtyInput(target);
    } else if (target instanceof HTMLTextAreaElement && target.dataset.noteInput) {
      handleNoteInput(target);
    }
  });

  // Ao sair do campo de quantidade, atualiza a interface sem engolir o clique seguinte.
  dom.shoppingList.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.dataset.qtyInput) return;
    const isEnterCommit = enterCommitId === target.dataset.qtyInput;
    if (isEnterCommit) enterCommitId = null;
    handleQtyChange(target, isEnterCommit ? { refocus: true } : {});
  });

  dom.shoppingList.addEventListener('keydown', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.dataset.qtyInput) return;

    if (event.key === 'Enter') {
      event.preventDefault();
      const id = target.dataset.qtyInput;
      enterCommitId = id;
      target.blur();
      // Se o valor não mudou desde o foco, o navegador não dispara "change".
      if (enterCommitId === id) {
        enterCommitId = null;
        handleQtyChange(target, { refocus: true });
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      revertQtyInput(target);
    }
  });

  // Importação: qualquer edição invalida a pré-visualização anterior.
  dom.importInput.addEventListener('input', invalidateImportPreview);

  dom.importInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!dom.applyImport.hidden) applyImport();
      else if (!dom.analyzeImport.disabled) analyzeImport();
    }
  });

  // Fechar ao clicar no fundo escuro do diálogo.
  for (const dialog of document.querySelectorAll('dialog.modal')) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
  }

  dom.importDialog.addEventListener('close', () => {
    pendingImport = null;
  });

  // Garante sincronização visual se o foco sair do campo de quantidade sem clique em botão.
  document.addEventListener('focusin', (event) => {
    if (!deferredSync) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    // O clique/toque em um botão será tratado pelo próprio botão, sem perder o clique.
    // Campos de texto e outros alvos recebem o render imediatamente, com o foco preservado.
    if (!isButtonLikeTarget(target)) flushDeferredSync(true);
  });
}

/* --------------------------------------------------------------------------
   Inicialização
   -------------------------------------------------------------------------- */

function init() {
  loadState();
  bindEvents();
  renderAll();
  setSaveStatus(storageOk ? 'saved' : 'error');

  dom.importDialog.addEventListener('close', resetImportUI, { once: false });

  if (loadWarning) {
    window.setTimeout(() => {
      showToast(loadWarning, loadWarningIsError ? 'error' : 'warning', 6500);
    }, 400);
  }

  if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // O site funciona normalmente sem o cache offline.
      });
    });
  }
}

init();
