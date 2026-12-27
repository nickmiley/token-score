/**
 * TokenScore Pure Presentation Model (Layer 3)
 *
 * Projects raw server payloads (`/v1/me/score`, `/v1/leaderboard`, `/v1/teams`)
 * and live content-script snapshots (`RECEIPT_GET`) into JSON-serializable
 * view models consumed directly by `lib/ui-kit/` widgets.
 *
 * Boundary invariants:
 * - Native ES Module with JSDoc annotations.
 * - Zero DOM access, zero extension runtime APIs, zero UI-kit imports.
 * - Never imports server-only scoring/rating code.
 */

import {
  EFFICIENCY_TIERS,
  FACTOR_LABELS,
  RATING_MAX,
  RATING_MIN,
  STRENGTH_TIPS,
  classifyEfficiencyBand,
  estimateListPrice,
  getPlatformLabel,
} from './labels.js';

const INT_FMT = new Intl.NumberFormat('en-US');
const USD_FMT = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 3,
});

/**
 * Build header status pill props from settings and cached score.
 *
 * @param {{ enabled?: boolean, apiKey?: string }} settings
 * @param {any} score
 * @returns {{ statusText: string, statusTone: 'active'|'idle'|'warning' }}
 */
export function buildHeaderStatus(settings, score) {
  if (!settings?.enabled) {
    return { statusText: 'Not Measuring', statusTone: 'warning' };
  }
  if (!settings?.apiKey) {
    return { statusText: 'Local Only', statusTone: 'warning' };
  }
  const g = score?.cohorts?.global;
  if (!g) {
    return { statusText: 'Connected', statusTone: 'active' };
  }
  if (!g.rated) {
    return { statusText: `Provisional • ${g.confidence}%`, statusTone: 'warning' };
  }
  const wk = typeof g.week === 'string' ? g.week.slice(-3) : '';
  return {
    statusText: wk ? `${wk} • ${g.confidence}% conf` : `Rated • ${g.confidence}%`,
    statusTone: 'active',
  };
}

/**
 * Build onboarding NoticeBanner visibility & copy.
 *
 * @param {{ enabled?: boolean, apiKey?: string }} settings
 * @param {{ errorText?: string, busy?: boolean }} [uiState]
 */
export function buildOnboardingViewModel(settings, uiState = {}) {
  const enabled = Boolean(settings?.enabled);
  const signedIn = Boolean(settings?.apiKey);

  if (!enabled) {
    return {
      mode: 'consent',
      hidden: false,
      tone: 'accent',
      title: 'Opt in to measure token efficiency',
      paragraphs: [
        'TokenScore reads the chats you have open on ChatGPT, Claude, Gemini and Copilot, measures how efficiently they use tokens, and keeps only the numbers. No prompt or reply text leaves the page.',
        'You appear on leaderboards under a random handle like “Quiet Heron 42”. You can turn measuring off at any time in settings.',
      ],
      errorText: uiState.errorText || '',
      primaryLabel: uiState.busy ? 'Starting…' : 'Start measuring',
      primaryDisabled: Boolean(uiState.busy),
      secondaryLabel: 'Settings',
    };
  }

  if (!signedIn) {
    return {
      mode: 'signin',
      hidden: false,
      tone: 'warning',
      title: 'Measuring locally — server not connected',
      paragraphs: [
        'Your numeric session counters are kept locally and will sync automatically once connected to a TokenScore server.',
      ],
      errorText: uiState.errorText || '',
      primaryLabel: uiState.busy ? 'Connecting…' : 'Try again',
      primaryDisabled: Boolean(uiState.busy),
      secondaryLabel: 'Settings',
    };
  }

  return {
    mode: 'none',
    hidden: true,
    tone: 'accent',
    title: '',
    paragraphs: [],
    errorText: '',
    primaryLabel: '',
    primaryDisabled: false,
    secondaryLabel: '',
  };
}

/**
 * Build the complete Score tab view model (Gauge, Breakdown Ledger, Diagnostics).
 *
 * @param {any} score - `/v1/me/score` payload or null
 */
export function buildScoreViewModel(score) {
  const g = score?.cohorts?.global ?? null;
  const band = g ? classifyEfficiencyBand(g.rating) : null;

  const scaleSegments = EFFICIENCY_TIERS.map((tier) => ({
    id: tier.id,
    label: tier.label,
    title: tier.title,
    tierId: tier.tierId,
    active: Boolean(band && band.id === tier.id),
  }));

  const gauge = !g || !band
    ? {
        value: null,
        unratedText: '—',
        min: RATING_MIN,
        max: RATING_MAX,
        rangeLabel: `Range: ${RATING_MIN} – ${RATING_MAX}`,
        tierId: 'unrated',
        bandTitle: 'Unrated',
        bandRange: '(Needs 20 turns)',
        summary: 'No rating yet. Ratings appear after your first weekly calculation.',
        scaleSegments,
      }
    : {
        value: g.rating,
        unratedText: '—',
        min: RATING_MIN,
        max: RATING_MAX,
        rangeLabel: `Range: ${RATING_MIN} – ${RATING_MAX}`,
        tierId: band.tierId,
        bandTitle: g.rated ? band.label : `${band.label} · Provisional`,
        bandRange: `(${band.min}–${band.max})`,
        summary: g.rated
          ? `Rated across cohort • ${g.confidence}% confidence • Week ${String(g.week || '').slice(-3)}`
          : `Provisional. Ratings settle after three active weeks (${g.confidence}% confidence).`,
        scaleSegments,
      };

  const breakdownRows = [];
  if (g?.categories && score?.categoryLabels) {
    for (const [key, label] of Object.entries(score.categoryLabels)) {
      const val = g.categories[key];
      if (val === undefined || val === null) continue;
      breakdownRows.push({
        label,
        value: String(val),
        tone: val < 60 ? 'low' : val >= 85 ? 'high' : '',
      });
    }
  }

  const reasons = Array.isArray(g?.reasons) ? g.reasons : [];
  const strengths = Array.isArray(g?.strengths) ? g.strengths : [];
  const diagnostics = [];

  for (const r of reasons) {
    diagnostics.push({
      kind: 'deficit',
      heading: FACTOR_LABELS[r.code] ?? r.code,
      detail: r.tip ?? '',
    });
  }
  for (const code of strengths) {
    diagnostics.push({
      kind: 'credit',
      heading: FACTOR_LABELS[code] ?? code,
      detail: STRENGTH_TIPS[code] ?? '',
    });
  }

  return {
    gauge,
    breakdown: {
      title: 'Breakdown (28-day window)',
      rows: breakdownRows,
      emptyText: 'Your breakdown appears after the first weekly calculation.',
    },
    diagnostics: {
      title: reasons.length > 0 ? 'What is holding it back' : 'Where you stand',
      items: diagnostics,
      emptyText: 'Nothing to report yet.',
    },
  };
}

/**
 * Build the live "This conversation" receipt ledger from a content-script snapshot.
 *
 * @param {any} snapshot - `RECEIPT_GET` response or null
 */
export function buildReceiptViewModel(snapshot) {
  const c = snapshot?.counters;
  if (!c) {
    return {
      title: 'This conversation',
      badge: '',
      rows: [],
      emptyText: 'Open a chat on ChatGPT, Claude, Gemini or Copilot to see its live receipt.',
    };
  }

  const visible = Number(c.visibleTokens) || 0;
  const effective = Number(c.effectiveTokens) || 0;
  const resent = Math.max(0, effective - visible);
  const ratio = visible > 0 ? effective / visible : 1;
  const cost = estimateListPrice(snapshot.platform, c);

  const notes = [];
  if (c.emptyCalorieTurns) {
    notes.push(`${c.emptyCalorieTurns} empty message${c.emptyCalorieTurns === 1 ? '' : 's'}`);
  }
  if (c.nearDuplicatePrompts) {
    notes.push(`${c.nearDuplicatePrompts} repeated prompt${c.nearDuplicatePrompts === 1 ? '' : 's'}`);
  }
  if (c.repastedTokens) {
    notes.push(`${INT_FMT.format(c.repastedTokens)} re-pasted tokens`);
  }

  const subParts = [`×${ratio.toFixed(1)} of what you see`, `about ${USD_FMT.format(cost)} at list price`];
  if (notes.length > 0) {
    subParts.push(notes.join(', '));
  }

  return {
    title: 'This conversation',
    badge: getPlatformLabel(snapshot.platform),
    rows: [
      { label: 'Messages you sent', value: INT_FMT.format(c.turns || 0) },
      { label: 'Replies', value: INT_FMT.format(c.assistantMessages || 0) },
      { label: 'Tokens on screen', value: INT_FMT.format(visible) },
      {
        label: 'Context resent',
        value: INT_FMT.format(resent),
        tone: visible > 0 && resent > visible * 2 ? 'low' : '',
      },
      {
        label: 'Effective tokens',
        value: INT_FMT.format(effective),
        isTotal: true,
        sub: subParts.join(' • '),
      },
    ],
    emptyText: '',
  };
}

/**
 * Build the Cohort Leaderboard view model from `/v1/leaderboard`.
 *
 * @param {any} data
 * @param {string} selectedCohort
 */
export function buildBoardViewModel(data, selectedCohort = 'global') {
  if (data?.error) {
    return {
      error: String(data.error),
      selectedCohort,
      cohorts: [{ value: 'global', label: 'Everyone' }],
      entries: [],
      weekLabel: '',
      emptyText: '',
    };
  }

  const cohortIds = Array.from(new Set(['global', ...(Array.isArray(data?.cohorts) ? data.cohorts : [])]));
  const cohorts = cohortIds.map((id) => ({
    value: id,
    label: id === 'global' ? 'Everyone' : getPlatformLabel(id),
  }));

  const entries = (Array.isArray(data?.entries) ? data.entries : []).map((e) => ({
    rank: `#${e.rank}`,
    name: e.you ? `${e.displayName} (You)` : e.displayName,
    rating: String(e.rating),
    you: Boolean(e.you),
  }));

  return {
    error: '',
    selectedCohort,
    cohorts,
    entries,
    weekLabel: data?.week ? `Week ${data.week} • Rated users with ≥ 3 active weeks` : '',
    emptyText: 'No rated users in this cohort yet. Ratings need three active weeks.',
  };
}

/**
 * Build collapsible DataTableAccordion props for each managed team from `/v1/teams`.
 *
 * @param {any} data
 * @param {Record<string, string> | null | undefined} categoryLabels
 */
export function buildTeamViewModels(data, categoryLabels) {
  if (data?.error) {
    return { error: String(data.error), tables: [], emptyText: '', footnote: '' };
  }

  const teams = Array.isArray(data?.teams) ? data.teams : [];
  if (teams.length === 0) {
    return {
      error: '',
      tables: [],
      emptyText: 'You do not manage a team. Teams are created through the API (see README).',
      footnote: '',
    };
  }

  const labels = categoryLabels && typeof categoryLabels === 'object' ? categoryLabels : {};
  const keys = Object.keys(labels);
  const columns = ['Member', 'Rating', ...keys.map((k) => labels[k].split(' ')[0])];
  const colAlign = ['left', 'right', ...keys.map(() => 'right')];

  const tables = teams.map((team, idx) => {
    const members = Array.isArray(team.members) ? team.members : [];
    const rows = members.map((m) => {
      const g = m.cohorts?.global;
      const band = g ? classifyEfficiencyBand(g.rating) : null;
      const ratingCell = g
        ? {
            primary: `${g.rating}${g.rated ? '' : '*'}`,
            tierId: band?.tierId,
          }
        : '—';
      return [
        { primary: m.displayName || 'Unknown', secondary: m.role || '' },
        ratingCell,
        ...keys.map((k) => (g?.categories && g.categories[k] !== undefined ? String(g.categories[k]) : '—')),
      ];
    });

    return {
      id: team.teamId || `team-${idx}`,
      summary: `${team.name} (${members.length} member${members.length === 1 ? '' : 's'})`,
      columns,
      colAlign,
      rows,
      open: idx === 0,
    };
  });

  return {
    error: '',
    tables,
    emptyText: '',
    footnote: '* provisional. Managers see aggregate scores only — never chat text or URLs.',
  };
}

/**
 * Format footer sync timestamp text.
 * @param {number | null | undefined} fetchedAt
 * @param {number} [nowMs]
 * @returns {string}
 */
export function formatSyncTimestamp(fetchedAt, nowMs = Date.now()) {
  if (!fetchedAt) return 'Not synced yet';
  const mins = Math.max(0, Math.round((nowMs - fetchedAt) / 60_000));
  if (mins === 0) return 'Updated just now';
  return `Updated ${mins} min ago`;
}
