/**
 * TokenScore-Specific Component: Cohort Leaderboard (Board tab)
 *
 * Built using `../lib/ui-kit/index.js` DOM helpers and `--ext-*` CSS tokens.
 * Zero chrome.* calls and zero innerHTML.
 */

import { clear, el, setText } from '../lib/ui-kit/index.js';

/**
 * @param {HTMLElement} container
 * @param {{ onCohortChange?: (cohort: string) => void }} [props]
 */
export function createBoardView(container, props = {}) {
  const onCohortChange = props.onCohortChange;

  const titleEl = el('h3', { className: 'ext-section-title' }, 'Cohort Leaderboard');
  const selectEl = el('select', {
    className: 'ts-cohort-select',
    'aria-label': 'Cohort',
    id: 'cohort-select',
  });
  const headerEl = el('div', { className: 'ts-board-header' }, titleEl, selectEl);

  const statusEl = el('p', { className: 'ext-empty-state' });
  const errorEl = el('p', { className: 'ts-error-text', role: 'alert' });
  const listEl = el('ol', { className: 'ts-board-list', id: 'board-list' });
  const metaEl = el('p', { className: 'ts-board-meta' });

  const root = el(
    'div',
    { className: 'ext-card-section', id: 'board-card' },
    headerEl,
    statusEl,
    errorEl,
    listEl,
    metaEl
  );

  function handleSelectChange() {
    if (typeof onCohortChange === 'function') {
      onCohortChange(selectEl.value);
    }
  }
  selectEl.addEventListener('change', handleSelectChange);

  function renderLoading() {
    setText(statusEl, 'Loading…');
    statusEl.hidden = false;
    errorEl.hidden = true;
    clear(listEl);
    metaEl.hidden = true;
  }

  function update(vm) {
    if (vm?.loading) {
      renderLoading();
      return;
    }

    clear(selectEl);
    for (const opt of vm.cohorts || []) {
      const optionEl = el('option', { value: opt.value }, opt.label);
      if (opt.value === vm.selectedCohort) optionEl.selected = true;
      selectEl.appendChild(optionEl);
    }

    if (vm.error) {
      setText(errorEl, vm.error);
      errorEl.hidden = false;
      statusEl.hidden = true;
      clear(listEl);
      metaEl.hidden = true;
      return;
    }

    errorEl.hidden = true;
    clear(listEl);

    const entries = Array.isArray(vm.entries) ? vm.entries : [];
    if (entries.length === 0) {
      setText(statusEl, vm.emptyText || 'No rated users yet.');
      statusEl.hidden = false;
      metaEl.hidden = true;
      return;
    }

    statusEl.hidden = true;
    for (const row of entries) {
      const li = el(
        'li',
        { className: row.you ? 'ts-board-item is-you' : 'ts-board-item' },
        el('span', { className: 'ts-board-rank' }, row.rank),
        el('span', { className: 'ts-board-name' }, row.name),
        el('span', { className: 'ts-board-rating' }, row.rating)
      );
      listEl.appendChild(li);
    }

    setText(metaEl, vm.weekLabel || '');
    metaEl.hidden = !vm.weekLabel;
  }

  renderLoading();
  if (container) container.appendChild(root);

  return {
    el: root,
    update,
    destroy() {
      selectEl.removeEventListener('change', handleSelectChange);
      root.remove();
    },
  };
}
