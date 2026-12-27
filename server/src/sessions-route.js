// Reference handler for POST /v1/sessions. Framework-agnostic: adapt `db`
// to your query layer. Replaces the v0.2 "upsert whole session" behaviour.

import { credit, hasActivity, normalize, SCORING_VERSION } from './session-delta.js';

/**
 * @param {object} db  { getObservation(userId, convId), upsertObservation(row), insertDelta(row) }
 */
export function createSessionsHandler(db) {
  return async function postSessions(userId, body) {
    let credited = 0;
    for (const raw of body.sessions ?? []) {
      const s = normalize(raw);
      const prev = await db.getObservation(userId, s.conversationId);
      const { delta, lastSeen } = credit(s, prev?.last_seen ?? null);

      await db.upsertObservation({
        user_id: userId, conversation_id: s.conversationId, platform: s.platform, last_seen: lastSeen,
        first_observed_at: new Date(prev?.first_observed_at ?? s.firstObservedAt), updated_at: new Date(s.updatedAt),
      });
      if (!hasActivity(delta)) continue;

      await db.insertDelta({
        user_id: userId, conversation_id: s.conversationId, platform: s.platform, model_tier: s.modelTier,
        in_project: !!s.inProject, observed_at: new Date(s.updatedAt), delta,
        extension_version: s.extensionVersion, feature_schema_version: s.featureSchemaVersion,
        token_estimator_version: s.tokenEstimatorVersion, scoring_version: s.scoringVersion,
      });
      credited++;
    }
    return { ok: true, credited, scoringVersion: SCORING_VERSION };
  };
}

// Weekly scoring should now aggregate from session_deltas, e.g.:
//   SELECT platform, model_tier, jsonb_sum(delta) ... WHERE user_id = $1 AND observed_at >= week_start
// and /v1/me/score must include `scoringVersion: SCORING_VERSION` so the client can echo it.
