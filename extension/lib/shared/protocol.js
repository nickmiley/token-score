/**
 * Shared constants, v2 measurement versions, counter definitions, and
 * chrome.storage.local settings helpers for TokenScore.
 *
 * Pure helpers (`MSG`, `VERSIONS`, `DEFAULT_SETTINGS`, `TEXT_COUNTERS`,
 * `EVENT_COUNTERS`, `zeros`, `fnv1a`) have zero DOM dependencies.
 */

export const MSG = Object.freeze({
  SESSION_UPSERT: 'session:upsert',
  RECEIPT_GET: 'receipt:get',
  SYNC_NOW: 'sync:now',
  LEADERBOARD_GET: 'leaderboard:get',
  TEAMS_GET: 'teams:get',
  REGISTER: 'register',
});

export const VERSIONS = Object.freeze({
  featureSchemaVersion: 2,
  tokenEstimatorVersion: 1,
});

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: false,
  nudges: true,
  nudgeThreshold: 30_000,
  serverUrl: 'https://tokenscoreserver-production.up.railway.app',
  apiKey: '',
  displayName: '',
  userId: '',
  theme: 'system', // 'system' | 'dark' | 'light'
});

/** Additive counters recomputed from the visible conversation DOM on every scan. */
export const TEXT_COUNTERS = Object.freeze([
  'turns',
  'assistantMessages',
  'userTokens',
  'assistantTokens',
  'visibleTokens',
  'effectiveTokens',
  'contextTokens',
  'emptyCalorieTurns',
  'nearDuplicatePrompts',
  'repastedTokens',
  'topicShifts',
  'substantivePrompts',
  'specificitySum',
  'clarifications',
  'trivialPromptsOnHeavy',
]);

/** Additive interaction counters merged across page reloads by background.js via loadId. */
export const EVENT_COUNTERS = Object.freeze([
  'regenerations',
  'stops',
  'edits',
  'copyEvents',
  'copiedTokens',
]);

/** @param {readonly string[]} keys */
export const zeros = (keys) => Object.fromEntries(keys.map((k) => [k, 0]));

/** @param {typeof chrome} [chromeApi] */
export async function getSettings(chromeApi = globalThis.chrome) {
  if (!chromeApi?.storage?.local) return { ...DEFAULT_SETTINGS };
  const { settings } = await chromeApi.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings ?? {}) };
}

/** @param {Record<string, unknown>} patch @param {typeof chrome} [chromeApi] */
export async function saveSettings(patch, chromeApi = globalThis.chrome) {
  const settings = { ...(await getSettings(chromeApi)), ...patch };
  if (chromeApi?.storage?.local) {
    await chromeApi.storage.local.set({ settings });
  }
  return settings;
}

/** @param {string} type @param {Record<string, unknown>} [payload] @param {typeof chrome} [chromeApi] */
export const send = (type, payload = {}, chromeApi = globalThis.chrome) =>
  chromeApi.runtime.sendMessage({ type, ...payload });

/** 32-bit FNV-1a hash used for local dedupe fingerprints and pseudonymous conversation IDs. */
export function fnv1a(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
