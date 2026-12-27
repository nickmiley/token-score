/**
 * TokenScore Domain Labels, Pricing Estimator, and Efficiency Tiers (Pure Module)
 *
 * Safe to ship in the browser extension: factor codes and names describe what
 * is measured, never server-side category weights or scoring curves.
 */

export const RATING_MIN = 300;
export const RATING_MAX = 850;

/** Ordered 300–850 efficiency bands mapped to ui-kit tier IDs. */
export const EFFICIENCY_TIERS = Object.freeze([
  Object.freeze({ id: 'wasteful', tierId: 'tier-1', label: 'Wasteful', min: 300, max: 499, title: 'Wasteful: 300–499' }),
  Object.freeze({ id: 'fair', tierId: 'tier-2', label: 'Fair', min: 500, max: 649, title: 'Fair: 500–649' }),
  Object.freeze({ id: 'efficient', tierId: 'tier-3', label: 'Efficient', min: 650, max: 749, title: 'Efficient: 650–749' }),
  Object.freeze({ id: 'lean', tierId: 'tier-4', label: 'Lean', min: 750, max: 850, title: 'Lean: 750–850' }),
]);

/** Illustrative list-price $/M tokens by platform. */
export const PLATFORM_RATES = Object.freeze({
  chatgpt: Object.freeze({ label: 'ChatGPT', input: 1.25, output: 10 }),
  claude: Object.freeze({ label: 'Claude.ai', input: 3, output: 15 }),
  gemini: Object.freeze({ label: 'Gemini', input: 1.25, output: 10 }),
  copilot: Object.freeze({ label: 'Copilot', input: 1.25, output: 10 }),
  local: Object.freeze({ label: 'Local Chat', input: 1.25, output: 10 }),
});

/** @type {Readonly<Record<string, string>>} */
export const FACTOR_LABELS = Object.freeze({
  CONTEXT_BLOAT: 'Long threads',
  EMPTY_MESSAGES: 'Empty messages',
  REGENERATIONS: 'Regenerating',
  REPEATED_PROMPTS: 'Repeated prompts',
  REPASTED_CONTENT: 'Re-pasted content',
  VAGUE_PROMPTS: 'Vague prompts',
  CLARIFICATIONS: 'Clarifying questions',
  DRIP_FED_CONTEXT: 'Drip-fed context',
  TOPIC_DRIFT: 'Topic drift',
  UNUSED_OUTPUT: 'Unused replies',
  OVERSIZED_REQUESTS: 'Oversized requests',
  VERBOSE_REPLIES: 'Verbose replies',
  STOPPED_REPLIES: 'Stopped replies',
  HEAVY_MODEL_TRIVIAL: 'Heavy model, light question',
  NO_REUSABLE_CONTEXT: 'No projects or instructions',
  TREND: 'Trend',
  INCONSISTENT: 'Inconsistent',
});

/** @type {Readonly<Record<string, string>>} */
export const STRENGTH_TIPS = Object.freeze({
  CONTEXT_BLOAT: 'You keep threads short and focused.',
  EMPTY_MESSAGES: 'You rarely send throwaway messages.',
  REGENERATIONS: 'You edit instead of regenerating.',
  REPEATED_PROMPTS: 'You rephrase instead of repeating.',
  REPASTED_CONTENT: 'You refer back instead of re-pasting.',
  VAGUE_PROMPTS: 'Your prompts are specific.',
  CLARIFICATIONS: 'The model rarely has to ask what you mean.',
  DRIP_FED_CONTEXT: 'You front-load context.',
  TOPIC_DRIFT: 'You keep each thread on one topic.',
  UNUSED_OUTPUT: 'You use what you ask for.',
  OVERSIZED_REQUESTS: 'You ask for the right amount.',
  VERBOSE_REPLIES: 'Replies stay compact.',
  STOPPED_REPLIES: 'You rarely stop replies midway.',
  HEAVY_MODEL_TRIVIAL: 'You match the model to the task.',
  NO_REUSABLE_CONTEXT: 'You reuse context through projects.',
  TREND: 'You are improving week over week.',
  INCONSISTENT: 'Your habits are consistent.',
});

/**
 * Estimate illustrative list-price USD cost for a conversation counter set.
 * @param {string} platform
 * @param {{ effectiveTokens?: number, assistantTokens?: number }} counters
 * @returns {number}
 */
export function estimateListPrice(platform, counters) {
  const rate = PLATFORM_RATES[platform] ?? PLATFORM_RATES.chatgpt;
  const effective = Number(counters?.effectiveTokens) || 0;
  const assistant = Number(counters?.assistantTokens) || 0;
  const inputTokens = Math.max(0, effective - assistant);
  return (inputTokens * rate.input + assistant * rate.output) / 1e6;
}

/**
 * Friendly display label for a supported platform id.
 * @param {string | null | undefined} platform
 * @returns {string}
 */
export function getPlatformLabel(platform) {
  if (!platform) return '';
  return PLATFORM_RATES[platform]?.label ?? platform;
}

/**
 * Map a numeric 300–850 rating to its efficiency band descriptor.
 * @param {number | null | undefined} rating
 */
export function classifyEfficiencyBand(rating) {
  if (rating === null || rating === undefined || !Number.isFinite(Number(rating))) {
    return null;
  }
  const value = Number(rating);
  if (value >= 750) return EFFICIENCY_TIERS[3];
  if (value >= 650) return EFFICIENCY_TIERS[2];
  if (value >= 500) return EFFICIENCY_TIERS[1];
  return EFFICIENCY_TIERS[0];
}
