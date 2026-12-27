/**
 * Unit tests for extension/model/tokenscore-presenter.js & labels.js
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  classifyEfficiencyBand,
  estimateListPrice,
  getPlatformLabel,
} from '../extension/model/labels.js';
import {
  buildBoardViewModel,
  buildHeaderStatus,
  buildOnboardingViewModel,
  buildReceiptViewModel,
  buildScoreViewModel,
  buildTeamViewModels,
  formatSyncTimestamp,
} from '../extension/model/tokenscore-presenter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

describe('labels.js', () => {
  it('classifies 300-850 scores into 4 efficiency bands or null when unrated', () => {
    assert.equal(classifyEfficiencyBand(null), null);
    assert.equal(classifyEfficiencyBand(undefined), null);
    assert.equal(classifyEfficiencyBand(300)?.tierId, 'tier-1');
    assert.equal(classifyEfficiencyBand(499)?.label, 'Wasteful');
    assert.equal(classifyEfficiencyBand(500)?.tierId, 'tier-2');
    assert.equal(classifyEfficiencyBand(649)?.label, 'Fair');
    assert.equal(classifyEfficiencyBand(650)?.tierId, 'tier-3');
    assert.equal(classifyEfficiencyBand(749)?.label, 'Efficient');
    assert.equal(classifyEfficiencyBand(750)?.tierId, 'tier-4');
    assert.equal(classifyEfficiencyBand(850)?.label, 'Lean');
  });

  it('estimates illustrative list price per platform', () => {
    const cost = estimateListPrice('claude', { effectiveTokens: 100_000, assistantTokens: 20_000 });
    // 80k input * $3/M ($0.24) + 20k output * $15/M ($0.30) = $0.54
    assert.ok(Math.abs(cost - 0.54) < 1e-6);
    assert.equal(getPlatformLabel('claude'), 'Claude.ai');
    assert.equal(getPlatformLabel('chatgpt'), 'ChatGPT');
  });
});

describe('tokenscore-presenter.js', () => {
  it('derives header status and onboarding banners accurately across states', () => {
    assert.deepEqual(buildHeaderStatus({ enabled: false, apiKey: '' }, null), {
      statusText: 'Not Measuring',
      statusTone: 'warning',
    });
    const consent = buildOnboardingViewModel({ enabled: false, apiKey: '' });
    assert.equal(consent.mode, 'consent');
    assert.equal(consent.hidden, false);

    assert.deepEqual(buildHeaderStatus({ enabled: true, apiKey: '' }, null), {
      statusText: 'Local Only',
      statusTone: 'warning',
    });
    const signin = buildOnboardingViewModel({ enabled: true, apiKey: '' }, { errorText: 'offline' });
    assert.equal(signin.mode, 'signin');
    assert.equal(signin.errorText, 'offline');

    const connected = buildOnboardingViewModel({ enabled: true, apiKey: 'ts_123' });
    assert.equal(connected.hidden, true);
    assert.deepEqual(
      buildHeaderStatus(
        { enabled: true, apiKey: 'ts_123' },
        { cohorts: { global: { rated: true, confidence: 84, week: '2026-W52' } } }
      ),
      { statusText: 'W52 • 84% conf', statusTone: 'active' }
    );
  });

  it('projects unrated, provisional, and rated score payloads cleanly', () => {
    const unrated = buildScoreViewModel(null);
    assert.equal(unrated.gauge.value, null);
    assert.equal(unrated.gauge.tierId, 'unrated');
    assert.equal(unrated.breakdown.rows.length, 0);
    assert.equal(unrated.diagnostics.items.length, 0);

    const rated = buildScoreViewModel({
      categoryLabels: {
        context: 'Context efficiency',
        prompt: 'Prompt quality',
        output: 'Output use',
      },
      cohorts: {
        global: {
          rating: 742,
          rated: true,
          confidence: 84,
          week: '2026-W52',
          categories: { context: 52, prompt: 88, output: 74 },
          reasons: [{ code: 'CONTEXT_BLOAT', tip: 'Start fresh threads.' }],
          strengths: ['VAGUE_PROMPTS'],
        },
      },
    });

    assert.equal(rated.gauge.value, 742);
    assert.equal(rated.gauge.tierId, 'tier-3');
    assert.equal(rated.gauge.bandTitle, 'Efficient');
    assert.equal(rated.breakdown.rows[0].tone, 'low');
    assert.equal(rated.breakdown.rows[1].tone, 'high');
    assert.equal(rated.breakdown.rows[2].tone, '');
    assert.equal(rated.diagnostics.items[0].kind, 'deficit');
    assert.equal(rated.diagnostics.items[0].heading, 'Long threads');
    assert.equal(rated.diagnostics.items[1].kind, 'credit');
    assert.equal(rated.diagnostics.items[1].heading, 'Vague prompts');

    // Strictly JSON serializable
    assert.deepEqual(JSON.parse(JSON.stringify(rated)), rated);
  });

  it('projects live conversation receipts with bloat ratio, cost, and waste notes', () => {
    const empty = buildReceiptViewModel(null);
    assert.equal(empty.rows.length, 0);
    assert.ok(empty.emptyText.includes('Open a chat'));

    const receipt = buildReceiptViewModel({
      platform: 'claude',
      counters: {
        turns: 10,
        assistantMessages: 10,
        visibleTokens: 10_000,
        effectiveTokens: 45_000,
        assistantTokens: 5_000,
        emptyCalorieTurns: 2,
        nearDuplicatePrompts: 1,
        repastedTokens: 600,
      },
    });
    assert.equal(receipt.badge, 'Claude.ai');
    assert.equal(receipt.rows.length, 5);
    assert.equal(receipt.rows[3].tone, 'low'); // 35k resent > 2x 10k visible
    assert.equal(receipt.rows[4].isTotal, true);
    assert.ok(receipt.rows[4].sub.includes('×4.5'));
    assert.ok(receipt.rows[4].sub.includes('2 empty messages'));
    assert.ok(receipt.rows[4].sub.includes('1 repeated prompt'));
    assert.ok(receipt.rows[4].sub.includes('600 re-pasted tokens'));
  });

  it('projects cohort leaderboard and manager team accordion tables', () => {
    const board = buildBoardViewModel(
      {
        week: '2026-W52',
        cohorts: ['claude', 'chatgpt'],
        entries: [
          { rank: 1, displayName: 'Brisk Cedar 19', rating: 814, you: false },
          { rank: 2, displayName: 'Quiet Heron 42', rating: 742, you: true },
        ],
      },
      'global'
    );
    assert.equal(board.cohorts.length, 3);
    assert.equal(board.entries[1].name, 'Quiet Heron 42 (You)');
    assert.equal(board.entries[1].you, true);

    const teams = buildTeamViewModels(
      {
        teams: [
          {
            teamId: 't1',
            name: 'Platform',
            members: [
              {
                displayName: 'Quiet Heron 42',
                role: 'engineer',
                cohorts: { global: { rating: 742, rated: true, categories: { ctx: 72 } } },
              },
              {
                displayName: 'Amber Finch 07',
                role: 'analyst',
                cohorts: { global: { rating: 612, rated: false, categories: { ctx: 54 } } },
              },
            ],
          },
        ],
      },
      { ctx: 'Context efficiency' }
    );
    assert.equal(teams.tables.length, 1);
    assert.equal(teams.tables[0].summary, 'Platform (2 members)');
    assert.deepEqual(teams.tables[0].colAlign, ['left', 'right', 'right']);
    assert.equal(teams.tables[0].rows[1][1].primary, '612*');
    assert.equal(teams.tables[0].rows[1][1].tierId, 'tier-2');

    assert.equal(formatSyncTimestamp(null), 'Not synced yet');
    assert.equal(formatSyncTimestamp(1_000_000, 1_000_000), 'Updated just now');
    assert.equal(formatSyncTimestamp(1_000_000, 1_300_000), 'Updated 5 min ago');
  });

  it('enforces pure module boundary (zero DOM, chrome.*, or ui-kit imports)', () => {
    const code = fs
      .readFileSync(path.join(REPO_ROOT, 'extension/model/tokenscore-presenter.js'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
    assert.equal(/\b(document|window|chrome)\./.test(code), false);
    assert.equal(/ui-kit/.test(code), false);
  });
});
