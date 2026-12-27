import { clear, el, setText } from './dom.js';

/**
 * @typedef {Object} MetricLedgerRow
 * @property {string} label - Left-aligned row label.
 * @property {string|number} value - Right-aligned tabular value.
 * @property {'low'|'high'|''} [tone=''] - Optional semantic highlight tone for the value.
 * @property {boolean} [isTotal=false] - Renders a top rule above the row to emphasize totals.
 * @property {string} [sub=''] - Optional muted secondary line beneath the row.
 *
 * @typedef {Object} MetricLedgerProps
 * @property {string} [icon=''] - Optional leading icon glyph for section header.
 * @property {string} [title=''] - Uppercase section title.
 * @property {string} [badge=''] - Optional right-aligned monospace badge in the header.
 * @property {MetricLedgerRow[]} [rows=[]] - Ordered dotted-leader metric rows.
 * @property {string} [emptyText=''] - Fallback copy shown when rows is empty.
 * @property {string} [id] - Optional id for the section container.
 * @property {string} [listId] - Optional id for the <ul> element.
 * @property {string} [testId] - Optional data-testid for the section container.
 */

/**
 * Create a receipt/ledger card with dotted leaders between labels and tabular values.
 *
 * @param {HTMLElement} container
 * @param {MetricLedgerProps} [props]
 * @returns {{ el: HTMLElement, update: (nextProps: Partial<MetricLedgerProps>) => void, destroy: () => void }}
 */
export function createMetricLedger(container, props = {}) {
  const state = {
    icon: '',
    title: '',
    badge: '',
    rows: [],
    emptyText: '',
    ...props,
  };

  const iconEl = el('span', { className: 'ext-section-icon', 'aria-hidden': 'true' });
  const titleEl = el('h3', { className: 'ext-section-title' });
  const badgeEl = el('span', { className: 'ext-ledger-header-badge' });
  const headerLeftEl = el('div', { className: 'ext-ledger-header-left' }, iconEl, titleEl);
  const headerEl = el('div', { className: 'ext-section-header ext-ledger-header' }, headerLeftEl, badgeEl);

  const listEl = el('ul', {
    className: 'ext-ledger',
    id: state.listId || undefined,
  });

  const root = el(
    'div',
    {
      className: 'ext-card-section',
      id: state.id || undefined,
      'data-testid': state.testId || undefined,
    },
    headerEl,
    listEl
  );

  function render() {
    setText(iconEl, state.icon);
    iconEl.hidden = !state.icon;
    setText(titleEl, state.title);
    setText(badgeEl, state.badge);
    badgeEl.hidden = !state.badge;
    headerEl.hidden = !state.icon && !state.title && !state.badge;

    clear(listEl);
    const rows = Array.isArray(state.rows) ? state.rows : [];
    if (rows.length === 0) {
      if (state.emptyText) {
        listEl.appendChild(el('li', { className: 'ext-empty-state' }, state.emptyText));
      }
      return;
    }

    for (const row of rows) {
      const toneClass = row.tone === 'low' ? 'is-low' : row.tone === 'high' ? 'is-high' : '';
      const valClasses = ['ext-ledger-val', toneClass].filter(Boolean).join(' ');
      const rowClasses = ['ext-ledger-row', row.isTotal ? 'is-total' : ''].filter(Boolean).join(' ');

      const children = [
        el('span', { className: 'ext-ledger-label' }, row.label ?? ''),
        el('span', { className: 'ext-ledger-lead', 'aria-hidden': 'true' }),
        el('span', { className: valClasses }, row.value === null || row.value === undefined ? '' : String(row.value)),
      ];
      if (row.sub) {
        children.push(el('span', { className: 'ext-ledger-sub' }, row.sub));
      }

      listEl.appendChild(el('li', { className: rowClasses }, children));
    }
  }

  render();
  if (container) {
    container.appendChild(root);
  }

  return {
    el: root,
    update(nextProps = {}) {
      Object.assign(state, nextProps);
      render();
    },
    destroy() {
      root.remove();
    },
  };
}
