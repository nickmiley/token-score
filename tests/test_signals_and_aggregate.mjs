/**
 * Unit tests for extension/content/{signals,aggregate,adapters}.js
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { adapterFor, modelTier } from '../extension/content/adapters.js';
import { aggregate } from '../extension/content/aggregate.js';
import { analyzeMessage, estimateTokens } from '../extension/content/signals.js';

describe('content/adapters.js', () => {
  it('resolves all supported platforms and coarse model tiers', () => {
    assert.equal(adapterFor('chatgpt.com')?.id, 'chatgpt');
    assert.equal(adapterFor('claude.ai')?.id, 'claude');
    assert.equal(adapterFor('gemini.google.com')?.id, 'gemini');
    assert.equal(adapterFor('copilot.microsoft.com')?.id, 'copilot');
    assert.equal(adapterFor('127.0.0.1')?.id, 'local');
    assert.equal(adapterFor('example.com'), null);

    assert.equal(modelTier('Claude 4 Opus'), 'heavy');
    assert.equal(modelTier('GPT-4o mini'), 'light');
    assert.equal(modelTier('Claude Sonnet'), 'standard');
    assert.equal(modelTier(''), 'unknown');
  });
});

describe('content/signals.js & aggregate.js', () => {
  it('models quadratic effective context resends and detects waste signals', () => {
    const repeatedParagraph =
      'This is a long duplicated specification paragraph that gets pasted verbatim into multiple prompts across a single chat thread.';
    const stats = [
      analyzeMessage('user', `Write a concise JSON summary with 3 bullet points.\n\n${repeatedParagraph}`),
      analyzeMessage('assistant', 'Here is your JSON summary with three clear bullet points covering the specification.'),
      analyzeMessage('user', 'thanks!'),
      analyzeMessage('assistant', 'You are welcome! Let me know if you need anything else.'),
      analyzeMessage('user', `Please review this again.\n\n${repeatedParagraph}`),
      analyzeMessage('assistant', 'Could you clarify which version you want me to review?'),
    ];

    const { counters, firstTurnUserTokens } = aggregate(stats, 'heavy');
    assert.equal(counters.turns, 3);
    assert.equal(counters.assistantMessages, 3);
    assert.equal(counters.emptyCalorieTurns, 1);
    assert.equal(counters.trivialPromptsOnHeavy, 1); // "thanks!" on heavy model
    assert.equal(counters.clarifications, 1);
    assert.ok(counters.repastedTokens >= estimateTokens(repeatedParagraph));
    assert.ok(counters.effectiveTokens > counters.visibleTokens);
    assert.ok(firstTurnUserTokens > 10);
  });
});
