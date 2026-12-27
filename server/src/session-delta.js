// Delta crediting for /v1/sessions (featureSchemaVersion 2).
//
// The extension uploads cumulative `totals` for a conversation plus the
// `baseline` it saw when it first observed that conversation. The server
// remembers the last totals it credited per (user, conversation) and credits
// only growth since then:
//
//   credited = max(0, totals − max(lastSeen, baseline))   per counter
//
// Reopening a six-month-old thread therefore credits nothing until the user
// actually adds to it. Re-scans of unchanged threads credit nothing. Counters
// that went backwards (edited messages, deleted turns) are clamped to 0.
//
// This module is pure; wire it with a store (see ./observations-store.js).

export const COUNTERS = [
  'turns', 'assistantMessages', 'userTokens', 'assistantTokens',
  'visibleTokens', 'effectiveTokens', 'contextTokens',
  'emptyCalorieTurns', 'nearDuplicatePrompts', 'repastedTokens', 'topicShifts',
  'substantivePrompts', 'specificitySum', 'clarifications', 'trivialPromptsOnHeavy',
  'regenerations', 'stops', 'edits', 'copyEvents', 'copiedTokens',
];

export const SCORING_VERSION = 2; // bump whenever weights or the 300–850 mapping change

const zero = () => Object.fromEntries(COUNTERS.map((k) => [k, 0]));

/**
 * Accept a v1 (flat) or v2 (totals/baseline) upload and return a v2 record.
 * v1 uploads never carried a baseline; we treat their first sighting as
 * baseline = totals so legacy clients also stop re-crediting history.
 */
export function normalize(upload) {
  if ((upload.featureSchemaVersion ?? 1) >= 2) {
    return { ...upload, totals: { ...zero(), ...upload.totals }, baseline: { ...zero(), ...upload.baseline } };
  }
  const totals = { ...zero() };
  for (const k of COUNTERS) totals[k] = upload[k] ?? 0;
  return {
    conversationId: upload.conversationId,
    platform: upload.platform,
    modelTier: upload.modelTier,
    inProject: upload.inProject,
    firstObservedAt: upload.startedAt,
    updatedAt: upload.updatedAt,
    firstTurnUserTokens: upload.firstTurnUserTokens ?? 0,
    totals,
    baseline: { ...totals },
    extensionVersion: upload.extensionVersion ?? null,
    featureSchemaVersion: 1,
    tokenEstimatorVersion: upload.tokenEstimatorVersion ?? 1,
    scoringVersion: upload.scoringVersion ?? null,
  };
}

/**
 * Compute the counters to credit for this upload.
 * @param {object} upload   normalized v2 record
 * @param {object|null} lastSeen  totals previously credited for this conversation, or null
 * @returns {{ delta: object, lastSeen: object, isNew: boolean }}
 */
export function credit(upload, lastSeen) {
  const floor = lastSeen ?? upload.baseline;
  const delta = {};
  for (const k of COUNTERS) delta[k] = Math.max(0, upload.totals[k] - Math.max(floor[k] ?? 0, upload.baseline[k] ?? 0));
  // Advance the watermark even when counters moved backwards so we never re-credit.
  const next = {};
  for (const k of COUNTERS) next[k] = Math.max(upload.totals[k], floor[k] ?? 0);
  return { delta, lastSeen: next, isNew: lastSeen === null };
}

/** True when the delta represents any activity worth scoring. */
export const hasActivity = (delta) => COUNTERS.some((k) => delta[k] > 0);
