/**
 * Content script entry point (bundled to extension/content_script.js via scripts/build_content.mjs).
 * Observes supported AI chat surfaces only when `settings.enabled` is true.
 */

import { MSG, getSettings, send } from '../lib/shared/protocol.js';
import { adapterFor } from './adapters.js';
import { showNudge } from './nudge.js';
import { Session, observeConversation, observeEvents } from './session.js';

if (!window.__TOKENSCORE_INJECTED__) {
  window.__TOKENSCORE_INJECTED__ = true;

  const adapter = adapterFor(location.hostname);
  if (adapter) {
    let settings = null;
    let session = null;
    let teardown = [];

    const start = () => {
      if (session) return;
      session = new Session(adapter, (snap) => {
        send(MSG.SESSION_UPSERT, { snapshot: snap }).catch(() => {});
        if (
          settings?.nudges &&
          !session.nudged &&
          snap.counters.contextTokens >= settings.nudgeThreshold
        ) {
          session.nudged = true;
          showNudge(snap.counters.contextTokens);
        }
      });
      teardown = [
        observeConversation(adapter, {
          onScan: (els, changed) => session?.sync(els, changed),
          onNavigate: (url) => session?.navigate(url),
        }),
        observeEvents(adapter, session),
      ];
      setTimeout(() => {
        if (session?.rawId && session.stats.length === 0) {
          console.warn(
            `[TokenScore] No messages recognised on ${adapter.id}. Selectors in extension/content/adapters.js may need updating.`
          );
        }
      }, 15_000);
    };

    const stop = () => {
      for (const fn of teardown) fn();
      teardown = [];
      session = null;
    };

    chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
      if (msg?.type === MSG.RECEIPT_GET) {
        reply(session?.snapshot() ?? null);
        return true;
      }
      return false;
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      const was = Boolean(settings?.enabled);
      settings = changes.settings.newValue;
      if (settings?.enabled && !was) start();
      else if (!settings?.enabled && was) stop();
    });

    getSettings().then((s) => {
      settings = s;
      if (s.enabled) start();
    });
  }
}
