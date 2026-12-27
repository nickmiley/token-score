# TokenScore (`token-score`)

A 300–850 credit score and live conversation receipt for how efficiently you spend AI tokens across **ChatGPT, Claude, Gemini, and Copilot**, rendered inside Chrome's native **Side Panel**.

`token-score` combines:
- The **4-layer modular MV3 Side Panel architecture and shared `lib/ui-kit/` (v0.2.1)** pioneered in `promptscore`, rebranded in TokenScore's **Dark Pine / Light Paper** palette.
- TokenScore's **v0.3.0 privacy-preserving telemetry & delta-based crediting** (`baseline` + `totals`, cross-reload `loadId` event merging, closed Shadow DOM coaching nudge, and zero-dependency SQLite server).

---

## Repository Structure

```text
token-score/
├── extension/              Directly loadable unpacked MV3 Side Panel extension
│   ├── manifest.json       MV3 Side Panel + options_page + icons
│   ├── sidepanel.html      Minimal ES-module shell
│   ├── options.html        Settings page (consent, nudge threshold, theme, server, API key)
│   ├── background.js       ESM service worker (openPanelOnActionClick, v2 delta store, alarms sync)
│   ├── content_script.js   Bundled IIFE content script (reproducible via `npm run build:content`)
│   ├── content/            Modular read-only page telemetry (adapters, signals, aggregate, session, nudge)
│   ├── lib/ui-kit/         Shared Chrome Extension UI Kit v0.2.1 (13 factories, zero chrome.*, zero innerHTML)
│   ├── lib/shared/         Protocol constants, v2 version stamps, counter keys, storage helpers
│   ├── model/              Pure view-model presenter & labels (zero DOM, zero chrome.*)
│   ├── services/           Injectable Chrome runtime/tabs/storage client
│   └── app/                Thin composition (tokenscore.css, board-view.js, sidepanel-view.js, sidepanel.js, options.js)
├── packages/core/          Pure server-side scoring, rating, tokenizer, text & feature library
├── server/                 Zero-dependency Node HTTP + SQLite API server & v2 delta crediting
│   └── local/              Ad-hoc localhost prototyping server persisted to JSON (`server/local/data/store.json`)
├── scripts/                `build_content.mjs` (esbuild IIFE bundler + secrecy check)
├── tests/                  Unit, delta, secrecy guard, and loaded-extension Chromium E2E suites
└── docs/                   Architecture guide, design doc, v2 upload schema, and engineering log
```

---

## Quick Start

### Load the Extension in Chrome (End Users)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select `extension/`.
3. Pin **TokenScore** and click the toolbar icon to open the Side Panel.
4. Click **Start measuring** to opt in (and auto-connect with an anonymous handle like `Quiet Heron 42`).

### Develop & Test Locally (Requires Node 22.13+)

```bash
npm install
npx playwright install chromium

# Rebuild extension/content_script.js from extension/content/*
npm run build:content

# Run all tests (build + core + unit/delta/secrecy + loaded-extension Chromium E2E)
npm run test:all

# Start the ad-hoc local prototyping server on http://127.0.0.1:8787
# (JSON-persisted at server/local/data/store.json, pre-seeded peers + instant scoring + Local Prototyping Team)
npm run server:local

# Or start the production SQLite server on :8787
TOKENSCORE_ADMIN_TOKEN=change-me npm run server
```

To point the loaded Chrome extension at the local prototyping server, open **TokenScore Settings** (gear icon in the Side Panel footer), click **Use local (:8787)**, and then click **Start measuring** (or **Create my account**). See [server/local/README.md](server/local/README.md) for reset/seed endpoints and environment variables.

---

## Privacy & Secrecy Boundaries

- **Zero prompt text leaves your browser**: Only numeric `ConversationFeatures` counters (`totals` + `baseline`), coarse `modelTier`, `inProject` flag, and a hashed `conversationId` are uploaded.
- **Opt-in by default**: Nothing is observed until you click **Start measuring** (or enable measuring in Settings). Turning it off disconnects the `MutationObserver` immediately.
- **Server-only scoring**: `packages/core/src/scoring.js` and `rating.js` (`CATEGORY_WEIGHTS`) are never imported anywhere under `extension/` (enforced by `scripts/build_content.mjs` and `tests/test_secrecy_guard.mjs`).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/designs/v0.1.0-architecture.md](docs/designs/v0.1.0-architecture.md) for full details.
