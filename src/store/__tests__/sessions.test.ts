import {
  deriveSessionRow,
  relativeTime,
  formatCost,
  SOURCE_BADGES,
  NON_SESSION_SOURCES,
  KNOWN_PLATFORM_SOURCES,
  deriveMessagingGroups,
  useSessionsStore,
  type SessionRow,
} from '../sessions';
import { orderPinnedRows } from '@/services/pin-order';
import type { SessionResponse } from '@/services/gateway-api';
import { makeSession } from '@/test/helpers';

const NOW = 1_000_000;

describe('relativeTime (§2.3 — KR-8 bucket formatting)', () => {
  it('buckets: <60s just now, minutes, hours, yesterday, days', () => {
    const cases: [number, string][] = [
      [NOW - 30, 'just now'],
      [NOW - 59, 'just now'],
      [NOW - 90, '1m ago'],
      [NOW - 59 * 60, '59m ago'],
      [NOW - 2 * 3600, '2h ago'],
      [NOW - 20 * 3600, '20h ago'],
      [NOW - 23 * 3600, '23h ago'],
      [NOW - 25 * 3600, 'yesterday'],
      [NOW - 47 * 3600, 'yesterday'],
      [NOW - 3 * 86400, '3d ago'],
    ];
    for (const [ts, expected] of cases) {
      expect(relativeTime(ts, NOW)).toBe(expected);
    }
  });

  it('relativeTime never negative — future ts → "just now" (Math.max(0,…))', () => {
    expect(relativeTime(NOW + 9999, NOW)).toBe('just now');
  });
});

describe('formatCost (§2.3 — KR-19 the honest-cost rule)', () => {
  it('KR-19: cost 0.0 → dash (unknown ≠ free; never $0.00)', () => {
    expect(formatCost(0, null)).toBe('—');
    expect(formatCost(0.0, 0.0)).toBe('—');
  });

  it('KR-19: actual wins over estimated', () => {
    expect(formatCost(0.5, 0.25)).toBe('$0.2500');
  });

  it('KR-19: null + null → dash; nonzero → $4dp', () => {
    expect(formatCost(null, null)).toBe('—');
    expect(formatCost(0.01234567, null)).toBe('$0.0123');
  });

  it('estimated used when actual is null', () => {
    expect(formatCost(1.5, null)).toBe('$1.5000');
  });
});

describe('deriveSessionRow (§2.3 — KR-8 row fields)', () => {
  it('isActive window: ended_at null + last_active within 900s → true; beyond → false', () => {
    const fresh = makeSession({
      ended_at: null,
      last_active: NOW - 899,
    });
    expect(deriveSessionRow(fresh, NOW).isActive).toBe(true);

    const stale = makeSession({
      ended_at: null,
      last_active: NOW - 901,
    });
    expect(deriveSessionRow(stale, NOW).isActive).toBe(false);
  });

  it('ended_at set → not active regardless of recency', () => {
    const ended = makeSession({
      ended_at: NOW - 30,
      last_active: NOW - 30,
    });
    expect(deriveSessionRow(ended, NOW).isActive).toBe(false);
  });

  it('source badge: known source mapped; unknown raw passthrough', () => {
    expect(deriveSessionRow(makeSession({ source: 'api_server' }), NOW).sourceBadge).toBe(SOURCE_BADGES['api_server']);
    expect(deriveSessionRow(makeSession({ source: 'desktop' }), NOW).sourceBadge).toBe('Desktop');
    expect(deriveSessionRow(makeSession({ source: 'local' }), NOW).sourceBadge).toBe('Home/CLI');
    expect(deriveSessionRow(makeSession({ source: 'some_new_source' }), NOW).sourceBadge).toBe('some_new_source');
  });

  it('deriveSessionRow formats cost + relative time onto the row', () => {
    const row = deriveSessionRow(makeSession({ estimated_cost_usd: 0.75, actual_cost_usd: null, last_active: NOW - 30 }), NOW);
    expect(row.costDisplay).toBe('$0.7500');
    expect(row.relativeTime).toBe('just now');
  });
});

const GW = 'gw1';
const GW2 = 'gw2';

function resetStore() {
  useSessionsStore.setState({
    sessions: new Map<string, Map<string, SessionRow>>(),
    lastSyncWatermark: new Map<string, number>(),
    loading: false,
    error: null,
    showArchived: false,
  });
}

describe('sessions store (§2.3 — upsert/sort/watermark rules)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('upsertSessions last-write-wins: existing row with newer last_active kept', () => {
    const newer = makeSession({ id: 's1', last_active: 2000 });
    const older = makeSession({ id: 's1', last_active: 1000 });
    useSessionsStore.getState().upsertSessions(GW, [newer]);
    useSessionsStore.getState().upsertSessions(GW, [older]);
    expect(useSessionsStore.getState().getSessionById(GW, 's1')!.last_active).toBe(2000);
  });

  it('upsertSessions replaced by newer last_active on next sync', () => {
    useSessionsStore.getState().upsertSessions(GW, [makeSession({ id: 's1', last_active: 1000 })]);
    useSessionsStore.getState().upsertSessions(GW, [makeSession({ id: 's1', last_active: 3000 })]);
    expect(useSessionsStore.getState().getSessionById(GW, 's1')!.last_active).toBe(3000);
  });

  it('pinned-first sort in getVisibleSessions (pinned desc before unpinned desc)', () => {
    const rows: SessionResponse[] = [
      makeSession({ id: 'u-new', pinned: false, last_active: 5000 }),
      makeSession({ id: 'u-old', pinned: false, last_active: 1000 }),
      makeSession({ id: 'p-old', pinned: true, last_active: 2000 }),
      makeSession({ id: 'p-new', pinned: true, last_active: 4000 }),
    ];
    useSessionsStore.getState().upsertSessions(GW, rows);
    const visible = useSessionsStore.getState().getVisibleSessions(GW).map(s => s.id);
    expect(visible).toEqual(['p-new', 'p-old', 'u-new', 'u-old']);
  });

  it('KR-9: archived hidden by default; toggle shows them', () => {
    useSessionsStore.getState().upsertSessions(GW, [
      makeSession({ id: 'live', archived: false }),
      makeSession({ id: 'arch', archived: true }),
    ]);

    expect(useSessionsStore.getState().getVisibleSessions(GW).map(s => s.id)).toEqual(['live']);

    useSessionsStore.getState().setShowArchived(true);
    expect(useSessionsStore.getState().getVisibleSessions(GW).map(s => s.id)).toEqual(['live', 'arch']);
  });

  it('updateWatermark never moves backwards (monotonic, per gateway)', () => {
    useSessionsStore.getState().updateWatermark(GW, 500);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW)).toBe(500);
    useSessionsStore.getState().updateWatermark(GW, 100);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW)).toBe(500);
    useSessionsStore.getState().updateWatermark(GW, 900);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW)).toBe(900);
  });

  it('watermarks of different gateways are independent', () => {
    useSessionsStore.getState().updateWatermark(GW, 500);
    useSessionsStore.getState().updateWatermark(GW2, 9000);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW)).toBe(500);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW2)).toBe(9000);
  });

  it('removeSession deletes the row; getSessionById reflects store', () => {
    useSessionsStore.getState().upsertSessions(GW, [makeSession({ id: 's9' })]);
    expect(useSessionsStore.getState().getSessionById(GW, 's9')).toBeDefined();
    useSessionsStore.getState().removeSession(GW, 's9');
    expect(useSessionsStore.getState().getSessionById(GW, 's9')).toBeUndefined();
  });
});

// === Phase 2b — per-gateway scoping (PR-2) ===

describe('sessions store scoping (Phase 2b — nested Map keyed by gatewayId)', () => {
  beforeEach(() => {
    resetStore();
  });

  it('rows for different gateways live in separate maps (no cross-profile bleed)', () => {
    useSessionsStore.getState().upsertSessions(GW, [makeSession({ id: 'only-gw1' })]);
    useSessionsStore.getState().upsertSessions(GW2, [makeSession({ id: 'only-gw2' })]);

    expect(useSessionsStore.getState().getVisibleSessions(GW).map(s => s.id)).toEqual(['only-gw1']);
    expect(useSessionsStore.getState().getVisibleSessions(GW2).map(s => s.id)).toEqual(['only-gw2']);
  });

  it('unknown gateway id yields an empty view, not a throw', () => {
    expect(useSessionsStore.getState().getVisibleSessions('never-paired')).toEqual([]);
    expect(useSessionsStore.getState().getSessionById('never-paired', 's1')).toBeUndefined();
  });

  it('wipeGateway clears that gateway’s rows + watermark; others survive', () => {
    useSessionsStore.getState().upsertSessions(GW, [makeSession({ id: 'a' })]);
    useSessionsStore.getState().upsertSessions(GW2, [makeSession({ id: 'b' })]);
    useSessionsStore.getState().updateWatermark(GW, 123);
    useSessionsStore.getState().updateWatermark(GW2, 456);

    useSessionsStore.getState().wipeGateway(GW);

    expect(useSessionsStore.getState().getVisibleSessions(GW)).toEqual([]);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW)).toBeUndefined();
    expect(useSessionsStore.getState().getVisibleSessions(GW2).map(s => s.id)).toEqual(['b']);
    expect(useSessionsStore.getState().lastSyncWatermark.get(GW2)).toBe(456);
  });
});

// === Phase 2b — rail grouping (PR-4) ===

describe('deriveMessagingGroups (Phase 2b — PR-4 per-source sections)', () => {
  it('telegram/discord rows land in their own sections, most-recent group first', () => {
    const rows = [
      makeSession({ id: 't1', source: 'telegram', last_active: 500 }),
      makeSession({ id: 't2', source: 'telegram', last_active: 900 }),
      makeSession({ id: 'd1', source: 'discord', last_active: 700 }),
      makeSession({ id: 'api1', source: 'api_server', last_active: 800 }),
    ];
    const derived = rows.map(r => deriveSessionRow(r, NOW));
    const groups = deriveMessagingGroups(derived);
    expect(groups.map(g => g.source)).toEqual(['telegram', 'discord']);
    expect(groups[0]!.rows.map(s => s.id)).toEqual(['t2', 't1']);
    expect(groups[1]!.rows.map(s => s.id)).toEqual(['d1']);
  });

  it('pinned rows are excluded from groups (Pinned section only)', () => {
    const rows = [makeSession({ id: 't1', source: 'telegram', pinned: true })];
    const groups = deriveMessagingGroups(rows.map(r => deriveSessionRow(r, NOW)));
    expect(groups).toEqual([]);
  });

  it('unknown/missing sources and NON_SESSION_SOURCES never form groups', () => {
    const rows = [makeSession({ id: 'u1', source: 'mystery_source' })];
    expect(deriveMessagingGroups(rows.map(r => deriveSessionRow(r, NOW)))).toEqual([]);
    for (const src of NON_SESSION_SOURCES) {
      const r = [makeSession({ id: `x-${src}`, source: src })].map(r2 => deriveSessionRow(r2, NOW));
      expect(deriveMessagingGroups(r)).toEqual([]);
    }
    expect(typeof SOURCE_BADGES['api_server']).toBe('string');
    expect(typeof SOURCE_BADGES['unknown_badge_source']).toBe('undefined');
  });

  it('source icon: known sources map to Ionicons glyphs; unknown gets the generic chat glyph', () => {
    expect(deriveSessionRow(makeSession({ source: 'local' }), NOW).sourceIcon).toBe('desktop-outline');
    expect(deriveSessionRow(makeSession({ source: 'desktop' }), NOW).sourceIcon).toBe('desktop-outline');
    expect(deriveSessionRow(makeSession({ source: 'api_server' }), NOW).sourceIcon).toBe('phone-portrait-outline');
    expect(deriveSessionRow(makeSession({ source: 'mystery_source' }), NOW).sourceIcon).toBe('chatbubble-ellipses-outline');
  });

  it('registry sanity: every KNOWN_PLATFORM_SOURCES member is meant for its own section', () => {
    expect(KNOWN_PLATFORM_SOURCES.has('telegram')).toBe(true);
    expect(KNOWN_PLATFORM_SOURCES.has('email')).toBe(true);
    expect(NON_SESSION_SOURCES.has('api_server')).toBe(true);
  });
});

// === Phase 2b — pin order (PR-3) ===

describe('orderPinnedRows (Phase 2b — PR-3 hand-picked pin order)', () => {
  const row = (id: string, last_active: number): SessionRow =>
    deriveSessionRow(makeSession({ id, pinned: true, last_active }), NOW);

  it('hand-picked order applied; rows missing from the order fall back to recency; no blanks', () => {
    const pinned = [row('a', 100), row('b', 200), row('c', 300)];
    expect(orderPinnedRows(pinned, ['b', 'a']).map(s => s.id)).toEqual(['b', 'a', 'c']);
  });

  it('empty order list → server-recency order (never blank)', () => {
    const pinned = [row('a', 100), row('b', 200)];
    expect(orderPinnedRows(pinned, []).map(s => s.id)).toEqual(['b', 'a']);
  });

  it('order entries without matching rows are ignored', () => {
    const pinned = [row('a', 100)];
    expect(orderPinnedRows(pinned, ['gone', 'a']).map(s => s.id)).toEqual(['a']);
  });
});
