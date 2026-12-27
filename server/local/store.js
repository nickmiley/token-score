/**
 * JSON-file persistence layer for the local TokenScore prototyping server.
 *
 * Writes pretty-printed JSON atomically (temp file + rename) to
 * `server/local/data/store.json` (or custom path) so developers can inspect
 * or hand-edit local state freely during workflow exploration.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const hashKey = (key) => createHash('sha256').update(key).digest('hex');

const EMPTY_DB = () => ({
  schemaVersion: 1,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  users: [],        // { id, keyHash, displayName, role, seeded, createdAt }
  observations: {}, // `${userId}::${conversationId}` -> { userId, conversationId, platform, modelTier, inProject, firstObservedAt, updatedAt, firstTurnUserTokens, lastSeen }
  deltas: [],       // { id, userId, conversationId, platform, modelTier, inProject, observedAt, firstTurnUserTokens, delta, extensionVersion, featureSchemaVersion, tokenEstimatorVersion, scoringVersion }
  ratings: {},      // `${userId}::${cohort}` -> { userId, cohort, week, rating, rd, raw, turns, categories, factors, reasons, strengths }
  teams: [],        // { id, name, managerId, memberIds: string[], createdAt }
});

/**
 * Realistic seeded peer profiles across platforms & efficiency tiers so
 * cohort percentiles, Board filtering, and Team views work immediately.
 */
function buildSeedPeers(now) {
  const specs = [
    {
      id: 'seed_cedar',
      displayName: 'Brisk Cedar 19',
      role: 'engineer',
      sessions: [
        {
          conversationId: 'claude:seed-cedar-1',
          platform: 'claude',
          modelTier: 'standard',
          inProject: true,
          turns: 14,
          assistantMessages: 14,
          userTokens: 3200,
          assistantTokens: 6400,
          visibleTokens: 9600,
          effectiveTokens: 21000,
          firstTurnUserTokens: 1400,
          substantivePrompts: 12,
          specificitySum: 10.5,
          copyEvents: 8,
          copiedTokens: 3600,
        },
        {
          conversationId: 'chatgpt:seed-cedar-2',
          platform: 'chatgpt',
          modelTier: 'light',
          inProject: true,
          turns: 10,
          assistantMessages: 10,
          userTokens: 1900,
          assistantTokens: 4100,
          visibleTokens: 6000,
          effectiveTokens: 13200,
          firstTurnUserTokens: 850,
          substantivePrompts: 8,
          specificitySum: 7.0,
          copyEvents: 5,
          copiedTokens: 2200,
        },
      ],
    },
    {
      id: 'seed_brook',
      displayName: 'Calm Brook 55',
      role: 'writer',
      sessions: [
        {
          conversationId: 'chatgpt:seed-brook-1',
          platform: 'chatgpt',
          modelTier: 'standard',
          inProject: true,
          turns: 22,
          assistantMessages: 22,
          userTokens: 4200,
          assistantTokens: 8800,
          visibleTokens: 13000,
          effectiveTokens: 32500,
          firstTurnUserTokens: 1600,
          substantivePrompts: 18,
          specificitySum: 15.0,
          copyEvents: 10,
          copiedTokens: 4600,
          emptyCalorieTurns: 1,
        },
      ],
    },
    {
      id: 'seed_otter',
      displayName: 'Slate Otter 88',
      role: 'support',
      sessions: [
        {
          conversationId: 'gemini:seed-otter-1',
          platform: 'gemini',
          modelTier: 'light',
          inProject: false,
          turns: 24,
          assistantMessages: 24,
          userTokens: 3800,
          assistantTokens: 7600,
          visibleTokens: 11400,
          effectiveTokens: 34200,
          firstTurnUserTokens: 1100,
          substantivePrompts: 16,
          specificitySum: 11.5,
          copyEvents: 11,
          copiedTokens: 4200,
          emptyCalorieTurns: 1,
        },
      ],
    },
    {
      id: 'seed_pine',
      displayName: 'Misty Pine 31',
      role: 'analyst',
      sessions: [
        {
          conversationId: 'claude:seed-pine-1',
          platform: 'claude',
          modelTier: 'standard',
          inProject: false,
          turns: 26,
          assistantMessages: 26,
          userTokens: 5400,
          assistantTokens: 11000,
          visibleTokens: 16400,
          effectiveTokens: 69000,
          firstTurnUserTokens: 900,
          substantivePrompts: 16,
          specificitySum: 9.5,
          copyEvents: 6,
          copiedTokens: 2800,
          emptyCalorieTurns: 3,
          clarifications: 2,
        },
      ],
    },
    {
      id: 'seed_finch',
      displayName: 'Amber Finch 07',
      role: 'analyst',
      sessions: [
        {
          conversationId: 'chatgpt:seed-finch-1',
          platform: 'chatgpt',
          modelTier: 'heavy',
          inProject: false,
          turns: 28,
          assistantMessages: 29,
          userTokens: 6200,
          assistantTokens: 14500,
          visibleTokens: 20700,
          effectiveTokens: 128000,
          firstTurnUserTokens: 500,
          substantivePrompts: 14,
          specificitySum: 6.0,
          copyEvents: 3,
          copiedTokens: 1400,
          emptyCalorieTurns: 5,
          regenerations: 4,
          trivialPromptsOnHeavy: 4,
          nearDuplicatePrompts: 2,
          clarifications: 4,
        },
      ],
    },
    {
      id: 'seed_fox',
      displayName: 'Frugal Fox 63',
      role: 'engineer',
      sessions: [
        {
          conversationId: 'copilot:seed-fox-1',
          platform: 'copilot',
          modelTier: 'standard',
          inProject: true,
          turns: 20,
          assistantMessages: 20,
          userTokens: 3600,
          assistantTokens: 6900,
          visibleTokens: 10500,
          effectiveTokens: 26250,
          firstTurnUserTokens: 1250,
          substantivePrompts: 15,
          specificitySum: 12.2,
          copyEvents: 9,
          copiedTokens: 3500,
        },
      ],
    },
  ];

  const users = [];
  const deltas = [];
  for (const spec of specs) {
    users.push({
      id: spec.id,
      keyHash: hashKey(`ts_seed_${spec.id}`),
      displayName: spec.displayName,
      role: spec.role,
      seeded: true,
      createdAt: now - 21 * 86_400_000,
    });
    for (const s of spec.sessions) {
      const { conversationId, platform, modelTier, inProject, firstTurnUserTokens, ...counters } = s;
      deltas.push({
        id: randomUUID(),
        userId: spec.id,
        conversationId,
        platform,
        modelTier,
        inProject,
        observedAt: now - 3600_000,
        firstTurnUserTokens: firstTurnUserTokens ?? 0,
        delta: {
          turns: 0,
          assistantMessages: 0,
          userTokens: 0,
          assistantTokens: 0,
          visibleTokens: 0,
          effectiveTokens: 0,
          contextTokens: counters.visibleTokens ?? 0,
          emptyCalorieTurns: 0,
          nearDuplicatePrompts: 0,
          repastedTokens: 0,
          topicShifts: 0,
          substantivePrompts: 0,
          specificitySum: 0,
          clarifications: 0,
          trivialPromptsOnHeavy: 0,
          regenerations: 0,
          stops: 0,
          edits: 0,
          copyEvents: 0,
          copiedTokens: 0,
          ...counters,
        },
        extensionVersion: '0.1.0-seed',
        featureSchemaVersion: 2,
        tokenEstimatorVersion: 1,
        scoringVersion: 2,
      });
    }
  }
  return { users, deltas };
}

/**
 * Create a JSON-file-backed store instance.
 *
 * @param {{ filePath: string, seed?: boolean }} options
 */
export function createJsonStore({ filePath, seed = true }) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  let db = loadOrInit();

  function loadOrInit() {
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        return { ...EMPTY_DB(), ...parsed };
      } catch {
        // Corrupt file falls back cleanly to a fresh store
      }
    }
    const fresh = EMPTY_DB();
    if (seed) applySeed(fresh);
    persist(fresh);
    return fresh;
  }

  function applySeed(target) {
    const existingIds = new Set(target.users.map((u) => u.id));
    const { users, deltas } = buildSeedPeers(Date.now());
    let added = 0;
    for (const u of users) {
      if (!existingIds.has(u.id)) {
        target.users.push(u);
        added++;
      }
    }
    if (added > 0) {
      target.deltas.push(...deltas);
    }
    return added;
  }

  function persist(state = db) {
    state.updatedAt = Date.now();
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, filePath);
  }

  return {
    filePath,
    getState: () => db,
    save: () => persist(db),

    seedPeers() {
      const added = applySeed(db);
      persist(db);
      return added;
    },

    reset({ reseed = seed } = {}) {
      db = EMPTY_DB();
      if (reseed) applySeed(db);
      persist(db);
      return db;
    },

    createUser({ displayName, role = 'general', autoJoinPrototypeTeam = true }) {
      const apiKey = 'ts_' + randomBytes(24).toString('base64url');
      const user = {
        id: randomUUID(),
        keyHash: hashKey(apiKey),
        displayName,
        role,
        seeded: false,
        createdAt: Date.now(),
      };
      db.users.push(user);

      // Give local prototypes an immediate managed team with seeded peers so the Team tab works right away
      if (autoJoinPrototypeTeam) {
        const peerIds = db.users
          .filter((u) => u.seeded)
          .slice(0, 3)
          .map((u) => u.id);
        db.teams.push({
          id: randomUUID(),
          name: 'Local Prototyping Team',
          managerId: user.id,
          memberIds: [user.id, ...peerIds],
          createdAt: Date.now(),
        });
      }

      persist(db);
      return { user, apiKey };
    },

    findUserByApiKey(apiKey) {
      if (!apiKey) return null;
      const hash = hashKey(apiKey);
      return db.users.find((u) => u.keyHash === hash) ?? null;
    },

    findUserById(userId) {
      return db.users.find((u) => u.id === userId) ?? null;
    },

    getObservation(userId, conversationId) {
      return db.observations[`${userId}::${conversationId}`] ?? null;
    },

    upsertObservation(obs) {
      db.observations[`${obs.userId}::${obs.conversationId}`] = obs;
    },

    insertDelta(record) {
      db.deltas.push({ id: randomUUID(), ...record });
    },

    createTeam({ name, managerId }) {
      const team = {
        id: randomUUID(),
        name,
        managerId,
        memberIds: [managerId],
        createdAt: Date.now(),
      };
      db.teams.push(team);
      persist(db);
      return team;
    },

    teamsManagedBy(userId) {
      return db.teams.filter((t) => t.managerId === userId);
    },

    findTeamById(teamId) {
      return db.teams.find((t) => t.id === teamId) ?? null;
    },

    addTeamMember(teamId, userId) {
      const team = db.teams.find((t) => t.id === teamId);
      if (!team) return false;
      if (!team.memberIds.includes(userId)) {
        team.memberIds.push(userId);
        persist(db);
      }
      return true;
    },

    removeTeamMember(teamId, userId) {
      const team = db.teams.find((t) => t.id === teamId);
      if (!team) return false;
      team.memberIds = team.memberIds.filter((id) => id !== userId);
      persist(db);
      return true;
    },
  };
}
