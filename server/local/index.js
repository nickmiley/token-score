/**
 * Ad-hoc Local Prototyping Server for TokenScore (`./server/local`)
 *
 * Implements the full TokenScore REST API backed by a human-readable JSON file
 * (`server/local/data/store.json`) and real `@tokenscore/core` scoring math,
 * with automatic peer seeding and live scoring on every upload.
 *
 * Usage:
 *   npm run server:local
 *   # or:
 *   TOKENSCORE_LOCAL_PORT=8787 node server/local/index.js
 */

import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildUserScorePayload,
  currentIsoWeek,
  ingestSessions,
  recomputeAll,
} from './scoring-engine.js';
import { createJsonStore } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.join(__dirname, 'data', 'store.json');
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_SESSIONS_PER_POST = 200;
const ROLES = new Set(['engineer', 'writer', 'analyst', 'sales', 'support', 'general']);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(payload, null, 2));
}

function sendHtml(res, html) {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function extractBearer(req) {
  const auth = req.headers.authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
  return m ? m[1].trim() : '';
}

/**
 * Create a local TokenScore HTTP server instance (usable standalone or in tests).
 *
 * @param {{
 *   dbPath?: string,
 *   seed?: boolean,
 *   minTurns?: number,
 *   markLocalUsersRated?: boolean,
 *   adminToken?: string,
 * }} [options]
 */
export function createLocalServer(options = {}) {
  const dbPath = options.dbPath ?? process.env.TOKENSCORE_LOCAL_DB ?? DEFAULT_DB_PATH;
  const seed = options.seed ?? process.env.TOKENSCORE_LOCAL_SEED !== '0';
  const minTurns = options.minTurns ?? Number(process.env.TOKENSCORE_LOCAL_MIN_TURNS || 1);
  const markLocalUsersRated = options.markLocalUsersRated ?? true;
  const adminToken = options.adminToken ?? process.env.TOKENSCORE_ADMIN_TOKEN ?? 'local-dev';

  const store = createJsonStore({ filePath: dbPath, seed });
  recomputeAll(store, { minTurns, markLocalUsersRated });

  const server = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      });
      res.end();
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = url.pathname.replace(/\/+$/, '') || '/';
    const method = req.method || 'GET';

    let body = {};
    if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      try {
        body = await readJsonBody(req);
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : 'Bad request' });
        return;
      }
    }

    const token = extractBearer(req);
    const user = token ? store.findUserByApiKey(token) : null;
    const isAdmin = Boolean(adminToken && token === adminToken);

    const requireUser = () => {
      if (!user) {
        sendJson(res, 401, { error: 'Unauthorized — missing or invalid Bearer ts_ API key' });
        return false;
      }
      return true;
    };

    // ---- Status & Local Dev Utility Endpoints -------------------------------
    if (method === 'GET' && pathname === '/') {
      const st = store.getState();
      sendHtml(
        res,
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>TokenScore Local Server</title>
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:680px;margin:32px auto;padding:0 16px;background:#101614;color:#e8ece9}
code{background:#1c2622;padding:2px 6px;border-radius:4px;color:#7fb8a4}pre{background:#161e1b;padding:12px;border-radius:8px;overflow:auto}</style></head>
<body><h1>TokenScore Local Prototyping Server</h1>
<p>Point the TokenScore extension Settings → <strong>Server URL</strong> to this origin.</p>
<pre>${JSON.stringify(
          {
            status: 'ok',
            week: currentIsoWeek(),
            dbPath: store.filePath,
            users: st.users.length,
            observations: Object.keys(st.observations).length,
            deltas: st.deltas.length,
            teams: st.teams.length,
          },
          null,
          2
        )}</pre>
<p>Endpoints: <code>GET /health</code>, <code>POST /v1/users</code>, <code>GET /v1/me</code>, <code>POST /v1/sessions</code>, <code>GET /v1/me/score</code>, <code>GET /v1/leaderboard</code>, <code>GET /v1/me/teams</code>, <code>GET /v1/teams/:id</code>, <code>POST /v1/local/reset</code></p>
</body></html>`
      );
      return;
    }

    if (method === 'GET' && pathname === '/health') {
      const st = store.getState();
      sendJson(res, 200, {
        ok: true,
        mode: 'local-json',
        week: currentIsoWeek(),
        users: st.users.length,
        deltas: st.deltas.length,
        teams: st.teams.length,
      });
      return;
    }

    if (method === 'POST' && pathname === '/v1/local/reset') {
      const reseed = body?.seed !== false;
      store.reset({ reseed });
      const summary = recomputeAll(store, { minTurns, markLocalUsersRated });
      sendJson(res, 200, { ok: true, reseed, ...summary });
      return;
    }

    if (method === 'POST' && pathname === '/v1/local/seed') {
      const added = store.seedPeers();
      const summary = recomputeAll(store, { minTurns, markLocalUsersRated });
      sendJson(res, 200, { ok: true, addedPeers: added, ...summary });
      return;
    }

    // ---- Core TokenScore REST API (/v1/*) -----------------------------------
    if (method === 'POST' && pathname === '/v1/users') {
      const name = typeof body?.displayName === 'string' ? body.displayName.trim().slice(0, 40) : '';
      if (name.length < 2) {
        sendJson(res, 400, { error: 'displayName must be at least 2 characters' });
        return;
      }
      const role = ROLES.has(body?.role) ? body.role : 'general';
      const { user: created, apiKey } = store.createUser({
        displayName: name,
        role,
        autoJoinPrototypeTeam: true,
      });
      recomputeAll(store, { minTurns, markLocalUsersRated });
      sendJson(res, 200, {
        userId: created.id,
        apiKey,
        displayName: created.displayName,
        role: created.role,
      });
      return;
    }

    if (method === 'GET' && pathname === '/v1/me') {
      if (!requireUser()) return;
      sendJson(res, 200, {
        userId: user.id,
        displayName: user.displayName,
        role: user.role,
      });
      return;
    }

    if (method === 'POST' && pathname === '/v1/sessions') {
      if (!requireUser()) return;
      const list = Array.isArray(body?.sessions) ? body.sessions.slice(0, MAX_SESSIONS_PER_POST) : null;
      if (!list) {
        sendJson(res, 400, { error: 'sessions must be an array' });
        return;
      }
      const result = ingestSessions(store, user.id, list);
      recomputeAll(store, { minTurns, markLocalUsersRated });
      sendJson(res, 200, { ok: true, ...result });
      return;
    }

    if (method === 'GET' && pathname === '/v1/me/score') {
      if (!requireUser()) return;
      sendJson(res, 200, buildUserScorePayload(store, user.id));
      return;
    }

    if (method === 'GET' && pathname === '/v1/leaderboard') {
      if (!requireUser()) return;
      const cohort = (url.searchParams.get('cohort') ?? 'global').slice(0, 24);
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 25));
      const db = store.getState();

      const allCohorts = Array.from(new Set(Object.values(db.ratings).map((r) => r.cohort)));
      const cohortRows = Object.values(db.ratings)
        .filter((r) => r.cohort === cohort)
        .sort((a, b) => b.rating - a.rating)
        .slice(0, limit);

      const week = cohortRows[0]?.week ?? currentIsoWeek();
      const entries = cohortRows.map((r, i) => {
        const u = store.findUserById(r.userId);
        return {
          rank: i + 1,
          displayName: u?.displayName ?? 'Unknown',
          rating: Number(r.rating),
          you: r.userId === user.id,
        };
      });

      sendJson(res, 200, { cohort, week, entries, cohorts: allCohorts });
      return;
    }

    if (method === 'POST' && pathname === '/v1/teams') {
      if (!requireUser()) return;
      const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 60) : '';
      if (name.length < 2) {
        sendJson(res, 400, { error: 'name must be at least 2 characters' });
        return;
      }
      const team = store.createTeam({ name, managerId: user.id });
      sendJson(res, 200, { teamId: team.id, name: team.name });
      return;
    }

    if (method === 'GET' && pathname === '/v1/me/teams') {
      if (!requireUser()) return;
      const teams = store.teamsManagedBy(user.id).map((t) => ({ teamId: t.id, name: t.name }));
      sendJson(res, 200, { teams });
      return;
    }

    // /v1/teams/:id/members/:userId
    const removeMemberMatch = /^\/v1\/teams\/([^/]+)\/members\/([^/]+)$/.exec(pathname);
    if (method === 'DELETE' && removeMemberMatch) {
      if (!requireUser()) return;
      const [, teamId, targetUserId] = removeMemberMatch;
      const team = store.findTeamById(teamId);
      if (!team) return sendJson(res, 404, { error: 'team not found' });
      if (team.managerId !== user.id) return sendJson(res, 403, { error: 'only the team manager can do this' });
      store.removeTeamMember(team.id, targetUserId);
      sendJson(res, 200, { removed: true });
      return;
    }

    // /v1/teams/:id/members
    const addMemberMatch = /^\/v1\/teams\/([^/]+)\/members$/.exec(pathname);
    if (method === 'POST' && addMemberMatch) {
      if (!requireUser()) return;
      const [, teamId] = addMemberMatch;
      const team = store.findTeamById(teamId);
      if (!team) return sendJson(res, 404, { error: 'team not found' });
      if (team.managerId !== user.id) return sendJson(res, 403, { error: 'only the team manager can do this' });
      const member = typeof body?.userId === 'string' ? store.findUserById(body.userId) : null;
      if (!member) return sendJson(res, 404, { error: 'user not found' });
      store.addTeamMember(team.id, member.id);
      sendJson(res, 200, { teamId: team.id, userId: member.id });
      return;
    }

    // /v1/teams/:id
    const teamMatch = /^\/v1\/teams\/([^/]+)$/.exec(pathname);
    if (method === 'GET' && teamMatch) {
      if (!requireUser()) return;
      const [, teamId] = teamMatch;
      const team = store.findTeamById(teamId);
      if (!team) return sendJson(res, 404, { error: 'team not found' });
      if (team.managerId !== user.id) return sendJson(res, 403, { error: 'only the team manager can do this' });
      const members = team.memberIds
        .map((id) => store.findUserById(id))
        .filter(Boolean)
        .map((m) => ({
          userId: m.id,
          displayName: m.displayName,
          role: m.role,
          ...buildUserScorePayload(store, m.id),
        }));
      sendJson(res, 200, { teamId: team.id, name: team.name, members });
      return;
    }

    if (method === 'POST' && pathname === '/v1/admin/recompute') {
      if (!isAdmin) {
        sendJson(res, 403, { error: 'Forbidden — invalid admin token' });
        return;
      }
      const summary = recomputeAll(store, { minTurns, markLocalUsersRated });
      sendJson(res, 200, { ok: true, ...summary });
      return;
    }

    sendJson(res, 404, { error: `Route not found: ${method} ${pathname}` });
  });

  return { server, store, recompute: () => recomputeAll(store, { minTurns, markLocalUsersRated }) };
}

// Run directly when executed from CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.TOKENSCORE_LOCAL_PORT || process.env.TOKENSCORE_PORT || 8787);
  const host = process.env.TOKENSCORE_LOCAL_HOST || '127.0.0.1';
  const { server, store } = createLocalServer();
  server.listen(port, host, () => {
    const st = store.getState();
    console.log(`[TokenScore Local] Listening on http://${host}:${port}`);
    console.log(`[TokenScore Local] JSON store: ${store.filePath} (${st.users.length} users, ${st.deltas.length} deltas)`);
    console.log(`[TokenScore Local] Open TokenScore Settings -> click "Use local (:8787)" -> Save changes.`);
  });
}
