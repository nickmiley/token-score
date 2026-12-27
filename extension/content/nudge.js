/**
 * Closed Shadow-DOM in-page coaching nudge shown once per thread when context
 * crosses the user's configured token threshold. Uses safe DOM APIs (zero innerHTML).
 */

const NUDGE_CSS = `
  :host { all: initial; }
  .n {
    position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;
    max-width: 320px; padding: 14px 16px; border-radius: 10px;
    font: 13px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    color: #16211e; background: #f3f4f2; border: 1px solid #c9cfcb; border-left: 4px solid #2f5d50;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);
  }
  .n strong { font-weight: 700; font-variant-numeric: tabular-nums; }
  .n button {
    display: block; margin-top: 10px; padding: 5px 11px; border-radius: 6px;
    font: inherit; font-size: 12px; font-weight: 600; cursor: pointer;
    color: #ffffff; background: #2f5d50; border: 0;
  }
  .n button:focus-visible { outline: 2px solid #16211e; outline-offset: 2px; }
  @media (prefers-color-scheme: dark) {
    .n { color: #e8ece9; background: #161e1b; border-color: rgba(232, 236, 233, 0.16); border-left-color: #7fb8a4; }
    .n button { background: #7fb8a4; color: #101614; }
    .n button:focus-visible { outline-color: #e8ece9; }
  }
`;

/**
 * Render an isolated Shadow-DOM nudge notice.
 * @param {number} contextTokens
 * @returns {() => void} teardown
 */
export function showNudge(contextTokens) {
  const existing = document.querySelector('[data-tokenscore="nudge"]');
  if (existing) existing.remove();

  const host = document.createElement('div');
  host.setAttribute('data-tokenscore', 'nudge');
  const root = host.attachShadow({ mode: 'closed' });

  const style = document.createElement('style');
  style.textContent = NUDGE_CSS;

  const box = document.createElement('div');
  box.className = 'n';
  box.setAttribute('role', 'status');

  const k = Math.max(1, Math.round(contextTokens / 1000));
  const strong = document.createElement('strong');
  strong.textContent = `${k}k tokens`;

  box.append(
    document.createTextNode('This thread is about '),
    strong,
    document.createTextNode(
      ' of context, and every new message resends all of it. Unrelated questions are cheaper and faster in a new chat.'
    )
  );

  const ok = document.createElement('button');
  ok.type = 'button';
  ok.textContent = 'Got it';
  ok.addEventListener('click', () => host.remove());
  box.append(ok);

  root.append(style, box);
  document.body.append(host);
  return () => host.remove();
}
