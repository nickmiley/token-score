/**
 * Unit tests for v2 delta/baseline crediting across extension/background.js
 * and server/src/session-delta.js (ported & expanded from v0.3.0 delta suite).
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { credit, normalize } from '../server/src/session-delta.js';

const store = {};
let onMessageListener = null;

globalThis.chrome = {
  sidePanel: { setPanelBehavior: async () => {} },
  storage: {
    local: {
      get: async (keys) =>
        Array.isArray(keys)
          ? Object.fromEntries(keys.map((k) => [k, store[k]]))
          : { [keys]: store[keys] },
      set: async (obj) => Object.assign(store, obj),
      remove: async (k) => {
        delete store[k];
      },
    },
  },
  runtime: {
    onInstalled: { addListener() {} },
    onMessage: {
      addListener(fn) {
        onMessageListener = fn;
      },
    },
    getManifest: () => ({ version: '0.1.0' }),
  },
  alarms: { create() {}, onAlarm: { addListener() {} } },
};

await import('../extension/background.js');

const call = (msg) => new Promise((resolve) => onMessageListener(msg, null, resolve));

const snap = (over) => ({
  conversationId: 'chatgpt:abc',
  platform: 'chatgpt',
  modelTier: 'standard',
  inProject: false,
  bornHere: false,
  loadId: 'L1',
  observedAt: 1,
  firstTurnUserTokens: 5,
  counters: { turns: 10, userTokens: 1000, effectiveTokens: 5000 },
  events: { regenerations: 2 },
  ...over,
});

describe('v2 baseline, cross-reload loadId event merging, and server delta credit', () => {
  it('fixes baseline on first sight, merges events across reloads, and credits only growth', async () => {
    // 1. Old conversation first seen with 10 turns -> baseline = those totals.
    await call({ type: 'session:upsert', snapshot: snap({}) });
    let rec = store.sessions['chatgpt:abc'];
    assert.equal(rec.baseline.turns, 10);
    assert.equal(rec.baseline.regenerations, 0);
    assert.equal(rec.upload.totals.regenerations, 2);

    // 2. Reload page (new loadId), regenerate once more -> 3 total, not 1.
    await call({
      type: 'session:upsert',
      snapshot: snap({
        loadId: 'L2',
        events: { regenerations: 1 },
        counters: { turns: 12, userTokens: 1300, effectiveTokens: 7000 },
      }),
    });
    rec = store.sessions['chatgpt:abc'];
    assert.equal(rec.upload.totals.regenerations, 3);
    assert.equal(rec.baseline.turns, 10);

    // 3. Same load reports again (idempotent) -> still 3.
    await call({
      type: 'session:upsert',
      snapshot: snap({
        loadId: 'L2',
        events: { regenerations: 1 },
        counters: { turns: 12, userTokens: 1300, effectiveTokens: 7000 },
      }),
    });
    assert.equal(store.sessions['chatgpt:abc'].upload.totals.regenerations, 3);

    // 4. Born-here conversation -> zero baseline.
    await call({
      type: 'session:upsert',
      snapshot: snap({
        conversationId: 'chatgpt:new',
        bornHere: true,
        counters: { turns: 1 },
      }),
    });
    assert.equal(store.sessions['chatgpt:new'].baseline.turns, 0);

    // 5. Server credit computes delta beyond max(lastSeen, baseline).
    const up = normalize({ ...store.sessions['chatgpt:abc'].upload, featureSchemaVersion: 2 });
    let r = credit(up, null);
    assert.equal(r.delta.turns, 2);
    assert.equal(r.delta.regenerations, 3);
    assert.equal(r.delta.userTokens, 300);

    // Re-scan credits nothing
    r = credit(up, r.lastSeen);
    assert.ok(Object.values(r.delta).every((v) => v === 0));

    // Deleted turn clamps delta to 0 and keeps high-water mark
    const shrunk = { ...up, totals: { ...up.totals, turns: 11 } };
    r = credit(shrunk, r.lastSeen);
    assert.equal(r.delta.turns, 0);
    assert.equal(r.lastSeen.turns, 12);

    // Legacy v1 upload first sighting credits nothing
    r = credit(
      normalize({
        conversationId: 'x',
        platform: 'claude',
        turns: 50,
        userTokens: 9000,
        startedAt: 1,
        updatedAt: 2,
      }),
      null
    );
    assert.ok(Object.values(r.delta).every((v) => v === 0));
  });
});
