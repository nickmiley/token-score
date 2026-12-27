/**
 * Per-page Session tracker and DOM/interaction observers (v2 delta schema).
 */

import { EVENT_COUNTERS, fnv1a, zeros } from '../lib/shared/protocol.js';
import { modelTier } from './adapters.js';
import { aggregate } from './aggregate.js';
import { analyzeMessage, estimateTokens } from './signals.js';

const SETTLE_MS = 1500;

export class Session {
  /** @param {object} adapter @param {(snapshot: object) => void} onSettled */
  constructor(adapter, onSettled) {
    this.adapter = adapter;
    this.onSettled = onSettled;
    this.cache = new WeakMap();
    this.elements = [];
    this.stats = [];
    this.nudged = false;
    this.settleTimer = undefined;
    this.reset(new URL(location.href), false);
  }

  reset(url, bornHere) {
    this.rawId = this.adapter.conversationId(url);
    this.inProject = this.adapter.inProject(url);
    this.bornHere = bornHere;
    this.loadId = crypto.randomUUID();
    this.events = zeros(EVENT_COUNTERS);
    this.elements = [];
    this.stats = [];
    this.nudged = false;
  }

  get conversationId() {
    return this.rawId ? `${this.adapter.id}:${fnv1a(this.rawId).toString(16)}` : null;
  }

  navigate(url) {
    const id = this.adapter.conversationId(url);
    if (id === this.rawId) return;
    if (this.rawId === null && this.stats.length) {
      this.rawId = id;
      this.inProject = this.adapter.inProject(url);
      this.bornHere = true;
      this.schedule();
      return;
    }
    this.reset(url, false);
  }

  sync(elements, changed) {
    let dirty = elements.length !== this.elements.length;
    const stats = new Array(elements.length);
    elements.forEach((el, i) => {
      let entry = this.cache.get(el);
      if (!entry || changed.has(el)) {
        const text = el.textContent ?? '';
        const hash = fnv1a(text);
        if (!entry || entry.len !== text.length || entry.hash !== hash) {
          const role = el.matches(this.adapter.userMessage) ? 'user' : 'assistant';
          entry = { len: text.length, hash, stats: analyzeMessage(role, text) };
          this.cache.set(el, entry);
          dirty = true;
        }
      } else if (this.elements[i] !== el) {
        dirty = true;
      }
      stats[i] = entry.stats;
    });
    this.elements = elements;
    this.stats = stats;
    if (dirty) this.schedule();
  }

  schedule() {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => {
      const snap = this.snapshot();
      if (snap) this.onSettled(snap);
    }, SETTLE_MS);
  }

  snapshot() {
    const conversationId = this.conversationId;
    if (!conversationId || !this.stats.length) return null;
    const label = this.adapter.modelLabel
      ? document.querySelector(this.adapter.modelLabel)?.textContent
      : null;
    const tier = modelTier(label);
    const { counters, firstTurnUserTokens } = aggregate(this.stats, tier);
    return {
      conversationId,
      platform: this.adapter.id,
      modelTier: tier,
      inProject: this.inProject,
      bornHere: this.bornHere,
      loadId: this.loadId,
      observedAt: Date.now(),
      firstTurnUserTokens,
      counters,
      events: { ...this.events },
    };
  }

  assistantMessageFor(el) {
    const direct = el.closest(this.adapter.assistantMessage);
    if (direct) return direct;
    let best = null;
    for (const m of this.elements) {
      if (!m.matches(this.adapter.assistantMessage)) continue;
      if (m.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) best = m;
      else break;
    }
    return best;
  }

  recordCopy(messageEl, selectedText) {
    const stats = messageEl && this.cache.get(messageEl)?.stats;
    if (!stats) return;
    this.events.copyEvents++;
    this.events.copiedTokens += selectedText
      ? Math.min(stats.tokens, estimateTokens(selectedText))
      : stats.tokens;
    this.schedule();
  }

  recordEvent(name) {
    this.events[name]++;
    this.schedule();
  }
}

const idle =
  typeof requestIdleCallback === 'function'
    ? (fn) => requestIdleCallback(fn, { timeout: 500 })
    : (fn) => setTimeout(fn, 200);

export function observeConversation(adapter, { onScan, onNavigate }) {
  const selector = `${adapter.userMessage}, ${adapter.assistantMessage}`;
  let changed = new Set();
  let pending = false;
  let href = location.href;

  const scan = () => {
    pending = false;
    if (location.href !== href) {
      href = location.href;
      onNavigate(new URL(href));
    }
    const batch = changed;
    changed = new Set();
    onScan(Array.from(document.querySelectorAll(selector)), batch);
  };
  const request = () => {
    if (!pending) {
      pending = true;
      idle(scan);
    }
  };

  const mo = new MutationObserver((records) => {
    for (const r of records) {
      const node = r.target.nodeType === Node.ELEMENT_NODE ? r.target : r.target.parentElement;
      const msg = node?.closest(selector);
      if (msg) changed.add(msg);
    }
    request();
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  const onVisible = () => {
    if (document.visibilityState === 'visible') request();
  };
  document.addEventListener('visibilitychange', onVisible);
  request();
  return () => {
    mo.disconnect();
    document.removeEventListener('visibilitychange', onVisible);
  };
}

export function observeEvents(adapter, session) {
  const onClick = (e) => {
    const el = e.target instanceof Element ? e.target : e.target?.parentElement;
    if (!el) return;
    if (adapter.copyButton && el.closest(adapter.copyButton)) {
      session.recordCopy(session.assistantMessageFor(el));
    } else if (adapter.regenerateButton && el.closest(adapter.regenerateButton)) {
      session.recordEvent('regenerations');
    } else if (adapter.stopButton && el.closest(adapter.stopButton)) {
      session.recordEvent('stops');
    } else if (adapter.editButton && el.closest(adapter.editButton)) {
      session.recordEvent('edits');
    }
  };

  const onCopy = () => {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString();
    if (text.length < 20) return;
    const node = sel.anchorNode;
    const msg =
      (node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement)?.closest(
        adapter.assistantMessage
      ) ?? null;
    if (msg) session.recordCopy(msg, text);
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('copy', onCopy, true);
  return () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('copy', onCopy, true);
  };
}
