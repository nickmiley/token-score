import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createLocalServer } from '../server/local/index.js';

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

async function close(server) {
  await new Promise((resolve) => server.close(resolve));
}

async function reqJson(base, route, { method = 'GET', token, body } = {}) {
  const res = await fetch(base + route, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}

test('local prototyping server: full REST API, delta crediting, privacy, teams, persistence & reset', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tokenscore-local-srv-'));
  const dbPath = path.join(dir, 'store.json');

  let instance = createLocalServer({ dbPath, seed: true, adminToken: 'test-admin' });
  let base = await listen(instance.server);

  try {
    // 1. Health & HTML landing page
    const health = await reqJson(base, '/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.mode, 'local-json');
    assert.ok(health.json.users >= 6, 'Expected 6 seeded peers');

    const rootRes = await fetch(base + '/');
    assert.equal(rootRes.status, 200);
    assert.ok((await rootRes.text()).includes('TokenScore Local Prototyping Server'));

    // 2. Unauthenticated request returns 401
    const unauth = await reqJson(base, '/v1/me');
    assert.equal(unauth.status, 401);

    // 3. Register user (validation + success)
    const badReg = await reqJson(base, '/v1/users', { method: 'POST', body: { displayName: 'A' } });
    assert.equal(badReg.status, 400);

    const reg = await reqJson(base, '/v1/users', {
      method: 'POST',
      body: { displayName: 'Quiet Heron 42', role: 'engineer' },
    });
    assert.equal(reg.status, 200);
    assert.ok(reg.json.userId);
    assert.ok(reg.json.apiKey.startsWith('ts_'));
    assert.equal(reg.json.displayName, 'Quiet Heron 42');
    const { apiKey, userId } = reg.json;

    // 4. GET /v1/me
    const me = await reqJson(base, '/v1/me', { token: apiKey });
    assert.equal(me.status, 200);
    assert.equal(me.json.userId, userId);
    assert.equal(me.json.role, 'engineer');

    // 5. POST /v1/sessions (v2 delta crediting + idempotency + privacy allow-list)
    const secretText = 'DO_NOT_STORE_RAW_PROMPT_TEXT_IN_JSON_STORE';
    const sessionV2 = {
      conversationId: 'claude:local-proto-1',
      platform: 'claude',
      modelTier: 'standard',
      inProject: true,
      firstObservedAt: Date.now() - 60_000,
      updatedAt: Date.now(),
      firstTurnUserTokens: 900,
      featureSchemaVersion: 2,
      tokenEstimatorVersion: 1,
      extensionVersion: '0.1.0',
      secretPromptFieldThatMustBeIgnored: secretText,
      baseline: {
        turns: 0,
        assistantMessages: 0,
        userTokens: 0,
        assistantTokens: 0,
        visibleTokens: 0,
        effectiveTokens: 0,
        contextTokens: 0,
      },
      totals: {
        turns: 6,
        assistantMessages: 6,
        userTokens: 1800,
        assistantTokens: 3200,
        visibleTokens: 5000,
        effectiveTokens: 12000,
        contextTokens: 5000,
        substantivePrompts: 5,
        specificitySum: 4.5,
        copyEvents: 4,
        copiedTokens: 1800,
      },
    };

    const up1 = await reqJson(base, '/v1/sessions', {
      method: 'POST',
      token: apiKey,
      body: { sessions: [sessionV2] },
    });
    assert.equal(up1.status, 200);
    assert.equal(up1.json.ok, true);
    assert.equal(up1.json.accepted, 1);
    assert.equal(up1.json.credited, 1);
    assert.equal(up1.json.scoringVersion, 2);

    // Re-uploading unchanged totals must credit 0
    const up2 = await reqJson(base, '/v1/sessions', {
      method: 'POST',
      token: apiKey,
      body: { sessions: [sessionV2] },
    });
    assert.equal(up2.status, 200);
    assert.equal(up2.json.accepted, 1);
    assert.equal(up2.json.credited, 0);

    // Growing totals credits incremental growth
    const up3 = await reqJson(base, '/v1/sessions', {
      method: 'POST',
      token: apiKey,
      body: {
        sessions: [
          {
            ...sessionV2,
            updatedAt: Date.now() + 1000,
            totals: {
              ...sessionV2.totals,
              turns: 8,
              assistantMessages: 8,
              userTokens: 2300,
              assistantTokens: 4200,
              visibleTokens: 6500,
              effectiveTokens: 18500,
              contextTokens: 6500,
            },
          },
        ],
      },
    });
    assert.equal(up3.status, 200);
    assert.equal(up3.json.credited, 1);

    // Privacy invariant: persisted store.json must NEVER contain secret raw text
    const rawDisk = fs.readFileSync(dbPath, 'utf8');
    assert.equal(rawDisk.includes(secretText), false, 'store.json must not persist raw text fields');

    // 6. GET /v1/me/score returns real @tokenscore/core-computed scores across global + claude
    const score = await reqJson(base, '/v1/me/score', { token: apiKey });
    assert.equal(score.status, 200);
    assert.equal(score.json.scoringVersion, 2);
    assert.ok(score.json.categoryLabels.context);
    const g = score.json.cohorts.global;
    assert.ok(g, 'Expected global cohort score');
    assert.equal(g.rated, true);
    assert.ok(g.rating >= 300 && g.rating <= 850, `Expected rating in 300..850, got ${g.rating}`);
    assert.equal(g.turns, 8, 'Expected aggregated delta turns === 8 (6 + 2)');
    assert.ok(score.json.cohorts.claude, 'Expected claude platform cohort score');

    // 7. GET /v1/leaderboard (global & platform cohorts)
    const lbGlobal = await reqJson(base, '/v1/leaderboard?cohort=global&limit=25', { token: apiKey });
    assert.equal(lbGlobal.status, 200);
    assert.ok(lbGlobal.json.entries.length >= 7);
    assert.ok(lbGlobal.json.entries.some((e) => e.you === true && e.displayName === 'Quiet Heron 42'));
    assert.ok(lbGlobal.json.cohorts.includes('claude'));
    assert.ok(lbGlobal.json.cohorts.includes('chatgpt'));

    const lbClaude = await reqJson(base, '/v1/leaderboard?cohort=claude', { token: apiKey });
    assert.equal(lbClaude.status, 200);
    assert.ok(lbClaude.json.entries.some((e) => e.you === true));

    // 8. Teams: auto-created Local Prototyping Team + full CRUD
    const myTeams = await reqJson(base, '/v1/me/teams', { token: apiKey });
    assert.equal(myTeams.status, 200);
    assert.equal(myTeams.json.teams.length, 1);
    assert.equal(myTeams.json.teams[0].name, 'Local Prototyping Team');

    const protoTeamId = myTeams.json.teams[0].teamId;
    const protoTeam = await reqJson(base, `/v1/teams/${protoTeamId}`, { token: apiKey });
    assert.equal(protoTeam.status, 200);
    assert.equal(protoTeam.json.members.length, 4, 'User + 3 seeded peers');
    assert.ok(protoTeam.json.members.some((m) => m.userId === userId && m.cohorts.global?.rating >= 300));

    // Create another team, add a member, then remove them
    const createdTeam = await reqJson(base, '/v1/teams', {
      method: 'POST',
      token: apiKey,
      body: { name: 'Custom Exploration Squad' },
    });
    assert.equal(createdTeam.status, 200);
    const customId = createdTeam.json.teamId;

    const addMem = await reqJson(base, `/v1/teams/${customId}/members`, {
      method: 'POST',
      token: apiKey,
      body: { userId: 'seed_fox' },
    });
    assert.equal(addMem.status, 200);

    const customDetail = await reqJson(base, `/v1/teams/${customId}`, { token: apiKey });
    assert.equal(customDetail.json.members.length, 2);

    const remMem = await reqJson(base, `/v1/teams/${customId}/members/seed_fox`, {
      method: 'DELETE',
      token: apiKey,
    });
    assert.equal(remMem.status, 200);
    assert.equal(remMem.json.removed, true);

    // Admin recompute auth check
    const badAdmin = await reqJson(base, '/v1/admin/recompute', { method: 'POST', token: 'wrong' });
    assert.equal(badAdmin.status, 403);
    const okAdmin = await reqJson(base, '/v1/admin/recompute', { method: 'POST', token: 'test-admin' });
    assert.equal(okAdmin.status, 200);
    assert.equal(okAdmin.json.ok, true);

    // 9. Restart persistence: stop server, create new server from same store.json
    await close(instance.server);
    instance = createLocalServer({ dbPath, seed: true, adminToken: 'test-admin' });
    base = await listen(instance.server);

    const meAfterRestart = await reqJson(base, '/v1/me', { token: apiKey });
    assert.equal(meAfterRestart.status, 200);
    assert.equal(meAfterRestart.json.displayName, 'Quiet Heron 42');

    const scoreAfterRestart = await reqJson(base, '/v1/me/score', { token: apiKey });
    assert.equal(scoreAfterRestart.status, 200);
    assert.equal(scoreAfterRestart.json.cohorts.global.turns, 8);

    const teamsAfterRestart = await reqJson(base, '/v1/me/teams', { token: apiKey });
    assert.equal(teamsAfterRestart.status, 200);
    assert.equal(teamsAfterRestart.json.teams.length, 2);

    // 10. Reset endpoint wipes custom users/teams and re-seeds cleanly
    const resetRes = await reqJson(base, '/v1/local/reset', { method: 'POST', body: { seed: true } });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.json.ok, true);

    const meAfterReset = await reqJson(base, '/v1/me', { token: apiKey });
    assert.equal(meAfterReset.status, 401);
  } finally {
    await close(instance.server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
