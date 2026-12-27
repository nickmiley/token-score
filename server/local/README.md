# TokenScore Local Prototyping Server (`server/local`)

A zero-dependency, JSON-persisted localhost server implementing every REST endpoint used by the TokenScore Chrome Side Panel extension so you can prototype and exercise the full end-to-end workflow locally.

## Quick Start

```bash
npm run server:local
```

By default it listens on `http://127.0.0.1:8787` and stores state in a human-readable JSON file at `server/local/data/store.json` (gitignored).

1. Open the TokenScore extension → click **⚙ Settings**.
2. Click **Use local (:8787)** (or enter `http://127.0.0.1:8787`) and click **Save changes**.
3. Open the TokenScore Side Panel and click **Start measuring** (or **Try again**).
4. Chat in ChatGPT, Claude, Gemini, or Copilot and click **↻ Sync** — your 300–850 rating, 5-category breakdown, diagnostics, cohort leaderboard (**Board**), and **Team** table all update immediately!

## What Makes It Great for Prototyping
- **Real `@tokenscore/core` math**: Uses `aggregateWindow`, `scoreWindow`, `percentileRanks`, `updateRating`, and v2 `session-delta` crediting (`baseline` + `totals`).
- **Instant recomputation**: Recomputes ratings on every `POST /v1/sessions` (no waiting 3 weeks or running a manual cron job).
- **Pre-seeded cohort & team**: First boot seeds 6 realistic peer users across Claude, ChatGPT, Gemini, and Copilot, and automatically creates a **Local Prototyping Team** managed by your registered local user so every tab works out of the box.
- **Inspectable JSON persistence**: Open `server/local/data/store.json` at any time to inspect users, observations, credited deltas, ratings, and teams.

## Environment Variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `TOKENSCORE_LOCAL_PORT` | `8787` | Listen port |
| `TOKENSCORE_LOCAL_HOST` | `127.0.0.1` | Bind host |
| `TOKENSCORE_LOCAL_DB` | `server/local/data/store.json` | JSON persistence file path |
| `TOKENSCORE_LOCAL_SEED` | `1` (`0` disables) | Pre-seed 6 peer users on fresh store |
| `TOKENSCORE_LOCAL_MIN_TURNS` | `1` | Minimum user turns to receive a score (set to `20` to test cold-start unrated state) |
| `TOKENSCORE_ADMIN_TOKEN` | `local-dev` | Bearer token for `POST /v1/admin/recompute` |

## Supported Endpoints

| Method | Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | none | Local status HTML page |
| `GET` | `/health` | none | JSON health & store counts |
| `POST` | `/v1/users` | none | Register user (`{ displayName, role }`) → `{ userId, apiKey }` + auto-creates Local Prototyping Team |
| `GET` | `/v1/me` | Bearer `ts_…` | Current user profile |
| `POST` | `/v1/sessions` | Bearer `ts_…` | Ingest v1/v2 sessions (`{ sessions: [...] }`) with delta crediting + immediate recompute |
| `GET` | `/v1/me/score` | Bearer `ts_…` | Latest rating, categories, factors, reasons & strengths per cohort |
| `GET` | `/v1/leaderboard?cohort=&limit=` | Bearer `ts_…` | Ranked cohort leaderboard |
| `POST` | `/v1/teams` | Bearer `ts_…` | Create team |
| `GET` | `/v1/me/teams` | Bearer `ts_…` | List teams managed by caller |
| `GET` | `/v1/teams/:id` | Bearer `ts_…` | Team members + latest scores |
| `POST` | `/v1/teams/:id/members` | Bearer `ts_…` | Add member (`{ userId }`) |
| `DELETE` | `/v1/teams/:id/members/:userId` | Bearer `ts_…` | Remove member |
| `POST` | `/v1/admin/recompute` | Bearer admin | Re-run scoring across all cohorts |
| `POST` | `/v1/local/seed` | none | Add default peer users if missing |
| `POST` | `/v1/local/reset` | none | Wipe store (`{ seed: true \| false }`) |
