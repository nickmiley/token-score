/**
 * TokenScore Extension Host Client (Layer 2)
 *
 * Thin, injectable adapter over Chrome runtime, tabs, and local storage APIs.
 * Keeps DOM/view modules free of direct `chrome.*` calls and supports unit tests.
 */

import { MSG, getSettings, saveSettings } from '../lib/shared/protocol.js';

/**
 * Pick the active non-extension tab (or single unambiguous non-extension tab
 * when the side panel is opened directly as a tab during automated tests).
 *
 * @param {Array<{ id?: number, active?: boolean, url?: string }>} tabs
 */
export function pickReceiptTab(tabs) {
  if (!Array.isArray(tabs) || tabs.length === 0) return null;
  const targetable = tabs.filter(
    (t) =>
      t &&
      typeof t.url === 'string' &&
      !t.url.startsWith('chrome-extension:') &&
      !t.url.startsWith('chrome:') &&
      !t.url.startsWith('about:')
  );
  const active = targetable.find((t) => Boolean(t.active));
  if (active) return active;
  return targetable.length === 1 ? targetable[0] : null;
}

/**
 * @param {{ chromeApi?: typeof chrome | null }} [options]
 */
export function createExtensionClient(options = {}) {
  const chromeApi = options.chromeApi === undefined ? globalThis.chrome : options.chromeApi;

  async function sendRuntime(type, payload = {}) {
    if (!chromeApi?.runtime?.sendMessage) {
      return { error: 'Extension runtime unavailable' };
    }
    try {
      return await chromeApi.runtime.sendMessage({ type, ...payload });
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  }

  return {
    getSettings: () => getSettings(chromeApi),
    saveSettings: (patch) => saveSettings(patch, chromeApi),

    async getCachedScore() {
      if (!chromeApi?.storage?.local) return null;
      const { score } = await chromeApi.storage.local.get('score');
      return score ?? null;
    },

    async getActiveReceipt() {
      if (!chromeApi?.tabs?.query || !chromeApi?.tabs?.sendMessage) return null;
      try {
        const tabs = await chromeApi.tabs.query({ currentWindow: true });
        const tab = pickReceiptTab(tabs);
        if (!tab?.id) return null;
        return await chromeApi.tabs.sendMessage(tab.id, { type: MSG.RECEIPT_GET }).catch(() => null);
      } catch {
        return null;
      }
    },

    syncNow: () => sendRuntime(MSG.SYNC_NOW),
    register: (payload = {}) => sendRuntime(MSG.REGISTER, payload),
    getLeaderboard: (cohort = 'global') => sendRuntime(MSG.LEADERBOARD_GET, { cohort }),
    getTeams: () => sendRuntime(MSG.TEAMS_GET),

    openOptions() {
      if (chromeApi?.runtime?.openOptionsPage) {
        chromeApi.runtime.openOptionsPage();
      }
    },

    /**
     * Subscribe to active-tab changes and storage updates so the live receipt
     * and cached score refresh smoothly while the Side Panel stays docked.
     */
    subscribe({ onTabChange, onStorageChange } = {}) {
      const tabListener = () => {
        if (typeof onTabChange === 'function') onTabChange();
      };
      const storageListener = (changes, area) => {
        if (area === 'local' && typeof onStorageChange === 'function') {
          onStorageChange(changes);
        }
      };

      chromeApi?.tabs?.onActivated?.addListener?.(tabListener);
      chromeApi?.storage?.onChanged?.addListener?.(storageListener);

      return () => {
        chromeApi?.tabs?.onActivated?.removeListener?.(tabListener);
        chromeApi?.storage?.onChanged?.removeListener?.(storageListener);
      };
    },
  };
}
