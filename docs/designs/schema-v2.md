# Upload schema, featureSchemaVersion 2

Sent by the extension in `POST /v1/sessions { sessions: [...] }`, one object per conversation that changed since the last sync.

```jsonc
{
  "conversationId": "chatgpt:9f3a1c2b",   // `${platform}:${fnv1a(providerId)}`; provider id never leaves the browser
  "platform": "chatgpt",                  // chatgpt | claude | gemini | copilot
  "modelTier": "heavy",                   // light | standard | heavy | unknown
  "inProject": false,
  "firstObservedAt": 1759600000000,       // when the extension first saw this thread (NOT when the thread was created)
  "updatedAt": 1759603600000,
  "firstTurnUserTokens": 42,
  "totals":   { /* cumulative counters for the whole visible thread, incl. events */ },
  "baseline": { /* counters at first observation; all zero if the thread was created while observed */ },
  "extensionVersion": "0.3.0",
  "featureSchemaVersion": 2,
  "tokenEstimatorVersion": 1,
  "scoringVersion": 2                     // echo of the last /v1/me/score; null before first score
}
```

Counter keys are listed in `src/shared.js` (`TEXT_COUNTERS` + `EVENT_COUNTERS`) and mirrored in `server/src/session-delta.js`.

## Why totals + baseline, not deltas from the client

* Text counters are recomputed from the DOM on every scan, so the client cannot know what it already reported if a sync failed. Cumulative totals are idempotent; the server keeps the watermark.
* The baseline is the one thing only the client knows: what was already there when it started looking. The server credits `totals − max(lastSeen, baseline)`, so pre-install history, reopened old threads, and plain re-scans credit nothing.

## Changes from v1

| v1 (flat)                | v2                                   |
|--------------------------|--------------------------------------|
| `startedAt`              | `firstObservedAt` (renamed, honest)  |
| counters at top level    | `totals.*`                           |
| —                        | `baseline.*`                         |
| —                        | four version fields                  |
| events reset on reload   | events merged across reloads (`loadId`) |

`server/src/session-delta.js#normalize` still accepts v1 uploads; their first sighting is treated as `baseline = totals`.
