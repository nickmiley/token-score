/**
 * Aggregate ordered per-message stats into cumulative conversation counters.
 * Effective tokens account for every user turn resending the prior context.
 */

import { TEXT_COUNTERS, zeros } from '../lib/shared/protocol.js';
import { jaccard } from './signals.js';

const SUBSTANTIVE_WORDS = 15;
const NEAR_DUPLICATE = 0.6;
const TOPIC_SHIFT = 0.05;

/**
 * @param {ReturnType<import('./signals.js').analyzeMessage>[]} stats
 * @param {'light'|'standard'|'heavy'|'unknown'} tier
 * @returns {{ counters: Record<string, number>, firstTurnUserTokens: number }}
 */
export function aggregate(stats, tier) {
  const c = zeros(TEXT_COUNTERS);
  let firstTurnUserTokens = 0;
  const seenParagraphs = new Set();
  let context = 0;
  let prevUser = null;
  let prevSubstantive = null;

  for (const m of stats) {
    if (m.role === 'user') {
      c.turns++;
      c.userTokens += m.tokens;
      context += m.tokens;
      c.effectiveTokens += context;
      if (c.turns === 1) firstTurnUserTokens = m.tokens;
      if (m.emptyCalorie) c.emptyCalorieTurns++;
      if (m.trivial && tier === 'heavy') c.trivialPromptsOnHeavy++;
      if (
        prevUser &&
        m.words >= 5 &&
        prevUser.words >= 5 &&
        jaccard(m.shingles, prevUser.shingles) >= NEAR_DUPLICATE
      ) {
        c.nearDuplicatePrompts++;
      }
      if (m.words >= SUBSTANTIVE_WORDS) {
        c.substantivePrompts++;
        c.specificitySum += m.specificity;
        if (prevSubstantive && jaccard(m.terms, prevSubstantive.terms) <= TOPIC_SHIFT) {
          c.topicShifts++;
        }
        prevSubstantive = m;
      }
      for (const [hash, tokens] of m.paragraphs) {
        if (seenParagraphs.has(hash)) c.repastedTokens += tokens;
      }
      prevUser = m;
    } else {
      c.assistantMessages++;
      c.assistantTokens += m.tokens;
      c.effectiveTokens += m.tokens;
      context += m.tokens;
      if (m.clarification) c.clarifications++;
    }
    for (const [hash] of m.paragraphs) seenParagraphs.add(hash);
  }

  c.visibleTokens = c.userTokens + c.assistantTokens;
  c.contextTokens = context;
  return { counters: c, firstTurnUserTokens };
}
