/**
 * Per-site DOM selector adapters for read-only conversation telemetry.
 * Supports ChatGPT, Claude, Gemini, Copilot, and local loopback test fixtures.
 */

const COMMON = {
  stopButton: 'button[aria-label*="stop" i]',
  editButton: 'button[aria-label*="edit" i]',
};

export const ADAPTERS = Object.freeze([
  {
    id: 'chatgpt',
    host: /(^|\.)chatgpt\.com$|(^|\.)chat\.openai\.com$/,
    userMessage: '[data-message-author-role="user"]',
    assistantMessage: '[data-message-author-role="assistant"]',
    copyButton: '[data-testid="copy-turn-action-button"], button[aria-label="Copy" i]',
    regenerateButton: 'button[aria-label*="regenerate" i], [data-testid*="regenerate"]',
    stopButton: '[data-testid="stop-button"], button[aria-label*="stop" i]',
    editButton: COMMON.editButton,
    modelLabel: '[data-testid="model-switcher-dropdown-button"]',
    conversationId: (url) => /\/c\/([\w-]+)/.exec(url.pathname)?.[1] ?? null,
    inProject: (url) => url.pathname.startsWith('/g/'),
  },
  {
    id: 'claude',
    host: /(^|\.)claude\.ai$/,
    userMessage: '[data-testid="user-message"]',
    assistantMessage: '[data-testid="assistant-message"], .font-claude-response, .font-claude-message',
    copyButton: 'button[data-testid="action-bar-copy"], button[aria-label="Copy" i]',
    regenerateButton: 'button[data-testid="action-bar-retry"], button[aria-label*="retry" i]',
    ...COMMON,
    modelLabel: '[data-testid="model-selector-dropdown"]',
    conversationId: (url) => /\/chat\/([\w-]+)/.exec(url.pathname)?.[1] ?? null,
    inProject: (url) => url.pathname.startsWith('/project/'),
  },
  {
    id: 'gemini',
    host: /(^|\.)gemini\.google\.com$/,
    userMessage: 'user-query',
    assistantMessage: 'model-response',
    copyButton: 'button[data-test-id="copy-button"], button[aria-label*="copy" i]',
    regenerateButton: 'button[aria-label*="regenerate" i], button[aria-label*="redo" i]',
    ...COMMON,
    modelLabel: '[data-test-id="bard-mode-menu-button"], .gds-mode-switch-button',
    conversationId: (url) => /\/app\/([\w]+)/.exec(url.pathname)?.[1] ?? null,
    inProject: (url) => url.pathname.startsWith('/gem/'),
  },
  {
    id: 'copilot',
    host: /(^|\.)copilot\.microsoft\.com$/,
    userMessage: '[data-content="user-message"]',
    assistantMessage: '[data-content="ai-message"]',
    copyButton: 'button[aria-label*="copy" i]',
    regenerateButton: 'button[aria-label*="regenerate" i]',
    ...COMMON,
    modelLabel: null,
    conversationId: (url) => /\/chats\/([\w-]+)/.exec(url.pathname)?.[1] ?? null,
    inProject: () => false,
  },
  {
    id: 'local',
    host: /^(localhost|127\.0\.0\.1)$/,
    userMessage: '[data-testid="user-message"], [data-message-author-role="user"]',
    assistantMessage: '[data-testid="assistant-message"], [data-message-author-role="assistant"]',
    copyButton: 'button[data-testid="action-bar-copy"], button[aria-label="Copy" i]',
    regenerateButton: 'button[data-testid="action-bar-retry"], button[aria-label*="regenerate" i]',
    ...COMMON,
    modelLabel: '[data-testid="model-selector-dropdown"], [data-testid="model-switcher-dropdown-button"]',
    conversationId: (url) => /\/(?:chat|c)\/([\w-]+)/.exec(url.pathname)?.[1] ?? null,
    inProject: (url) => url.pathname.startsWith('/project/'),
  },
]);

/** @param {string} hostname */
export const adapterFor = (hostname) => ADAPTERS.find((a) => a.host.test(hostname)) ?? null;

const HEAVY = /\bopus\b|\bpro\b|\bultra\b|thinking|extended|reason|deep research|\bo[13]\b/i;
const LIGHT = /haiku|mini|nano|flash|instant|\bfast\b|\blite\b/i;

/**
 * Derive coarse model tier from the visible model selector label.
 * @param {string | null | undefined} label
 * @returns {'light' | 'standard' | 'heavy' | 'unknown'}
 */
export function modelTier(label) {
  if (!label) return 'unknown';
  return HEAVY.test(label) ? 'heavy' : LIGHT.test(label) ? 'light' : 'standard';
}
