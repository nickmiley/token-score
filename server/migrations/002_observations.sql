-- Per-(user, conversation) watermark used by session-delta.js, plus a ledger of
-- credited deltas so weekly scoring sums deltas rather than conversation totals.

CREATE TABLE IF NOT EXISTS conversation_observations (
  user_id          TEXT NOT NULL,
  conversation_id  TEXT NOT NULL,          -- pseudonymous id from the extension
  platform         TEXT NOT NULL,
  last_seen        JSONB NOT NULL,         -- totals credited so far (COUNTERS)
  first_observed_at TIMESTAMPTZ NOT NULL,
  updated_at       TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS session_deltas (
  id               BIGSERIAL PRIMARY KEY,
  user_id          TEXT NOT NULL,
  conversation_id  TEXT NOT NULL,
  platform         TEXT NOT NULL,
  model_tier       TEXT NOT NULL,
  in_project       BOOLEAN NOT NULL DEFAULT FALSE,
  observed_at      TIMESTAMPTZ NOT NULL,   -- upload.updatedAt; drives week bucketing
  delta            JSONB NOT NULL,         -- credited counters for this upload
  extension_version       TEXT,
  feature_schema_version  INT NOT NULL,
  token_estimator_version INT NOT NULL,
  scoring_version         INT             -- version the client was last scored under (audit only)
);
CREATE INDEX IF NOT EXISTS session_deltas_user_week ON session_deltas (user_id, observed_at);
