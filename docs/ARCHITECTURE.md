# Architecture

`token-score` separates its browser extension into four strict layers adapted from `promptscore`'s `v0.2.1` modular Side Panel architecture, paired with TokenScore's v2 delta telemetry and zero-dependency Node/SQLite server.

## Four-Layer Extension Architecture (`extension/`)

```mermaid
flowchart TD
  App["Layer 4: Thin App Composition\nextension/app/ + sidepanel.html + options.html"]
  Model["Layer 3: Pure Presentation Model\nextension/model/tokenscore-presenter.js + labels.js"]
  UIKit["Layer 1: Shared Chrome Extension UI Kit v0.2.1\nextension/lib/ui-kit/"]
  Services["Layer 2: Host Client & MV3 Service Worker\nextension/services/extension-client.js + background.js"]
  Content["Read-Only Page Telemetry\nextension/content/* -> content_script.js"]
  Server["TokenScore Server\nserver/ + packages/core/"]

  App --> Model
  App --> UIKit
  App --> Services
  Services -. "chrome.runtime / chrome.tabs" .-> Content
  Services -. "HTTPS /v1/* (numbers only)" .-> Server
```

### Enforced Boundary Invariants
| Layer | Path | Allowed | Forbidden |
| :--- | :--- | :--- | :--- |
| **1. Shared UI Kit** | `extension/lib/ui-kit/` | Sibling `ui-kit/` modules + safe DOM APIs | `chrome.*`, `TokenScore`, `PromptScore`, `innerHTML` |
| **2. Telemetry & Services** | `extension/content/`, `extension/services/`, `extension/background.js`, `extension/lib/shared/` | `chrome.*`, page DOM observation (read-only), closed Shadow DOM nudge | Server-only `scoring.js` / `rating.js`, `innerHTML` |
| **3. Pure Model** | `extension/model/` | Pure JS formatting & view-model projection | `document`, `window`, `chrome.*`, `ui-kit/` |
| **4. App Composition** | `extension/app/`, `sidepanel.html`, `options.html` | Wires `services` ↔ `model` ↔ `ui-kit` + Dark Pine / Light Paper CSS tokens | Scoring math, `innerHTML` |

## Reused vs. App-Specific UX Surface
- **Reused verbatim from `promptscore/extension/lib/ui-kit/` (v0.2.1)**: `createPanelHeader`, `createTabBar`, `createNoticeBanner`, `createScoreGaugeCard` (including `value: null` unrated state), `createMetricLedger`, `createDiagnosticList`, `createDataTableAccordion` (with `colAlign` and `{ primary, secondary, tierId }` cells), `createPanelFooter` (with right-aligned `actions`), `createToast`, and `dom.js`.
- **App-specific**: `extension/app/board-view.js` (Cohort Leaderboard), `extension/app/tokenscore.css` (Dark Pine & Light Paper token overrides), `extension/app/options.js` (Settings page), and `extension/content/nudge.js` (closed Shadow DOM coaching notice).

## Privacy & Secrecy Architecture
- **Page-side boundary**: `extension/content/signals.js` reduces text to token counts, FNV-1a hashes, and boolean classifiers inside the browser tab and discards raw strings.
- **Delta crediting (v2)**: `extension/background.js` records a `baseline` on first sighting and merges interaction events across page reloads via `loadId`. See [docs/designs/schema-v2.md](designs/schema-v2.md) and `server/src/session-delta.js`.
- **Anti-gaming secrecy**: `packages/core/src/scoring.js` and `packages/core/src/rating.js` run server-side only and are verified absent from `extension/` by `tests/test_secrecy_guard.mjs` and `scripts/build_content.mjs`.
