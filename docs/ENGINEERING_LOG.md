# Engineering Log

## 2026-12-26 — Initial v0.1.0 build (PromptScore modular bones × TokenScore v0.3.0 business logic)

Built `token-score` from scratch combining PromptScore's 4-layer Chrome MV3
Side Panel architecture + shared `lib/ui-kit/` (`v0.2.1`) with TokenScore's
privacy-preserving v2 delta telemetry, `packages/core/`, and zero-dependency
SQLite server.

Design blueprint: `docs/designs/v0.1.0-architecture.md`.

Key deliverables:
1. **Shared UI Kit Reuse (`extension/lib/ui-kit/`)**:
   - Imported PromptScore's `v0.2.1` `lib/ui-kit/` verbatim (13 factories +
     tokenized CSS) with zero kit modifications.
   - Styled TokenScore's signature **Dark Pine / Light Paper** palette purely
     via `--ext-*` overrides in `extension/app/tokenscore.css`.
2. **Pure Model & Telemetry (`extension/model/`, `extension/content/`, `extension/background.js`)**:
   - Ported TokenScore v0.3.0 telemetry (`adapters.js`, `signals.js`,
     `aggregate.js`, `session.js`, closed Shadow DOM `nudge.js` refactored to
     safe DOM APIs with zero `innerHTML`) and bundled `extension/content_script.js`
     via `scripts/build_content.mjs`.
   - Ported v0.3.0 `background.js` as a native ESM MV3 service worker with
     `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })`,
     v2 baseline/totals store, cross-reload `loadId` event merging, and
     15-minute alarm sync.
   - Created pure `extension/model/tokenscore-presenter.js` & `labels.js`
     (zero DOM, zero `chrome.*`).
3. **Side Panel & Options App (`extension/app/`, `sidepanel.html`, `options.html`)**:
   - Composed all 3 tabs (**Score**, **Board**, **Team**), onboarding
     `NoticeBanner`, unrated `ScoreGaugeCard`, 5-category Breakdown & Live
     Conversation Receipt `MetricLedger`s, `DiagnosticList`, `DataTableAccordion`,
     footer Sync/Theme/Settings actions, and `Toast`.
   - Styled `options.html` with shared `--ext-*` tokens and wired consent,
     nudge threshold, theme preference, server URL + optional host permission,
     account registration/API key reveal, sync, and data clearing.
4. **Visual UX QA Catch & Polish**:
   - Inspected all 7 real Chromium screenshots across Onboarding, Score (Dark
     Pine & Light Paper), Receipt, Board, Team, and Options.
   - Lifted `.ext-toast` from `bottom: 20px` to `bottom: 46px` (in both
     `promptscore` and `token-score` `lib/ui-kit/`) so toasts float cleanly
     above footer action buttons, and added visual section separation in
     `options.html`.

Validation:
- `npm run build:content`: `Built extension/content_script.js (21928 bytes) — secrecy check clean.`
- `npm run test:core`: 21/21 passing (`@tokenscore/core`).
- `npm run test:unit`: 13/13 passing across 6 suites (`test_tokenscore_presenter.mjs`,
  `test_signals_and_aggregate.mjs`, `test_delta_and_background.mjs`, `test_secrecy_guard.mjs`).
- `npm run test:e2e`: All loaded-extension Chromium scenarios passed with zero
  console/page errors (unrated onboarding, auto-register, closed Shadow DOM
  nudge, v2 delta upload with verified zero raw prompt text, 742 Efficient gauge,
  receipt ledger, Dark Pine / Light Paper toggle, Board cohort filter, Team
  accordion, Options page API key reveal/hide).

## 2026-12-26 — Ad-hoc local prototyping server (`server/local/`)

Added a zero-dependency, JSON-persisted localhost server under `server/local/`
so every TokenScore extension workflow (registration, v2 delta uploads, instant
300–850 scoring, cohort leaderboards, and manager team views) can be exercised
locally without deploying Railway or running manual weekly recompute jobs.

Key deliverables:
1. **Local Server & JSON Store (`server/local/`)**:
   - `server/local/store.js`: Atomic JSON file persistence (`server/local/data/store.json`,
     git-ignored), pre-seeded with 6 realistic peers across ChatGPT, Claude,
     Gemini, and Copilot; auto-creates a `"Local Prototyping Team"` with 3 peers
     for every newly registered local user.
   - `server/local/scoring-engine.js`: Reuses real `@tokenscore/core` scoring
     & rating math plus `server/src/session-delta.js` v2 delta crediting,
     recomputing immediately on every upload (`minTurns: 1`).
   - `server/local/index.js`: Full REST API (`/health`, `/`, `/v1/users`,
     `/v1/me`, `/v1/sessions`, `/v1/me/score`, `/v1/leaderboard`, `/v1/teams`,
     `/v1/me/teams`, `/v1/teams/:id`, `/v1/teams/:id/members`, `/v1/admin/recompute`,
     plus `/v1/local/seed` and `/v1/local/reset`), wired to `npm run server:local`.
2. **Options Shortcut & Live Bug Fixes**:
   - Added one-click **Use local (:8787)** button in `extension/options.html`
     and `extension/app/options.js` (`http://127.0.0.1:8787`).
   - Fixed two real UX bugs caught by live Chromium integration testing:
     - `extension/app/sidepanel.js`: Clearing local data now resets the open
       Side Panel's in-memory `cachedScore` to `null` (unrated `—`).
     - `extension/app/options.js`: Clicking **Create my account** now reads
       `#displayName` before `save()` re-renders the form (and **Disconnect**
       clears `displayName`).

Validation:
- `npm run test:all` (build + 21/21 `@tokenscore/core` + 13/13 unit/secrecy +
  `test:server` REST/delta/privacy/team/restart-persistence/reset +
  loaded-extension Chromium E2E including live `server/local` round-trip):
  all passing with zero console/page errors.
