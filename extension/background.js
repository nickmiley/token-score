/**
 * TokenScore — MV3 Service Worker (Native ES Module)
 *
 * Owns:
 * - Chrome Side Panel toolbar click behavior (`openPanelOnActionClick`)
 * - Local v2 delta/baseline session store with cross-reload `loadId` event merging
 * - Periodic 15-minute alarm sync and server API client
 */

import {
  DEFAULT_SETTINGS,
  EVENT_COUNTERS,
  MSG,
  TEXT_COUNTERS,
  VERSIONS,
  getSettings,
  saveSettings,
  zeros,
} from './lib/shared/protocol.js';

const SYNC_ALARM = 'tokenscore:sync';
const SYNC_MINUTES = 15;
const RETENTION_MS = 45 * 86_400_000;

// ---- API Client -------------------------------------------------------------

function api(settings) {
  const base = settings.serverUrl.replace(/\/+$/, '');
  async function call(method, route, body) {
    const res = await fetch(base + route, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? `${res.status} ${res.statusText}`);
    return json;
  }
  return {
    register: (displayName, role) => call('POST', '/v1/users', { displayName, role }),
    pushSessions: (sessions) => call('POST', '/v1/sessions', { sessions }),
    score: () => call('GET', '/v1/me/score'),
    leaderboard: (cohort) =>
      call('GET', `/v1/leaderboard?cohort=${encodeURIComponent(cohort)}&limit=25`),
    myTeams: () => call('GET', '/v1/me/teams'),
    team: (id) => call('GET', `/v1/teams/${encodeURIComponent(id)}`),
  };
}

// ---- Storage & Delta Merging ------------------------------------------------

const getSessions = async () => (await chrome.storage.local.get('sessions')).sessions ?? {};
const setSessions = (sessions) => chrome.storage.local.set({ sessions });
const getScore = async () => (await chrome.storage.local.get('score')).score ?? null;
const setScore = (score) => chrome.storage.local.set({ score: { ...score, fetchedAt: Date.now() } });

const addCounters = (a, b) =>
  Object.fromEntries(EVENT_COUNTERS.map((k) => [k, (a[k] ?? 0) + (b[k] ?? 0)]));
const pick = (obj, keys) => Object.fromEntries(keys.map((k) => [k, obj?.[k] ?? 0]));

/**
 * Merge a content-script snapshot into local storage using v2 baseline + loadId rules.
 */
export async function upsertSession(snap) {
  const sessions = await getSessions();
  const prev = sessions[snap.conversationId];
  const text = pick(snap.counters, TEXT_COUNTERS);
  const live = pick(snap.events, EVENT_COUNTERS);

  let eventsBase = prev?.eventsBase ?? zeros(EVENT_COUNTERS);
  if (prev && prev.loadId !== snap.loadId) {
    eventsBase = addCounters(eventsBase, prev.eventsLive);
  }
  const events = addCounters(eventsBase, live);

  const baseline =
    prev?.baseline ??
    (snap.bornHere
      ? zeros([...TEXT_COUNTERS, ...EVENT_COUNTERS])
      : { ...text, ...zeros(EVENT_COUNTERS) });
  const firstObservedAt = prev?.firstObservedAt ?? snap.observedAt;

  sessions[snap.conversationId] = {
    baseline,
    eventsBase,
    eventsLive: live,
    loadId: snap.loadId,
    firstObservedAt,
    dirty: true,
    upload: {
      conversationId: snap.conversationId,
      platform: snap.platform,
      modelTier: snap.modelTier,
      inProject: Boolean(snap.inProject),
      firstObservedAt,
      updatedAt: snap.observedAt,
      firstTurnUserTokens: snap.firstTurnUserTokens ?? 0,
      totals: { ...text, ...events },
      baseline,
    },
  };
  await setSessions(sessions);
}

async function pendingUploads(sessions) {
  const scoringVersion = (await getScore())?.scoringVersion ?? null;
  const extensionVersion = chrome.runtime.getManifest().version;
  return Object.values(sessions)
    .filter((s) => s.dirty)
    .map((s) => ({
      ...s.upload,
      extensionVersion,
      ...VERSIONS,
      scoringVersion,
    }));
}

async function sync() {
  const settings = await getSettings();
  if (!settings.apiKey) return { score: await getScore(), error: 'not signed in' };
  const client = api(settings);
  try {
    const sessions = await getSessions();
    const uploads = await pendingUploads(sessions);
    if (uploads.length) {
      await client.pushSessions(uploads);
      const cutoff = Date.now() - RETENTION_MS;
      for (const [id, s] of Object.entries(sessions)) {
        if (s.upload.updatedAt < cutoff) delete sessions[id];
        else s.dirty = false;
      }
      await setSessions(sessions);
    }
    await setScore(await client.score());
    return { score: await getScore() };
  } catch (err) {
    return { score: await getScore(), error: err instanceof Error ? err.message : String(err) };
  }
}

// ---- Random Anonymous Handle ------------------------------------------------

const ADJ = [
  'Quiet', 'Swift', 'Brisk', 'Lucid', 'Nimble', 'Steady', 'Clever',
  'Calm', 'Bright', 'Keen', 'Tidy', 'Frugal', 'Sharp', 'Lean',
];
const NOUN = [
  'Heron', 'Otter', 'Falcon', 'Lynx', 'Finch', 'Badger', 'Marten',
  'Wren', 'Ibis', 'Stoat', 'Kestrel', 'Pika', 'Crane', 'Fox',
];
const randomName = () => {
  const one = (xs) => xs[Math.floor(Math.random() * xs.length)];
  return `${one(ADJ)} ${one(NOUN)} ${10 + Math.floor(Math.random() * 90)}`;
};

// ---- Lifecycle & Message Routing --------------------------------------------

if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.error('TokenScore setPanelBehavior failed:', err));
}

chrome.runtime.onInstalled.addListener(async () => {
  chrome.alarms.create(SYNC_ALARM, { periodInMinutes: SYNC_MINUTES });
  const { settings, sessions } = await chrome.storage.local.get(['settings', 'sessions']);
  if (settings && !settings.serverUrl) {
    await chrome.storage.local.set({
      settings: { ...settings, serverUrl: DEFAULT_SETTINGS.serverUrl },
    });
  }
  if (sessions) {
    await setSessions(
      Object.fromEntries(Object.entries(sessions).filter(([, s]) => Boolean(s.baseline)))
    );
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === SYNC_ALARM) sync().catch(() => {});
});

const handlers = {
  [MSG.SESSION_UPSERT]: async ({ snapshot }) => {
    await upsertSession(snapshot);
    return true;
  },
  [MSG.SYNC_NOW]: () => sync(),
  [MSG.LEADERBOARD_GET]: async ({ cohort }) =>
    api(await getSettings()).leaderboard(cohort ?? 'global'),
  [MSG.TEAMS_GET]: async () => {
    const client = api(await getSettings());
    const { teams } = await client.myTeams();
    return { teams: await Promise.all(teams.map((t) => client.team(t.teamId))) };
  },
  [MSG.REGISTER]: async ({ displayName, role }) => {
    const settings = await getSettings();
    const name = (displayName ?? '').trim() || randomName();
    const user = await api({ ...settings, apiKey: '' }).register(name, role || 'general');
    await saveSettings({
      apiKey: user.apiKey,
      userId: user.userId,
      displayName: user.displayName,
    });
    return user;
  },
};

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const handler = handlers[msg?.type];
  if (!handler) return false;
  handler(msg).then(reply, (err) => reply({ error: err instanceof Error ? err.message : String(err) }));
  return true;
});
