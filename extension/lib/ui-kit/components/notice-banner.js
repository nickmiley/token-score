import { clear, el, setText } from './dom.js';

/**
 * @typedef {'accent'|'warning'|'danger'} NoticeTone
 *
 * @typedef {Object} NoticeAction
 * @property {string} [id] - Optional button id.
 * @property {string} label - Visible button label.
 * @property {'primary'|'quiet'} [variant='quiet'] - Button styling variant.
 * @property {boolean} [disabled=false] - Whether the button is disabled.
 * @property {() => void} [onClick] - Click callback.
 *
 * @typedef {Object} NoticeBannerProps
 * @property {NoticeTone} [tone='accent'] - Left accent border tone.
 * @property {string} [title=''] - Optional bold banner heading.
 * @property {string[]} [paragraphs=[]] - Ordered body paragraphs.
 * @property {string} [errorText=''] - Optional inline error text.
 * @property {NoticeAction[]} [actions=[]] - Optional footer action buttons.
 * @property {boolean} [hidden=false] - Hides the entire banner cleanly when true.
 * @property {string} [id] - Optional id for the banner element.
 * @property {string} [testId] - Optional data-testid for the banner element.
 */

const TONES = ['accent', 'warning', 'danger'];

/**
 * Create an inline onboarding, consent, or status notice banner with optional actions.
 *
 * @param {HTMLElement} container
 * @param {NoticeBannerProps} [props]
 * @returns {{ el: HTMLElement, update: (nextProps: Partial<NoticeBannerProps>) => void, destroy: () => void }}
 */
export function createNoticeBanner(container, props = {}) {
  const state = {
    tone: 'accent',
    title: '',
    paragraphs: [],
    errorText: '',
    actions: [],
    hidden: false,
    ...props,
  };

  const titleEl = el('div', { className: 'ext-notice-title' });
  const bodyEl = el('div', { className: 'ext-notice-body' });
  const errorEl = el('p', { className: 'ext-notice-error', role: 'alert' });
  const actionsEl = el('div', { className: 'ext-notice-actions' });

  const root = el(
    'div',
    {
      className: 'ext-notice',
      id: state.id || undefined,
      'data-testid': state.testId || undefined,
    },
    titleEl,
    bodyEl,
    errorEl,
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
    root.hidden = Boolean(state.hidden);

    const tone = TONES.includes(state.tone) ? state.tone : 'accent';
    for (const candidate of TONES) {
      root.classList.toggle(`is-${candidate}`, candidate === tone);
    }

    setText(titleEl, state.title);
    titleEl.hidden = !state.title;

    clear(bodyEl);
    const paragraphs = Array.isArray(state.paragraphs) ? state.paragraphs : [];
    for (const text of paragraphs) {
      bodyEl.appendChild(el('p', { className: 'ext-notice-text' }, text));
    }
    bodyEl.hidden = paragraphs.length === 0;

    setText(errorEl, state.errorText);
    errorEl.hidden = !state.errorText;

    unbindActions();
    clear(actionsEl);
    const actions = Array.isArray(state.actions) ? state.actions : [];
    actionsEl.hidden = actions.length === 0;

    for (const action of actions) {
      const btnClass = action.variant === 'primary' ? 'ext-btn-primary ext-btn-compact' : 'ext-btn-quiet';
      const btn = el(
        'button',
        {
          type: 'button',
          className: btnClass,
          id: action.id || undefined,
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
