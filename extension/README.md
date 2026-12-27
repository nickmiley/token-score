# TokenScore Chrome Side Panel Extension (`v0.1.0`)

An MV3 Side Panel extension measuring live AI token efficiency across ChatGPT, Claude, Gemini, and Copilot while keeping all prompt and reply text strictly inside your browser tab.

## Features
- **300–850 Efficiency Gauge**: Radial credit-score gauge with 4 tiers (`Wasteful`, `Fair`, `Efficient`, `Lean`), unrated first-run state (`—`), and weekly cohort confidence.
- **28-Day Breakdown & Diagnostics**: Dotted-leader category ledger + plain-English deficits ("What is holding it back") and strengths.
- **Live Conversation Receipt**: Real-time turn count, visible tokens, resent context tokens, effective total, bloat multiplier (`×N.N`), and illustrative list-price estimate.
- **Board & Team Views**: Platform cohort leaderboards and collapsible manager team tables (aggregate scores only—never chat text).
- **Dark Pine & Light Paper Themes**: Live theme toggle in the footer (persisted in `chrome.storage.local` with `prefers-color-scheme` default).
- **In-Page Coaching Nudge**: Isolated closed Shadow DOM notice when a conversation crosses your configured token threshold.

## Unpacked Installation
1. Go to `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this `extension/` directory.
3. Click the **TokenScore** toolbar icon to dock the Side Panel beside your chat window.

## Developer Prerequisites & Commands
- Node.js `22.13+` (`npm install`)
- Playwright Chromium (`npx playwright install chromium`)

```bash
npm run build:content   # Re-bundle extension/content/entry.js -> extension/content_script.js
npm run test:core       # @tokenscore/core pure tests
npm run test:unit       # Presenter, signals/aggregate, v2 delta/background, and secrecy guards
npm run test:e2e        # Loaded-extension Chromium E2E suite (mock API + simulated chat + nudge)
npm run test:all        # Full pipeline
```
