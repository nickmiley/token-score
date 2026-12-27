/**
 * TokenScore Side Panel Controller (Layer 4 Entry Point)
 *
 * Thin composition root connecting:
 *   - Services: ../services/extension-client.js
 *   - Model:    ../model/tokenscore-presenter.js
 *   - View:     ./sidepanel-view.js (composed from ../lib/ui-kit/)
 */

import {
  buildBoardViewModel,
  buildHeaderStatus,
  buildOnboardingViewModel,
  buildReceiptViewModel,
  buildScoreViewModel,
  buildTeamViewModels,
  formatSyncTimestamp,
} from '../model/tokenscore-presenter.js';
import { createExtensionClient } from '../services/extension-client.js';
import { createSidepanelView } from './sidepanel-view.js';

function resolveIsLight(themeSetting) {
  if (themeSetting === 'light') return true;
  if (themeSetting === 'dark') return false;
  return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches);
}

async function bootstrap() {
  const mountRoot = document.getElementById('app-root');
  if (!mountRoot) return;

  const client = createExtensionClient();
  let settings = await client.getSettings();
  let cachedScore = await client.getCachedScore();
  let isLight = resolveIsLight(settings.theme);

  const view = createSidepanelView(mountRoot, {
    onTabChange(tabId) {
      if (tabId === 'board') void loadBoard('global');
      if (tabId === 'team') void loadTeams();
      if (tabId === 'score') void refreshReceipt();
    },
    async onStartMeasuring() {
      view.renderOnboarding(buildOnboardingViewModel(settings, { busy: true }));
      settings = await client.saveSettings({ enabled: true });
      if (!settings.apiKey) {
        const reg = await client.register({});
        if (reg?.error) {
          settings = await client.getSettings();
          view.renderHeaderStatus(buildHeaderStatus(settings, cachedScore));
          view.renderOnboarding(
            buildOnboardingViewModel(settings, {
              errorText: `Could not reach the server: ${reg.error}`,
            })
          );
          view.showToast('⚠ Measuring locally — server unreachable');
          void refreshReceipt();
          return;
        }
        settings = await client.getSettings();
      }
      view.renderHeaderStatus(buildHeaderStatus(settings, cachedScore));
      view.renderOnboarding(buildOnboardingViewModel(settings));
      view.showToast(`✦ Measuring enabled (${settings.displayName || 'Connected'})`);
      void refreshReceipt();
      void syncNow({ silentToast: true });
    },
    async onRetryConnect() {
      view.renderOnboarding(buildOnboardingViewModel(settings, { busy: true }));
      const res = await client.register({});
      if (res?.error) {
        view.renderOnboarding(
          buildOnboardingViewModel(settings, {
            errorText: `Could not reach the server: ${res.error}`,
          })
        );
        view.showToast('⚠ Could not reach TokenScore server');
        return;
      }
      settings = await client.getSettings();
      view.renderHeaderStatus(buildHeaderStatus(settings, cachedScore));
      view.renderOnboarding(buildOnboardingViewModel(settings));
      view.showToast(`✦ Connected as ${settings.displayName || 'User'}`);
      void syncNow({ silentToast: true });
    },
    onOpenSettings() {
      client.openOptions();
    },
    onSync() {
      void syncNow({ silentToast: false });
    },
    async onToggleTheme() {
      isLight = !isLight;
      view.setTheme(isLight);
      settings = await client.saveSettings({ theme: isLight ? 'light' : 'dark' });
      view.showToast(isLight ? '☀ Light Paper theme' : '☾ Dark Pine theme');
    },
    onCohortChange(cohort) {
      void loadBoard(cohort);
    },
  });

  function renderAllScoreState() {
    view.renderHeaderStatus(buildHeaderStatus(settings, cachedScore));
    view.renderOnboarding(buildOnboardingViewModel(settings));
    view.renderScore(buildScoreViewModel(cachedScore));
    view.setFooterStatus(formatSyncTimestamp(cachedScore?.fetchedAt), {
      statusTone: settings.enabled && settings.apiKey ? 'active' : 'idle',
      syncing: false,
    });
  }

  async function refreshReceipt() {
    const snap = await client.getActiveReceipt();
    view.renderReceipt(buildReceiptViewModel(snap));
  }

  async function syncNow({ silentToast = false } = {}) {
    view.setFooterStatus('Syncing…', { statusTone: 'active', syncing: true });
    const res = await client.syncNow();
    if (res?.error) {
      const label = res.error === 'not signed in' ? 'Not connected' : `Sync failed: ${res.error}`;
      view.setFooterStatus(label, { statusTone: 'idle', syncing: false });
      if (!silentToast) view.showToast(`⚠ ${label}`);
      return;
    }
    cachedScore = res?.score ?? (await client.getCachedScore());
    renderAllScoreState();
    await refreshReceipt();
    view.setFooterStatus('Updated just now', { statusTone: 'active', syncing: false });
    if (!silentToast) view.showToast('✓ Synced & refreshed rating');
  }

  async function loadBoard(cohort) {
    view.renderBoard({ loading: true });
    const data = await client.getLeaderboard(cohort);
    view.renderBoard(buildBoardViewModel(data, cohort));
  }

  async function loadTeams() {
    view.renderTeamLoading();
    const data = await client.getTeams();
    view.renderTeam(buildTeamViewModels(data, cachedScore?.categoryLabels));
  }

  // Subscribe to tab switches and storage changes while side panel stays docked
  client.subscribe({
    onTabChange() {
      void refreshReceipt();
    },
    onStorageChange(changes) {
      if (changes.settings?.newValue) {
        settings = changes.settings.newValue;
        isLight = resolveIsLight(settings.theme);
        view.setTheme(isLight);
        renderAllScoreState();
      }
      if (changes.score?.newValue) {
        cachedScore = changes.score.newValue;
        renderAllScoreState();
      }
      if (changes.sessions) {
        void refreshReceipt();
      }
    },
  });

  window.addEventListener('focus', () => {
    void refreshReceipt();
  });

  view.setTheme(isLight);
  view.setActiveTab('score');
  renderAllScoreState();
  void refreshReceipt();

  if (settings.apiKey) {
    void syncNow({ silentToast: true });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void bootstrap();
});
