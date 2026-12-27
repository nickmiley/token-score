/**
 * Live local scoring & cohort ranking built on @tokenscore/core and v2 session-delta.
 *
 * Unlike the weekly production batch job, this recomputes immediately whenever
 * sessions arrive so local prototyping workflows see instant 300–850 ratings,
 * category breakdowns, diagnostics, leaderboards, and team tables.
 */

import { RD, jitter, percentileRanks, updateRating } from '@tokenscore/core/rating';
import { CATEGORY_LABELS, aggregateWindow, scoreWindow } from '@tokenscore/core/scoring';
import { median } from '@tokenscore/core/stats';
import { SCORING_VERSION, credit, hasActivity, normalize } from '../src/session-delta.js';

const WINDOW_MS = 28 * 86_400_000;

/** Format ISO week string e.g. "2026-W52". */
export function currentIsoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d - yearStart) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * Ingest an array of v1 or v2 session uploads for `userId` using delta crediting.
 * Only numeric counters cross into the store; raw prompt strings are never accepted.
 */
export function ingestSessions(store, userId, rawSessions) {
  let accepted = 0;
  let credited = 0;

  for (const raw of rawSessions) {
    if (!raw || typeof raw !== 'object' || typeof raw.conversationId !== 'string') continue;
    const s = normalize(raw);
    const prev = store.getObservation(userId, s.conversationId);
    const { delta, lastSeen } = credit(s, prev?.lastSeen ?? null);

    store.upsertObservation({
      userId,
      conversationId: s.conversationId,
      platform: s.platform || 'local',
      modelTier: s.modelTier || 'unknown',
      inProject: Boolean(s.inProject),
      firstObservedAt: prev?.firstObservedAt ?? s.firstObservedAt ?? Date.now(),
      updatedAt: s.updatedAt ?? Date.now(),
      firstTurnUserTokens: s.firstTurnUserTokens ?? 0,
      lastSeen,
    });
    accepted++;

    if (hasActivity(delta)) {
      store.insertDelta({
        userId,
        conversationId: s.conversationId,
        platform: s.platform || 'local',
        modelTier: s.modelTier || 'unknown',
        inProject: Boolean(s.inProject),
        observedAt: s.updatedAt ?? Date.now(),
        firstTurnUserTokens: s.firstTurnUserTokens ?? 0,
        delta,
        extensionVersion: s.extensionVersion ?? null,
        featureSchemaVersion: s.featureSchemaVersion ?? 2,
        tokenEstimatorVersion: s.tokenEstimatorVersion ?? 1,
        scoringVersion: s.scoringVersion ?? SCORING_VERSION,
      });
      credited++;
    }
  }

  return { accepted, credited, scoringVersion: SCORING_VERSION };
}

/**
 * Recompute ratings across the global cohort and every observed platform cohort.
 *
 * @param {ReturnType<import('./store.js').createJsonStore>} store
 * @param {{ minTurns?: number, markLocalUsersRated?: boolean }} [options]
 */
export function recomputeAll(store, options = {}) {
  const minTurns = options.minTurns ?? 1;
  const markLocalUsersRated = options.markLocalUsersRated ?? true;
  const db = store.getState();
  const week = currentIsoWeek();
  const cutoff = Date.now() - WINDOW_MS;

  const recentDeltas = db.deltas.filter((d) => (d.observedAt ?? 0) >= cutoff);
  const platforms = new Set(['global']);
  for (const d of recentDeltas) {
    if (d.platform) platforms.add(d.platform);
  }

  const nextRatings = {};

  for (const cohort of platforms) {
    // Group deltas per user within this cohort
    /** @type {Map<string, Array<Record<string, any>>>} */
    const byUser = new Map();
    for (const d of recentDeltas) {
      if (cohort !== 'global' && d.platform !== cohort) continue;
      if (!byUser.has(d.userId)) byUser.set(d.userId, []);
      byUser.get(d.userId).push({
        ...d.delta,
        inProject: d.inProject,
        firstTurnUserTokens: d.firstTurnUserTokens ?? 0,
      });
    }

    // Aggregate windows for users meeting minTurns
    const entries = [];
    for (const [userId, sessions] of byUser.entries()) {
      const agg = aggregateWindow(sessions);
      if (agg.turns < minTurns) continue;
      const meanReply = agg.assistantMessages > 0 ? agg.assistantTokens / agg.assistantMessages : 0;
      entries.push({ userId, agg, meanReply });
    }
    if (entries.length === 0) continue;

    const cohortMedianReply = median(entries.map((e) => e.meanReply).filter((v) => v > 0)) || 400;

    // Score each user via @tokenscore/core/scoring
    const scored = entries.map((e) => {
      const verbosityRatio = cohortMedianReply > 0 ? e.meanReply / cohortMedianReply : 1;
      const ws = scoreWindow(e.agg, { verbosityRatio, trendSlope: 0 });
      return { ...e, ws };
    });

    const pcts = percentileRanks(
      scored.map((s) => s.ws.raw),
      2 // smaller prior for local prototyping cohorts so scores spread clearly
    );

    scored.forEach((s, idx) => {
      const user = db.users.find((u) => u.id === s.userId);
      const isSeeded = Boolean(user?.seeded);
      // Seeded peers simulate 3+ settled weeks; local users can settle immediately for prototyping
      const simulatedWeeks = isSeeded || markLocalUsersRated ? 3 : 1;
      let r = null;
      for (let w = 0; w < simulatedWeeks; w++) {
        r = updateRating(r, pcts[idx]);
      }
      const displayRating = Math.max(
        300,
        Math.min(850, r.rating + jitter(`${s.userId}:${cohort}:${week}`, 2))
      );

      nextRatings[`${s.userId}::${cohort}`] = {
        userId: s.userId,
        cohort,
        week,
        rating: displayRating,
        rd: r.rd,
        raw: s.ws.raw,
        turns: s.agg.turns,
        categories: s.ws.categories,
        factors: s.ws.factors,
        reasons: s.ws.reasons,
        strengths: s.ws.strengths,
      };
    });
  }

  db.ratings = nextRatings;
  store.save();
  return { week, cohorts: Array.from(platforms), ratedCount: Object.keys(nextRatings).length };
}

/**
 * Format public `/v1/me/score` payload (matching production schema + `scoringVersion`).
 */
export function buildUserScorePayload(store, userId) {
  const db = store.getState();
  const cohorts = {};

  for (const row of Object.values(db.ratings)) {
    if (row.userId !== userId) continue;
    const rd = Number(row.rd);
    cohorts[row.cohort] = {
      cohort: row.cohort,
      week: row.week,
      rating: Number(row.rating),
      rated: rd <= RD.rated,
      confidence: Math.round(100 * (1 - (rd - 40) / 160)),
      turns: Number(row.turns),
      categories: row.categories,
      factors: row.factors,
      reasons: row.reasons,
      strengths: row.strengths,
    };
  }

  return {
    scoringVersion: SCORING_VERSION,
    cohorts,
    categoryLabels: CATEGORY_LABELS,
  };
}
