import { create } from 'zustand';
import type { ComponentProps } from 'react';
import IoniconsDefault from '@expo/vector-icons/Ionicons';
import type { SessionResponse } from '@/services/gateway-api';

type IonName = ComponentProps<typeof IoniconsDefault>['name'];

export interface SessionRow extends SessionResponse {
  // Derived fields for UI — computed in deriveSessionRow() below and
  // refreshed on every upsert (no lazy derivation, keeps rows immutable).
  relativeTime: string;   // "2m ago", "1h ago", "yesterday"
  costDisplay: string;    // "$0.0123" or "—" (unknown) — 4dp, matches phase-5 §5.3
  isActive: boolean;      // ended_at === null && within active window
  sourceBadge: string;    // label from source field (plain text — icon pairs via sourceIcon)
  sourceIcon: string;     // Ionicons glyph name for the source (generic chat glyph fallback)
  isFork: boolean;        // wire parent_session_id present => forked session
}

/**
 * Derivation for all KR-8 row fields. Pure function over SessionResponse —
 * called from upsertSessions before the row enters the store.
 */
export function deriveSessionRow(s: SessionResponse, now: number = Date.now() / 1000): SessionRow {
  return {
    ...s,
    relativeTime: relativeTime(s.last_active, now),
    costDisplay: formatCost(s.estimated_cost_usd, s.actual_cost_usd),
    // Active = no end AND last_active within the activity window (15 min —
    // matches Hermes' own active-session convention; wire-check at impl).
    isActive: s.ended_at === null && (now - s.last_active) < 900,
    sourceBadge: SOURCE_BADGES[s.source] ?? s.source,
    sourceIcon: SOURCE_ICONS[s.source] ?? 'chatbubble-ellipses-outline',
    isFork: s.parent_session_id != null,
  };
}

/** KR-8: relative-time formatting (returns refreshed strings on re-render). */
export function relativeTime(ts: number, now: number): string {
  // Guard: a missing/NaN timestamp must render '—', never "NaNm ago"
  // (wire quirk: the detail endpoint omits last_active entirely).
  if (!Number.isFinite(ts) || !Number.isFinite(now)) return '—';
  const diff = Math.max(0, now - ts);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 172800) return 'yesterday';
  return `${Math.floor(diff / 86400)}d ago`;
}

/** KR-19: cost display logic (from Phase 5, but needed for row rendering). */
export function formatCost(estimated: number | null, actual: number | null): string {
  // Wire-verified nuance: estimated_cost_usd can be 0.0 on providers
  // without local pricing — display as "—" (unknown), never "$0.00"
  const cost = actual ?? estimated;
  if (cost === null || cost === 0) return '—';  // unknown, not free
  return `$${cost.toFixed(4)}`;                 // matches Phase 5 §5.3 precision
}

/** KR-8: source label map — exhaustive over known sources, raw fallback. */
export const SOURCE_BADGES: Record<string, string> = {
  api_server: 'API',
  desktop: 'Desktop',
  dashboard: 'Dashboard',
  cron: 'Cron',
  cli: 'CLI',
  local: 'Home/CLI',
  telegram: 'Telegram',
};

/**
 * Ionicons glyph per source — rendered in the row's source pill. Generic
 * chat-bubble fallback for unknown/platform sources without a brand glyph.
 */
// Icon semantics (2026-12-02): the icon answers "where does this session
// live", which is what matters in the mobile app — not the literal surface.
// desktop/dashboard/cli/local all run on the PC with identical phone
// behavior (read-only transcript, fork to continue) → one desktop icon.
// api_server = gateway-created: sessions forked or started from the phone
// (plus other API clients — indistinguishable on the wire).
export const SOURCE_ICONS: Record<string, IonName> = {
  api_server: 'phone-portrait-outline',
  desktop: 'desktop-outline',
  dashboard: 'desktop-outline',
  cron: 'time-outline',
  cli: 'desktop-outline',
  local: 'desktop-outline',
  telegram: 'paper-plane-outline',
  email: 'mail-outline',
  teams: 'people-outline',
};

// === Phase 2b — rail grouping (PR-4) ===

/** Sources that stay in the MAIN Sessions list (not platform sections). */
export const NON_SESSION_SOURCES = new Set([
  'api_server', 'desktop', 'dashboard', 'cli',
  // 'local' = sessions started in a local Hermes runtime UI (desktop Home /
  // CLI) — they belong in the main Sessions list, not their own collapsible
  // section (2026-12-01 user report: desktop-Home sessions landed under a
  // confusing "Local" section).
  'local',
]);

/**
 * Platform sources that get their OWN collapsible section. Extends
 * SOURCE_BADGES — the badge map doubles as the known-platform registry.
 */
export const KNOWN_PLATFORM_SOURCES = new Set([
  'telegram', 'discord', 'slack', 'signal', 'whatsapp', 'email',
  'matrix', 'imessage', 'sms', 'teams', 'line',
]);

// Badge labels for platforms without one yet (badge map = known-platform registry).
SOURCE_BADGES['discord'] = '💬 Discord';
SOURCE_BADGES['slack'] = '💬 Slack';
SOURCE_BADGES['signal'] = '🔒 Signal';
SOURCE_BADGES['whatsapp'] = '🟢 WhatsApp';
SOURCE_BADGES['email'] = '📧 Email';
SOURCE_BADGES['matrix'] = '🔗 Matrix';
SOURCE_BADGES['imessage'] = '💬 iMessage';
SOURCE_BADGES['sms'] = '💬 SMS';
SOURCE_BADGES['teams'] = '💬 Teams';
SOURCE_BADGES['line'] = '💬 LINE';

export interface MessagingGroup {
  source: string;
  label: string;
  rows: SessionRow[];
}

/**
 * PR-4 local derivation over the already-synced store: pinned → Pinned only;
 * NON_SESSION_SOURCES and unknown/missing sources stay in Sessions; every
 * other known/badged source becomes its own group, most-recent-group first.
 */
export function deriveMessagingGroups(sessions: SessionRow[]): MessagingGroup[] {
  const bySource = new Map<string, SessionRow[]>();
  for (const row of sessions) {
    // Main-list sources and unknown/missing sources stay in "Sessions".
    if (NON_SESSION_SOURCES.has(row.source) || !row.source) continue;
    if (SOURCE_BADGES[row.source] === undefined && !KNOWN_PLATFORM_SOURCES.has(row.source)) continue;
    if (row.pinned) continue;                            // pinned → Pinned only
    bySource.set(row.source, [...(bySource.get(row.source) ?? []), row]);
  }
  return [...bySource.entries()]
    .map(([source, rows]) => ({
      source,
      label: SOURCE_BADGES[source] ?? source,
      rows: rows.sort((a, b) => b.last_active - a.last_active),
    }))
    .sort((a, b) => (b.rows[0]?.last_active ?? 0) - (a.rows[0]?.last_active ?? 0));
}

/**
 * Sessions store — Phase 2b per-gateway scoping (PR-2). Nested
 * Map<gatewayId, Map<sessionId, SessionRow>> keyed at CALL time, not
 * swapped on profile switch (single store instance, scoped selectors).
 * The sync watermark rides the same nested structure (per gateway).
 */
interface SessionsState {
  sessions: Map<string, Map<string, SessionRow>>;
  lastSyncWatermark: Map<string, number>;
  loading: boolean;
  error: string | null;
  showArchived: boolean;  // KR-9: archived hidden by default

  // Actions (gatewayId-scoped)
  upsertSessions: (gatewayId: string, sessions: SessionResponse[]) => void;
  removeSession: (gatewayId: string, id: string) => void;
  pruneSessions: (gatewayId: string, keepIds: Set<string>, archivedIds?: Set<string>) => void;
  wipeGateway: (gatewayId: string) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  setShowArchived: (show: boolean) => void;
  updateWatermark: (gatewayId: string, timestamp: number) => void;

  // Derived (selectors — gatewayId explicitly scoped)
  getVisibleSessions: (gatewayId: string) => SessionRow[];
  getSessionById: (gatewayId: string, id: string) => SessionRow | undefined;
}

export const useSessionsStore = create<SessionsState>((set, get) => ({
  sessions: new Map<string, Map<string, SessionRow>>(),
  lastSyncWatermark: new Map<string, number>(),
  loading: false,
  error: null,
  showArchived: false,

  upsertSessions: (gatewayId, sessions) => set((state) => {
    const prev = state.sessions.get(gatewayId) ?? new Map<string, SessionRow>();
    const next = new Map(prev);
    const now = Date.now() / 1000;
    for (const s of sessions) {
      const existing = next.get(s.id);
      // Last-write-wins: only newer last_active replaces an existing row.
      if (existing && existing.last_active > s.last_active) continue;
      next.set(s.id, deriveSessionRow(s, now));
    }
    const outer = new Map(state.sessions);
    outer.set(gatewayId, next);
    return { sessions: outer };
  }),

  removeSession: (gatewayId, id) => set((state) => {
    const scope = state.sessions.get(gatewayId);
    if (!scope || !scope.has(id)) return state;
    const next = new Map(scope);
    next.delete(id);
    const outer = new Map(state.sessions);
    outer.set(gatewayId, next);
    return { sessions: outer };
  }),

  // Full-sync reconciliation: drop rows the server no longer returns.
  // Server-side deletes / deletions from other clients never appear in the
  // upsert delta, so without this stale rows live forever (2026-12-01:
  // wire-deleted probe sessions kept rendering after pull-to-refresh).
  // EXEMPTION: locally-known ARCHIVED rows are kept — the :8642 listing
  // excludes archived sessions in every param variant (wire-verified
  // 2026-12-02), so they'd be pruned the moment a full sync ran and the
  // "Archived: on" toggle could never show anything.
  pruneSessions: (gatewayId, keepIds, archivedIds) => set((state) => {
    const scope = state.sessions.get(gatewayId);
    if (!scope) return state;
    const pruned = new Map(scope);
    for (const [id, row] of pruned.entries()) {
      // Keep if: server still lists it, OR locally known archived (row flag),
      // OR present in the persisted archive index (survives relaunches —
      // the store is memory-only and the wire never returns archived rows).
      if (!keepIds.has(id) && !row.archived && !(archivedIds?.has(id) ?? false)) pruned.delete(id);
    }
    if (pruned.size === scope.size) return state;
    const outer = new Map(state.sessions);
    outer.set(gatewayId, pruned);
    return { sessions: outer };
  }),

  // PR-2: switching profiles wipes the store slice (rows + watermark) so the
  // re-sync against the new prefix starts clean — no cross-profile bleed.
  wipeGateway: (gatewayId) => set((state) => {
    const outerRows = new Map(state.sessions);
    const outerWatermark = new Map(state.lastSyncWatermark);
    outerRows.delete(gatewayId);
    outerWatermark.delete(gatewayId);
    return { sessions: outerRows, lastSyncWatermark: outerWatermark };
  }),

  setLoading: (loading) => set({ loading }),
  setError: (error) => set({ error }),
  setShowArchived: (show) => set({ showArchived: show }),

  updateWatermark: (gatewayId, timestamp) => set((state) => {
    // Never move a gateway's watermark backwards.
    const current = state.lastSyncWatermark.get(gatewayId) ?? 0;
    if (timestamp <= current) return state;
    const outer = new Map(state.lastSyncWatermark);
    outer.set(gatewayId, timestamp);
    return { lastSyncWatermark: outer };
  }),

  // KR-9: archived hidden by default (toggle to show), pinned surface at top.
  getVisibleSessions: (gatewayId) => {
    const state = get();
    const rows = state.sessions.get(gatewayId)?.values() ?? [];
    const sessions = Array.from(rows) as SessionRow[];

    // Archive index: reconstruct archived rows that fell out of the
    // memory-only store after a relaunch (the wire never returns them).
    let archivedStubs: ReturnType<typeof import('@/services/archive-index').getArchiveIndex> = [];
    try {
      // Lazy import to avoid a store↔service cycle at module load.
      const { getArchiveIndex } = require('@/services/archive-index') as
        typeof import('@/services/archive-index');
      archivedStubs = getArchiveIndex(gatewayId);
    } catch {
      archivedStubs = [];
    }
    for (const stub of archivedStubs) {
      if (!sessions.some(s => s.id === stub.id)) {
        sessions.push(deriveSessionRow({
          ...stub,
          started_at: stub.last_active,
          ended_at: null,
          end_reason: null,
          message_count: 0,
          api_call_count: 0,
          tool_call_count: 0,
          input_tokens: 0,
          output_tokens: 0,
          cache_read_tokens: 0,
          cache_write_tokens: 0,
          reasoning_tokens: 0,
          estimated_cost_usd: null,
          actual_cost_usd: null,
          pinned: false,
          parent_session_id: null,
          hidden: false,
          user_id: null,
        } as unknown as SessionResponse, Date.now() / 1000));
      }
    }

    const filtered = state.showArchived
      ? sessions
      : sessions.filter(s => !s.archived);

    const pinned = filtered.filter(s => s.pinned);
    const unpinned = filtered.filter(s => !s.pinned);

    // Sort: pinned first (by last_active desc), then unpinned (by last_active desc)
    pinned.sort((a, b) => b.last_active - a.last_active);
    unpinned.sort((a, b) => b.last_active - a.last_active);

    return [...pinned, ...unpinned];
  },

  getSessionById: (gatewayId, id) => get().sessions.get(gatewayId)?.get(id),
}));
