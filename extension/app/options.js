/**
 * TokenScore Options Page Controller
 * Manages measuring consent, context-threshold nudges, theme preference,
 * server URL (with optional host permission), account registration / API key,
 * manual sync, and local data clearing.
 */

import { DEFAULT_SETTINGS, MSG, getSettings, saveSettings, send } from '../lib/shared/protocol.js';

const $ = (id) => document.getElementById(id);
const MASK = '••••••••••••';

function applyTheme(theme) {
  const isLight =
    theme === 'light' ||
    (theme === 'system' && window.matchMedia?.('(prefers-color-scheme: light)').matches);
  document.body.classList.toggle('ext-theme-light', Boolean(isLight));
}

function setStatus(text, isError = false) {
  const el = $('status');
  el.textContent = text;
  el.className = isError ? 'ts-status-inline is-error' : 'ts-status-inline';
}

function render(s) {
  applyTheme(s.theme);
  $('enabled').checked = Boolean(s.enabled);
  $('nudges').checked = Boolean(s.nudges);
  $('nudgeThreshold').value = String(s.nudgeThreshold);
  $('themeSelect').value = s.theme || 'system';
  $('serverUrl').value = s.serverUrl;
  $('displayName').value = s.displayName || '';

  const signedIn = Boolean(s.apiKey);
  $('signed-in').hidden = !signedIn;
  $('signed-out').hidden = signedIn;
  $('who').textContent = s.displayName || 'unknown';
  $('userId').textContent = s.userId || '—';
  $('apiKey').textContent = MASK;
  $('reveal').textContent = 'Reveal';
}

async function save() {
  const serverUrl = $('serverUrl').value.trim() || DEFAULT_SETTINGS.serverUrl;
  let permissionReq = null;
  try {
    const origin = new URL(serverUrl).origin;
    const defaultOrigin = new URL(DEFAULT_SETTINGS.serverUrl).origin;
    const isLoopback = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    if (origin !== defaultOrigin && !isLoopback && chrome.permissions?.request) {
      permissionReq = chrome.permissions.request({ origins: [`${origin}/*`] });
    }
  } catch {
    setStatus('Server URL is not valid', true);
    return false;
  }

  if (permissionReq && !(await permissionReq.catch(() => false))) {
    setStatus('Chrome needs host permission to reach that server', true);
    return false;
  }

  const s = await saveSettings({
    enabled: $('enabled').checked,
    nudges: $('nudges').checked,
    nudgeThreshold: Math.max(5000, Number($('nudgeThreshold').value) || 30_000),
    theme: $('themeSelect').value || 'system',
    serverUrl,
  });
  render(s);
  setStatus('Saved');
  return true;
}

async function init() {
  render(await getSettings());

  $('save').addEventListener('click', () => {
    void save();
  });

  $('useLocalServer')?.addEventListener('click', async () => {
    $('serverUrl').value = 'http://127.0.0.1:8787';
    if (await save()) {
      setStatus('Using local server (http://127.0.0.1:8787)');
    }
  });

  $('themeSelect').addEventListener('change', () => {
    applyTheme($('themeSelect').value);
  });

  $('register').addEventListener('click', async () => {
    const displayName = $('displayName').value.trim();
    if (displayName.length === 1) {
      setStatus('Display name must be at least 2 characters (or leave blank for random)', true);
      return;
    }
    if (!(await save())) return;
    $('displayName').value = displayName;
    setStatus('Connecting…');
    const res = await send(MSG.REGISTER, { displayName, role: $('role').value });
    if (res?.error) {
      setStatus(res.error, true);
      return;
    }
    render(await getSettings());
    setStatus('Connected');
  });

  $('useKey').addEventListener('click', async () => {
    const key = $('apiKeyInput').value.trim();
    if (!key.startsWith('ts_')) {
      setStatus('API keys start with ts_', true);
      return;
    }
    if (await save()) {
      render(await saveSettings({ apiKey: key }));
      setStatus('Key saved');
    }
  });

  $('reveal').addEventListener('click', async () => {
    const s = await getSettings();
    const hidden = $('apiKey').textContent?.startsWith('•');
    $('apiKey').textContent = hidden ? s.apiKey : MASK;
    $('reveal').textContent = hidden ? 'Hide' : 'Reveal';
  });

  $('signout').addEventListener('click', async () => {
    render(await saveSettings({ apiKey: '', userId: '', displayName: '' }));
    setStatus('Disconnected');
  });

  $('syncNow').addEventListener('click', async () => {
    setStatus('Syncing…');
    const res = await send(MSG.SYNC_NOW);
    setStatus(res?.error ? `Sync failed: ${res.error}` : 'Synced', Boolean(res?.error));
  });

  $('clear').addEventListener('click', async () => {
    await chrome.storage.local.set({ sessions: {} });
    await chrome.storage.local.remove('score');
    setStatus('Local sessions and cached score cleared');
  });
}

document.addEventListener('DOMContentLoaded', () => {
  void init();
});
