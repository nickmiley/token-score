/**
 * TokenScore Side Panel View Composition (Layer 4)
 *
 * Composes reusable primitives from `../lib/ui-kit/` + app-specific `createBoardView`
 * into the three TokenScore tabs: Score, Board, and Team.
 * Zero chrome.* APIs and zero scoring logic.
 */

import {
  clear,
  el,
  setText,
  createPanelHeader,
  createTabBar,
  createNoticeBanner,
  createScoreGaugeCard,
  createMetricLedger,
  createDiagnosticList,
  createDataTableAccordion,
  createPanelFooter,
  createToast,
} from '../lib/ui-kit/index.js';
import { createBoardView } from './board-view.js';

/**
 * @param {HTMLElement} root
 * @param {{
 *   onTabChange?: (tabId: string) => void,
 *   onStartMeasuring?: () => void,
 *   onRetryConnect?: () => void,
 *   onOpenSettings?: () => void,
 *   onSync?: () => void,
 *   onToggleTheme?: () => void,
 *   onCohortChange?: (cohort: string) => void,
 * }} callbacks
 */
export function createSidepanelView(root, callbacks) {
  const shellEl = el('div', { className: 'ext-panel' });
  const scrollBodyEl = el('div', { className: 'ext-panel-scroll', id: 'panel-content-scroll' });

  // 1. Header (Reused)
  const header = createPanelHeader(shellEl, {
    iconText: '◈',
    title: 'TokenScore',
    subtitle: 'AI Token Efficiency',
    statusText: 'Loading…',
    statusTone: 'idle',
    statusPillId: 'sync-status-pill',
    statusLabelId: 'sync-status-label',
  });

  // 2. Three-Tab Navigation (Reused)
  const tabBar = createTabBar(shellEl, {
    ariaLabel: 'TokenScore views',
    panesContainer: scrollBodyEl,
    activeTabId: 'score',
    onTabChange: callbacks.onTabChange,
    tabs: [
      { id: 'score', label: 'Score', buttonId: 'tab-btn-score', paneId: 'pane-score' },
      { id: 'board', label: 'Board', buttonId: 'tab-btn-board', paneId: 'pane-board' },
      { id: 'team', label: 'Team', buttonId: 'tab-btn-team', paneId: 'pane-team' },
    ],
  });

  shellEl.appendChild(scrollBodyEl);

  // --- Pane 1: Score, Breakdown, Diagnostics, Live Receipt ---
  const scorePane = tabBar.getPane('score');

  const noticeBanner = createNoticeBanner(scorePane, {
    id: 'onboarding-notice',
    hidden: true,
  });

  const gaugeCard = createScoreGaugeCard(scorePane, {
    id: 'score-hero-card',
    gaugeFillId: 'gauge-fill-path',
    valueId: 'display-score-value',
    bandBadgeId: 'display-band-badge',
    bandTitleId: 'display-band-title',
    bandRangeId: 'display-band-range',
    summaryId: 'display-band-summary',
    value: null,
    unratedText: '—',
    min: 300,
    max: 850,
    rangeLabel: 'Range: 300 – 850',
    tierId: 'unrated',
    bandTitle: 'Unrated',
    bandRange: '(Needs 20 turns)',
    summary: 'Loading…',
  });

  const breakdownLedger = createMetricLedger(scorePane, {
    id: 'breakdown-card',
    listId: 'breakdown-list',
    icon: '📊',
    title: 'Breakdown (28-day window)',
    rows: [],
    emptyText: 'Your breakdown appears after the first weekly calculation.',
  });

  const diagnosticList = createDiagnosticList(scorePane, {
    id: 'diagnostics-card',
    listId: 'diagnostics-list',
    icon: '🔍',
    title: 'What is holding it back',
    items: [],
    emptyText: 'Nothing to report yet.',
  });

  const receiptLedger = createMetricLedger(scorePane, {
    id: 'receipt-card',
    listId: 'receipt-list',
    icon: '🧾',
    title: 'This conversation',
    badge: '',
    rows: [],
    emptyText: 'Open a chat on ChatGPT, Claude, Gemini or Copilot to see its live receipt.',
  });

  // --- Pane 2: Cohort Leaderboard (App-specific) ---
  const boardPane = tabBar.getPane('board');
  const boardView = createBoardView(boardPane, {
    onCohortChange: callbacks.onCohortChange,
  });

  // --- Pane 3: Team Tables (Reused DataTableAccordion per team) ---
  const teamPane = tabBar.getPane('team');
  const teamStackEl = el('div', { className: 'ts-team-stack', id: 'team-stack' });
  const teamStatusEl = el('p', { className: 'ext-empty-state' }, 'Loading…');
  const teamErrorEl = el('p', { className: 'ts-error-text', role: 'alert' });
  const teamFootnoteEl = el('p', { className: 'ts-team-footnote' });
  teamErrorEl.hidden = true;
  teamFootnoteEl.hidden = true;
  teamPane.append(teamStatusEl, teamErrorEl, teamStackEl, teamFootnoteEl);

  /** @type {Array<{ destroy: () => void }>} */
  let teamAccordions = [];

  // 3. Footer with Sync, Theme Toggle, and Settings actions (Reused)
  let footerState = {
    text: 'Not synced yet',
    statusTone: 'active',
    syncing: false,
    isLight: false,
  };

  const footer = createPanelFooter(shellEl, {
    id: 'panel-footer',
    text: footerState.text,
    statusTone: 'active',
    actions: buildFooterActions(),
  });

  function buildFooterActions() {
    return [
      {
        id: 'btn-sync',
        label: footerState.syncing ? 'Syncing…' : '↻ Sync',
        title: 'Sync conversations and refresh rating',
        disabled: footerState.syncing,
        onClick: callbacks.onSync,
      },
      {
        id: 'btn-theme-toggle',
        label: footerState.isLight ? '☾' : '☀',
        title: footerState.isLight ? 'Switch to Dark Pine theme' : 'Switch to Light Paper theme',
        onClick: callbacks.onToggleTheme,
      },
      {
        id: 'btn-settings',
        label: '⚙ Settings',
        title: 'Open TokenScore settings',
        onClick: callbacks.onOpenSettings,
      },
    ];
  }

  function updateFooter() {
    footer.update({
      text: footerState.text,
      statusTone: footerState.statusTone,
      actions: buildFooterActions(),
    });
  }

  root.appendChild(shellEl);
  const toast = createToast(document.body, { id: 'ts-toast' });

  function destroyTeamAccordions() {
    for (const acc of teamAccordions) acc.destroy();
    teamAccordions = [];
    clear(teamStackEl);
  }

  return {
    renderHeaderStatus(statusProps) {
      header.update(statusProps);
    },

    renderOnboarding(vm) {
      if (vm.hidden) {
        noticeBanner.update({ hidden: true, errorText: '' });
        return;
      }
      const primaryHandler =
        vm.mode === 'consent' ? callbacks.onStartMeasuring : callbacks.onRetryConnect;
      noticeBanner.update({
        hidden: false,
        tone: vm.tone,
        title: vm.title,
        paragraphs: vm.paragraphs,
        errorText: vm.errorText,
        actions: [
          {
            id: vm.mode === 'consent' ? 'btn-enable' : 'btn-retry-connect',
            label: vm.primaryLabel,
            variant: 'primary',
            disabled: vm.primaryDisabled,
            onClick: primaryHandler,
          },
          {
            id: 'btn-notice-settings',
            label: vm.secondaryLabel,
            variant: 'quiet',
            onClick: callbacks.onOpenSettings,
          },
        ],
      });
    },

    renderScore(vm) {
      gaugeCard.update(vm.gauge);
      breakdownLedger.update(vm.breakdown);
      diagnosticList.update(vm.diagnostics);
    },

    renderReceipt(vm) {
      receiptLedger.update(vm);
    },

    renderBoard(vm) {
      boardView.update(vm);
    },

    renderTeamLoading() {
      destroyTeamAccordions();
      setText(teamStatusEl, 'Loading…');
      teamStatusEl.hidden = false;
      teamErrorEl.hidden = true;
      teamFootnoteEl.hidden = true;
    },

    renderTeam(vm) {
      destroyTeamAccordions();
      if (vm.error) {
        setText(teamErrorEl, vm.error);
        teamErrorEl.hidden = false;
        teamStatusEl.hidden = true;
        teamFootnoteEl.hidden = true;
        return;
      }
      teamErrorEl.hidden = true;
      if (!vm.tables || vm.tables.length === 0) {
        setText(teamStatusEl, vm.emptyText || 'No teams found.');
        teamStatusEl.hidden = false;
        teamFootnoteEl.hidden = true;
        return;
      }
      teamStatusEl.hidden = true;
      for (const tbl of vm.tables) {
        const acc = createDataTableAccordion(teamStackEl, {
          summary: tbl.summary,
          columns: tbl.columns,
          colAlign: tbl.colAlign,
          rows: tbl.rows,
          open: tbl.open,
        });
        teamAccordions.push(acc);
      }
      setText(teamFootnoteEl, vm.footnote || '');
      teamFootnoteEl.hidden = !vm.footnote;
    },

    setFooterStatus(text, { statusTone = 'active', syncing = false } = {}) {
      footerState = { ...footerState, text, statusTone, syncing };
      updateFooter();
    },

    setTheme(isLight) {
      document.body.classList.toggle('ext-theme-light', Boolean(isLight));
      footerState = { ...footerState, isLight: Boolean(isLight) };
      updateFooter();
    },

    setActiveTab(tabId) {
      tabBar.setActiveTab(tabId);
    },

    showToast(message) {
      toast.show(message);
    },

    destroy() {
      destroyTeamAccordions();
      header.destroy();
      noticeBanner.destroy();
      gaugeCard.destroy();
      breakdownLedger.destroy();
      diagnosticList.destroy();
      receiptLedger.destroy();
      boardView.destroy();
      tabBar.destroy();
      footer.destroy();
      toast.destroy();
      shellEl.remove();
    },
  };
}
