import { clear, el, setText } from './dom.js';

/**
 * @typedef {'active'|'idle'} FooterStatusTone
 *
 * @typedef {Object} FooterAction
 * @property {string} [id] - Optional button id.
 * @property {string} label - Visible button text (e.g., '↻ Sync', '⚙ Settings').
 * @property {string} [title] - Optional tooltip title.
 * @property {boolean} [disabled=false] - Whether the action button is disabled.
 * @property {() => void} [onClick] - Click handler.
 *
 * @typedef {Object} PanelFooterProps
 * @property {string} [text=''] - Status text rendered in the footer bar.
 * @property {FooterStatusTone} [statusTone='active'] - Visual tone for the status dot.
 * @property {FooterAction[]} [actions=[]] - Optional right-aligned quiet action buttons.
 * @property {string} [id] - Optional id for the footer element.
 * @property {string} [testId] - Optional data-testid for the footer element.
 */

/**
 * Create a slim bottom status footer bar for a side panel or popup,
 * with optional right-aligned action buttons.
 *
 * @param {HTMLElement} container
 * @param {PanelFooterProps} [props]
 * @returns {{ el: HTMLElement, update: (nextProps: Partial<PanelFooterProps>) => void, destroy: () => void }}
 */
export function createPanelFooter(container, props = {}) {
  const state = {
    text: '',
    statusTone: 'active',
    actions: [],
    ...props,
  };

  const dotEl = el('div', { className: 'ext-footer-dot', 'aria-hidden': 'true' });
  const textEl = el('span', { className: 'ext-footer-text' });
  const statusEl = el('div', { className: 'ext-footer-status' }, dotEl, textEl);
  const actionsEl = el('div', { className: 'ext-footer-actions' });

  const root = el(
    'footer',
    {
      className: 'ext-footer',
      id: state.id || undefined,
      'data-testid': state.testId || undefined,
    },
    statusEl,
    actionsEl
  );

  /** @type {Array<{ btn: HTMLButtonElement, fn: () => void }>} */
  let boundHandlers = [];

  function unbindActions() {
    for (const { btn, fn } of boundHandlers) {
      btn.removeEventListener('click', fn);
    }
    boundHandlers = [];
  }

  function render() {
    setText(textEl, state.text);
    const isIdle = state.statusTone === 'idle';
    dotEl.classList.toggle('is-idle', isIdle);
    dotEl.classList.toggle('is-active', !isIdle);

    unbindActions();
    clear(actionsEl);
    const actions = Array.isArray(state.actions) ? state.actions : [];
    actionsEl.hidden = actions.length === 0;

    for (const action of actions) {
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'ext-footer-btn',
          id: action.id || undefined,
          title: action.title || undefined,
        },
        action.label || ''
      );
      btn.disabled = Boolean(action.disabled);
      if (typeof action.onClick === 'function') {
        const fn = () => {
          if (!btn.disabled) action.onClick();
        };
        btn.addEventListener('click', fn);
        boundHandlers.push({ btn, fn });
      }
      actionsEl.appendChild(btn);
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
      unbindActions();
      root.remove();
    },
  };
}
