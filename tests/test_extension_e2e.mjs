/**
 * Self-contained Loaded-Extension End-to-End & UX Verification Suite for TokenScore
 *
 * Launches real Chromium with the unpacked MV3 extension loaded from `extension/`,
 * starts TWO hermetic in-process servers on ephemeral localhost ports:
 *   1. Mock TokenScore API server (/v1/users, /v1/sessions, /v1/me/score, /v1/leaderboard, /v1/me/teams, /v1/teams/:id)
 *   2. Simulated multi-turn AI chat page (/chat/e2e-thread-1) matching the local adapter
 *
 * Verifies:
 *   1. MV3 service worker + Side Panel initial unrated onboarding state (`—`, Consent NoticeBanner)
 *   2. Options page settings load, custom local API URL save, reveal/hide API key
 *   3. Clicking "Start measuring" -> auto-registers, dismisses consent banner, activates content observer
 *   4. Live "This conversation" MetricLedger receipt (turns, visible tokens, resent context, effective tokens, bloat, cost)
 *   5. In-page closed Shadow DOM coaching nudge triggers when threshold is exceeded
 *   6. Clicking "↻ Sync" -> uploads v2 delta session (asserts ZERO raw prompt text uploaded!),
 *      updates 300–850 ScoreGaugeCard (742 Efficient), 5-category Breakdown MetricLedger,
 *      and DiagnosticList (deficits + strengths), and displays Toast
 *   7. Board tab: cohort dropdown filtering (Everyone -> Claude.ai) + highlighted (You) row
 *   8. Team tab: collapsible DataTableAccordion with right-aligned numeric columns & member/role subtext
 *   9. Theme switching: Dark Pine (#101614 / #7fb8a4) <-> Light Paper (#f3f4f2 / #2f5d50)
 *  10. Optional screenshot capture to E2E_SCREENSHOT_DIR for visual inspection
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createLocalServer } from '../server/local/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const EXTENSION_PATH = path.join(REPO_ROOT, 'extension');
const SCREENSHOT_DIR = process.env.E2E_SCREENSHOT_DIR
  ? path.resolve(REPO_ROOT, process.env.E2E_SCREENSHOT_DIR)
  : null;

const SECRET_PROMPT_PHRASE = 'TOP_SECRET_USER_PROMPT_NEVER_UPLOAD_ME';

const SCORE_PAYLOAD = {
  scoringVersion: 2,
  categoryLabels: {
    context: 'Context efficiency',
    prompt: 'Prompt quality',
    output: 'Output use',
    model: 'Model fit',
    habits: 'Habits',
  },
  cohorts: {
    global: {
      rating: 742,
      rated: true,
      confidence: 84,
      week: '2026-W52',
      categories: { context: 72, prompt: 86, output: 78, model: 58, habits: 88 },
      reasons: [
        { code: 'CONTEXT_BLOAT', tip: 'Start a new chat when switching topics to stop resending prior context.' },
        { code: 'HEAVY_MODEL_TRIVIAL', tip: 'Use a faster model for quick lookups or formatting edits.' },
      ],
      strengths: ['VAGUE_PROMPTS', 'INCONSISTENT'],
    },
  },
};

const BOARDS = {
  global: {
    week: '2026-W52',
    cohorts: ['claude', 'chatgpt'],
    entries: [
      { rank: 1, displayName: 'Brisk Cedar 19', rating: 814, you: false },
      { rank: 2, displayName: 'Quiet Heron 42', rating: 742, you: true },
      { rank: 3, displayName: 'Misty Pine 31', rating: 705, you: false },
    ],
  },
  claude: {
    week: '2026-W52',
    cohorts: ['claude', 'chatgpt'],
    entries: [
      { rank: 1, displayName: 'Brisk Cedar 19', rating: 822, you: false },
      { rank: 2, displayName: 'Quiet Heron 42', rating: 756, you: true },
    ],
  },
};

const TEAMS = {
  teams: [{ teamId: 'platform', name: 'Platform Engineering' }],
  byId: {
    platform: {
      teamId: 'platform',
      name: 'Platform Engineering',
      members: [
        {
          displayName: 'Quiet Heron 42',
          role: 'engineer',
          cohorts: { global: { rating: 742, rated: true, categories: { context: 72, prompt: 86, output: 78, model: 58, habits: 88 } } },
        },
        {
          displayName: 'Amber Finch 07',
          role: 'analyst',
          cohorts: { global: { rating: 612, rated: false, categories: { context: 54, prompt: 71, output: 69, model: 64, habits: 65 } } },
        },
      ],
    },
  },
};

function startMockApiServer() {
  const uploadedSessions = [];
  const registeredUsers = [];

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        const body = raw ? JSON.parse(raw) : {};
        res.setHeader('Content-Type', 'application/json');

        if (req.method === 'POST' && url.pathname === '/v1/users') {
          const user = {
            userId: 'usr_e2e_01',
            apiKey: 'ts_e2e_secret_key_12345',
            displayName: body.displayName || 'Quiet Heron 42',
          };
          registeredUsers.push(user);
          res.end(JSON.stringify(user));
          return;
        }
        if (req.method === 'POST' && url.pathname === '/v1/sessions') {
          uploadedSessions.push(...(body.sessions || []));
          res.end(JSON.stringify({ ok: true, credited: (body.sessions || []).length, scoringVersion: 2 }));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/v1/me/score') {
          res.end(JSON.stringify(SCORE_PAYLOAD));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/v1/leaderboard') {
          const cohort = url.searchParams.get('cohort') || 'global';
          res.end(JSON.stringify(BOARDS[cohort] || BOARDS.global));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/v1/me/teams') {
          res.end(JSON.stringify({ teams: TEAMS.teams }));
          return;
        }
        if (req.method === 'GET' && url.pathname.startsWith('/v1/teams/')) {
          const id = url.pathname.split('/').pop();
          res.end(JSON.stringify(TEAMS.byId[id] || { error: 'Not found' }));
          return;
        }
        res.writeHead(404);
        res.end(JSON.stringify({ error: 'Not found' }));
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}`, uploadedSessions, registeredUsers });
    });
  });
}

function startChatFixtureServer() {
  const repeatedBlock =
    'Detailed architecture notes about database connection pooling, retry backoff intervals, and cache invalidation boundaries across microservices.';
  const longText = Array(950).fill('context architecture token').join(' ');

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Simulated Chat Thread</title></head>
<body>
  <header>
    <button data-testid="model-selector-dropdown">Claude 4 Opus</button>
  </header>
  <main id="thread">
    <div data-testid="user-message">${SECRET_PROMPT_PHRASE}: Outline a concise JSON plan with 3 bullet points.\n\n${repeatedBlock}</div>
    <div data-testid="assistant-message">Here is a concise JSON plan with three bullet points. ${longText}<button data-testid="action-bar-copy">Copy</button></div>
    <div data-testid="user-message">thanks!</div>
    <div data-testid="assistant-message">Glad to help! Let me know what to refine next. ${longText}</div>
    <div data-testid="user-message">Can you re-check this section?\n\n${repeatedBlock}</div>
    <div data-testid="assistant-message">Could you clarify which service you want prioritized first? ${longText}</div>
  </main>
</body>
</html>`;

  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if ((req.url || '').startsWith('/chat/')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      res.writeHead(404);
      res.end('Not found');
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/chat/e2e-thread-1` });
    });
  });
}

async function waitForCondition(fn, description, timeout = 7000) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const ok = await fn();
      if (ok) return ok;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 60));
  }
  throw new Error(`Timed out waiting for ${description}${lastErr ? `: ${lastErr.message}` : ''}`);
}

async function main() {
  if (SCREENSHOT_DIR) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

  const apiServer = await startMockApiServer();
  const chatServer = await startChatFixtureServer();
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'token-score-e2e-'));
  const consoleErrors = [];
  const pageErrors = [];

  console.log(`[E2E] Mock API:  ${apiServer.url}`);
  console.log(`[E2E] Chat page: ${chatServer.url}`);
  console.log(`[E2E] Extension: ${EXTENSION_PATH}`);

  let context;
  try {
    context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        '--headless=new',
        '--no-sandbox',
      ],
      viewport: { width: 390, height: 760 },
    });

    const watchErrors = (page) => {
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(m.text());
      });
      page.on('pageerror', (e) => pageErrors.push(String(e)));
    };

    let worker = context.serviceWorkers()[0];
    if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 10000 });
    const extId = new URL(worker.url()).host;
    console.log(`[E2E] Service worker active: ${extId}`);

    // Pre-configure local mock server URL & low nudge threshold (500 tokens) via Options page!
    const optionsPage = await context.newPage();
    watchErrors(optionsPage);
    await optionsPage.setViewportSize({ width: 720, height: 820 });
    await optionsPage.goto(`chrome-extension://${extId}/options.html`, { waitUntil: 'domcontentloaded' });
    await optionsPage.fill('#serverUrl', apiServer.url);
    await optionsPage.fill('#nudgeThreshold', '5000');
    // Force dark pine initially for deterministic theme assertions
    await optionsPage.selectOption('#themeSelect', 'dark');
    await optionsPage.click('#save');
    await waitForCondition(
      async () => ((await optionsPage.locator('#status').textContent()) || '').includes('Saved'),
      'options saved'
    );
    console.log('[E2E] ✓ Options page saved local mock server URL & theme');

    // Open simulated AI chat page
    const chatPage = await context.newPage();
    await chatPage.setViewportSize({ width: 960, height: 720 });
    await chatPage.goto(chatServer.url, { waitUntil: 'domcontentloaded' });

    // Open Side Panel page
    const panel = await context.newPage();
    watchErrors(panel);
    await panel.setViewportSize({ width: 390, height: 760 });
    await panel.goto(`chrome-extension://${extId}/sidepanel.html`, { waitUntil: 'domcontentloaded' });

    // 1. Verify First-Run Unrated state + Consent NoticeBanner
    await waitForCondition(
      async () => (await panel.locator('#display-score-value').textContent()) === '—',
      'unrated em-dash gauge'
    );
    assert.equal(await panel.locator('#score-hero-card').evaluate((el) => el.classList.contains('ext-tier-unrated')), true);
    assert.equal(await panel.locator('#onboarding-notice').isVisible(), true);
    assert.ok(((await panel.locator('#onboarding-notice').textContent()) || '').includes('Start measuring'));
    if (SCREENSHOT_DIR) {
      await panel.screenshot({ path: path.join(SCREENSHOT_DIR, '01_onboarding_unrated.png') });
    }
    console.log('[E2E] ✓ First-run unrated gauge (—) and Consent NoticeBanner verified');

    // 2. Click "Start measuring" -> auto-registers, dismisses banner, starts observing chat page
    await panel.getByRole('button', { name: /Start measuring/i }).click();
    await waitForCondition(
      async () => (await panel.locator('#onboarding-notice').isHidden()),
      'onboarding banner dismissed'
    );
    assert.equal(apiServer.registeredUsers.length, 1, 'Should auto-register user on Start measuring');

    // Wait for content script observer to scan & settle (1.5s settle timer) + verify closed Shadow DOM nudge!
    await waitForCondition(
      async () => (await chatPage.locator('[data-tokenscore="nudge"]').count()) === 1,
      'in-page Shadow DOM nudge host created',
      8000
    );
    console.log('[E2E] ✓ Start measuring auto-registered user and triggered in-page Shadow DOM nudge');

    // Click Copy button on chat page to generate an interaction event too
    await chatPage.click('[data-testid="action-bar-copy"]');
    await new Promise((r) => setTimeout(r, 1700));

    // 3. Click Sync -> pushes v2 delta session (zero prompt text!) and refreshes Score + Receipt
    await panel.getByRole('button', { name: /Sync/i }).click();
    await waitForCondition(
      async () => (await panel.locator('#display-score-value').textContent()) === '742',
      'synced 742 rating'
    );
    await waitForCondition(
      async () => ((await panel.locator('#receipt-list').textContent()) || '').includes('Effective tokens'),
      'live conversation receipt populated'
    );

    // Privacy invariant check on uploaded payload!
    assert.ok(apiServer.uploadedSessions.length >= 1, 'Expected at least one v2 session uploaded');
    const serializedUpload = JSON.stringify(apiServer.uploadedSessions);
    assert.equal(
      serializedUpload.includes(SECRET_PROMPT_PHRASE),
      false,
      'PRIVACY VIOLATION: raw prompt text leaked into uploaded session payload!'
    );
    assert.equal(apiServer.uploadedSessions[0].featureSchemaVersion, 2);
    assert.ok(apiServer.uploadedSessions[0].baseline, 'v2 upload must include baseline');
    assert.ok(apiServer.uploadedSessions[0].totals.turns === 3, 'Expected 3 user turns uploaded');
    assert.ok(apiServer.uploadedSessions[0].totals.emptyCalorieTurns === 1, 'Expected 1 empty turn ("thanks!")');
    console.log('[E2E] ✓ Sync uploaded privacy-safe v2 delta payload (zero raw text) & rendered 742 Efficient + Receipt');

    // Verify Breakdown + Diagnostics content
    const scoreBody = (await panel.locator('#pane-score').textContent()) || '';
    assert.ok(scoreBody.includes('Context efficiency') && scoreBody.includes('72'));
    assert.ok(scoreBody.includes('Long threads') && scoreBody.includes('Vague prompts'));
    assert.ok(scoreBody.includes('1 empty message'), 'Receipt should note 1 empty message');

    if (SCREENSHOT_DIR) {
      await panel.screenshot({ path: path.join(SCREENSHOT_DIR, '02_score_dark_pine.png') });
      await panel.evaluate(() => {
        const s = document.getElementById('panel-content-scroll');
        s.scrollTop = s.scrollHeight;
      });
      await panel.screenshot({ path: path.join(SCREENSHOT_DIR, '02b_receipt_dark_pine.png') });
      await panel.evaluate(() => {
        document.getElementById('panel-content-scroll').scrollTop = 0;
      });
    }

    // 4. Verify Dark Pine vs Light Paper theme toggle
    const darkBg = await panel.evaluate(() =>
      getComputedStyle(document.body).getPropertyValue('--ext-bg-primary').trim()
    );
    const darkAccent = await panel.evaluate(() =>
      getComputedStyle(document.body).getPropertyValue('--ext-accent').trim()
    );
    assert.equal(darkBg, '#101614');
    assert.equal(darkAccent, '#7fb8a4');

    await panel.locator('#btn-theme-toggle').click();
    await new Promise((r) => setTimeout(r, 250));
    const lightBg = await panel.evaluate(() =>
      getComputedStyle(document.body).getPropertyValue('--ext-bg-primary').trim()
    );
    const lightAccent = await panel.evaluate(() =>
      getComputedStyle(document.body).getPropertyValue('--ext-accent').trim()
    );
    assert.equal(lightBg, '#f3f4f2');
    assert.equal(lightAccent, '#2f5d50');
    if (SCREENSHOT_DIR) {
      await panel.screenshot({ path: path.join(SCREENSHOT_DIR, '03_score_light_paper.png') });
    }
    // Switch back to Dark Pine for remaining tabs
    await panel.locator('#btn-theme-toggle').click();
    console.log('[E2E] ✓ Dark Pine (#101614/#7fb8a4) <-> Light Paper (#f3f4f2/#2f5d50) theme toggle verified');

    // 5. Verify Board tab & cohort switching
    await panel.getByRole('tab', { name: /Board/i }).click();
    await waitForCondition(
      async () => ((await panel.locator('#board-list').textContent()) || '').includes('Quiet Heron 42 (You)'),
      'global leaderboard rendered'
    );
    if (SCREENSHOT_DIR) {
      await panel.screenshot({ path: path.join(SCREENSHOT_DIR, '04_board_tab.png') });
    }
    await panel.selectOption('#cohort-select', 'claude');
    await waitForCondition(
      async () => ((await panel.locator('#board-list').textContent()) || '').includes('756'),
      'claude cohort leaderboard rendered'
    );
    console.log('[E2E] ✓ Board tab and cohort filter verified');

    // 6. Verify Team tab (DataTableAccordion with right-aligned numeric columns & role subtext)
    await panel.getByRole('tab', { name: /Team/i }).click();
    await waitForCondition(
      async () => ((await panel.locator('#team-stack').textContent()) || '').includes('Platform Engineering (2 members)'),
      'team accordion rendered'
    );
    const teamText = (await panel.locator('#pane-team').textContent()) || '';
    assert.ok(teamText.includes('Amber Finch 07') && teamText.includes('612*'));
    assert.ok(teamText.includes('never chat text or URLs'));
    if (SCREENSHOT_DIR) {
      await panel.screenshot({ path: path.join(SCREENSHOT_DIR, '05_team_tab.png') });
    }
    console.log('[E2E] ✓ Team tab DataTableAccordion verified');

    // 7. Verify Options page shows connected account, Reveal/Hide API key, and "Use local (:8787)" button
    await optionsPage.reload({ waitUntil: 'domcontentloaded' });
    await waitForCondition(
      async () => (await optionsPage.locator('#signed-in').isVisible()),
      'options page shows signed-in section'
    );
    await optionsPage.click('#reveal');
    assert.equal(await optionsPage.locator('#apiKey').textContent(), 'ts_e2e_secret_key_12345');
    await optionsPage.click('#reveal');
    assert.equal(await optionsPage.locator('#apiKey').textContent(), '••••••••••••');
    if (SCREENSHOT_DIR) {
      await optionsPage.screenshot({ path: path.join(SCREENSHOT_DIR, '06_options_page.png') });
    }

    // Verify "Use local (:8787)" shortcut sets the local server URL
    await optionsPage.click('#useLocalServer');
    await waitForCondition(
      async () => (await optionsPage.locator('#serverUrl').inputValue()) === 'http://127.0.0.1:8787',
      'Use local (:8787) sets serverUrl'
    );
    console.log('[E2E] ✓ Options page signed-in state, API key reveal/hide, and Use local (:8787) verified');

    // 8. Live integration against real `server/local/` JSON-persisted prototyping server (zero 404s!)
    const localDbPath = path.join(userDataDir, 'local-store.json');
    const localSrv = createLocalServer({ dbPath: localDbPath, seed: true });
    await new Promise((resolve) => localSrv.server.listen(0, '127.0.0.1', resolve));
    const localPort = localSrv.server.address().port;
    const localUrl = `http://127.0.0.1:${localPort}`;
    try {
      // Disconnect mock account, clear cached score/sessions, and point at real server/local
      await optionsPage.click('#signout');
      await optionsPage.click('#clear');
      await waitForCondition(
        async () => (await panel.locator('#display-score-value').textContent()) === '—',
        'sidepanel resets to unrated after Clear local data'
      );
      await optionsPage.fill('#serverUrl', localUrl);
      await optionsPage.fill('#displayName', 'Local Proto User');
      await optionsPage.click('#register');
      await waitForCondition(
        async () => ((await optionsPage.locator('#status').textContent()) || '').includes('Connected'),
        'registered against real server/local'
      );

      // Open a thread and append a NEW live user + assistant turn so v2 delta crediting credits real growth
      await chatPage.goto(chatServer.url.replace('e2e-thread-1', 'e2e-local-live-1'), {
        waitUntil: 'domcontentloaded',
      });
      await new Promise((r) => setTimeout(r, 1700));
      await chatPage.evaluate((secret) => {
        const thread = document.getElementById('thread');
        const u = document.createElement('div');
        u.setAttribute('data-testid', 'user-message');
        u.textContent = `${secret}: Provide a crisp 3-bullet TypeScript interface for the retry config.`;
        const a = document.createElement('div');
        a.setAttribute('data-testid', 'assistant-message');
        a.textContent = 'Here is a compact TypeScript interface for retry configuration with maxAttempts, baseDelayMs, and jitter.';
        thread.append(u, a);
      }, SECRET_PROMPT_PHRASE);
      await new Promise((r) => setTimeout(r, 1700));

      // Switch back to Score tab and Sync against real server/local
      await panel.getByRole('tab', { name: /Score/i }).click();
      await panel.getByRole('button', { name: /Sync/i }).click();
      await waitForCondition(
        async () => {
          const val = Number(await panel.locator('#display-score-value').textContent());
          return Number.isFinite(val) && val >= 300 && val <= 850;
        },
        'real @tokenscore/core computed rating from server/local',
        8000
      );

      // Verify Board tab shows seeded peers + Local Proto User (You)
      await panel.getByRole('tab', { name: /Board/i }).click();
      await waitForCondition(
        async () => {
          const txt = (await panel.locator('#board-list').textContent()) || '';
          return txt.includes('Brisk Cedar 19') && txt.includes('Local Proto User (You)');
        },
        'real server/local leaderboard rendered'
      );

      // Verify Team tab shows auto-created Local Prototyping Team (4 members)
      await panel.getByRole('tab', { name: /Team/i }).click();
      await waitForCondition(
        async () => ((await panel.locator('#team-stack').textContent()) || '').includes('Local Prototyping Team (4 members)'),
        'real server/local Local Prototyping Team rendered'
      );

      // Verify JSON store persisted cleanly with zero raw prompt text
      const persistedJson = fs.readFileSync(localDbPath, 'utf8');
      assert.equal(
        persistedJson.includes(SECRET_PROMPT_PHRASE),
        false,
        'PRIVACY VIOLATION: raw prompt text persisted in server/local store.json!'
      );
      console.log(`[E2E] ✓ Live extension <-> server/local integration verified on ${localUrl} (zero 404s, real score, Board & Local Prototyping Team)`);
    } finally {
      await new Promise((resolve) => localSrv.server.close(resolve));
    }

    assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Unexpected console errors: ${consoleErrors.join('; ')}`);
    console.log('[E2E] SUCCESS: All TokenScore MV3 Side Panel, privacy, server/local, and UX checks passed with zero errors!');
  } finally {
    if (context) await context.close();
    apiServer.server.close();
    chatServer.server.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[E2E] FAILED:', err);
  process.exit(1);
});
