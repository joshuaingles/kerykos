import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import { useGatewayStore } from '@/store/gateway';
import { AuthService } from '@/services/auth';
import {
  useSessionsStore,
  SOURCE_BADGES,
  NON_SESSION_SOURCES,
  KNOWN_PLATFORM_SOURCES,
  deriveMessagingGroups,
  type SessionRow as SessionRowType,
} from '@/store/sessions';
import { SessionSyncEngine } from '@/services/session-sync';
import { getArchivedIds } from '@/services/archive-index';
import { seedBaseline, hasNewActivity } from '@/services/last-seen';
import type { JobRecord } from '@/services/gateway-api';
import { useSessionActions } from '@/hooks/useSessionActions';
import { SessionActionSheet, type SessionAction } from '@/components/SessionActionSheet';
import { useForegroundSync } from '@/hooks/useForegroundSync';
import {
  getPinOrder,
  prependPinOrder,
  movePinOrder,
  removeFromPinOrder,
  orderPinnedRows,
  getMessagingOpen,
  setMessagingOpen,
} from '@/services/pin-order';
import { formatNextRunAt, jobMetaLine } from '@/services/job-format';
import { SessionRow } from '@/components/SessionRow';
import { useGatewayAPISafe } from './composition';
import { ScreenHeader } from '@/components/ScreenHeader';
import type { RootStackParamList } from './navigation-types';
import { goPairing } from './navigation-actions';

type SessionsNav = NativeStackNavigationProp<RootStackParamList>;

const SEARCH_DEBOUNCE_MS = 200;   // PR-6
const GROUP_PREVIEW_ROWS = 3;    // PR-4: show 3, disclose the rest
// Full sync carries the reconciliation (prune + archive index) that catches
// out-of-band changes (desktop-side deletes/archives) — deltas never carry
// deletions. After the first full sync per app-session, re-run it whenever a
// sync trigger fires more than this long after the last full pass.
const FULL_RECONCILE_INTERVAL_MS = 5 * 60 * 1000;

// FlashList item shapes for the four rail sections.
type RailItem =
  | { key: string; type: 'header'; title: string }
  | { key: string; type: 'session'; session: SessionRowType }
  | { key: string; type: 'groupHeader'; group: string; label: string; open: boolean; total: number }
  | { key: string; type: 'more'; group: string; count: number }
  | { key: string; type: 'job'; job: JobRecord };

function jobItemKey(job: JobRecord): string {
  return `job-${job.id}`;
}

export default function SessionsScreen() {
  const { tokens } = useTheme();
  const navigation = useNavigation<SessionsNav>();
  const activeGatewayId = useGatewayStore((s) => s.activeGatewayId);
  const gateways = useGatewayStore((s) => s.gateways);
  const setActive = useGatewayStore((s) => s.setActive);
  const removeGateway = useGatewayStore((s) => s.removeGateway);
  const { loading, error, showArchived, setShowArchived, getVisibleSessions, upsertSessions, setLoading, setError, updateWatermark, lastSyncWatermark } =
    useSessionsStore();

  // Composition root is the only GatewayAPI source (NFR-6, audit W2).
  const api = useGatewayAPISafe(activeGatewayId);

  // Full sync once per app-session per gateway; ref (not state) so a gateway
  // switch triggers re-full-sync without stale-closure ambiguity.
  const syncedGateways = useRef<Set<string>>(new Set());
  // Wall clock of the last full sync per gateway (memory is fine: app start
  // always full-syncs, which resets the staleness clock anyway).
  const lastFullSyncAt = useRef<Record<string, number>>({});
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [jobsError, setJobsError] = useState<string | null>(null);
  // Collapsible messaging-group open state, seeded from MMKV per gateway.
  const [messagingOpen, setMessagingOpenState] = useState<Record<string, boolean>>(() => activeGatewayId ? getMessagingOpen(activeGatewayId) : {});
  // Hand-picked pin order (MMKV persisted, per gateway).
  const [pinOrder, setPinOrderState] = useState<string[]>(() => activeGatewayId ? getPinOrder(activeGatewayId) : []);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // PR-6: 200ms debounced client-side filter input.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setQuery(searchInput.trim()), SEARCH_DEBOUNCE_MS);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchInput]);

  const trimmedQuery = query;
  // sessionsMap: the store REPLACES the Map on every upsert — subscribing to
  // it (not just gatewayId) is what invalidates this memo when rows land.
  // Without it, a full sync that finishes after mount serves a stale empty
  // memo and the screen reads "No sessions yet" forever (relaunch case).
  const sessionsMap = useSessionsStore((s) => s.sessions);
  const showArchivedField = useSessionsStore((s) => s.showArchived);
  const scopedSessions = useMemo(
    () => (activeGatewayId ? getVisibleSessions(activeGatewayId) : []),
    // sessionsMap is intentional: the store REPLACES the Map on every upsert,
    // and this memo must recompute when rows land (getVisibleSessions itself
    // never changes identity). showArchivedField: the archive toggle flips a
    // store FIELD without touching the sessions Map — without it in the deps
    // the memo served the stale filtered list and the toggle looked dead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeGatewayId, getVisibleSessions, sessionsMap, showArchivedField],
  );
  const sessions = scopedSessions;

  const runSync = useCallback(async () => {
    if (!api || !activeGatewayId) return;
    const engine = new SessionSyncEngine(api);
    setLoading(true);
    setError(null);
    try {
      const maxLastActive = (s: { last_active: number }) => s.last_active;
      const lastFull = lastFullSyncAt.current[activeGatewayId] ?? 0;
      const fullReconcileDue =
        Date.now() - lastFull > FULL_RECONCILE_INTERVAL_MS;
      if (!syncedGateways.current.has(activeGatewayId) || fullReconcileDue) {
        // Reconcile on full sync: prune local rows the server no longer
        // returns (server-side deletes / deletions from other clients —
        // deltas never carry deletions, so stale rows would live forever).
        const { serverIds } = await engine.fullSync((batch) => {
          upsertSessions(activeGatewayId, batch);
          // Baseline seed inside the batch loop: never-seen sessions start
          // SEEN (old desktop sessions must not badge as unread on day one).
          seedBaseline(activeGatewayId, batch);
        });
        useSessionsStore.getState().pruneSessions(
          activeGatewayId,
          serverIds,
          getArchivedIds(activeGatewayId),
        );
        syncedGateways.current.add(activeGatewayId);
        lastFullSyncAt.current[activeGatewayId] = Date.now();
      } else {
        const watermark = lastSyncWatermark.get(activeGatewayId) ?? 0;
        await engine.incrementalSync(watermark, (batch) => upsertSessions(activeGatewayId, batch));
      }
      const all = useSessionsStore.getState();
      const scopedWatermark = all.lastSyncWatermark.get(activeGatewayId) ?? 0;
      const scopedRows = all.sessions.get(activeGatewayId)?.values() ?? [];
      const newest = Array.from(scopedRows).reduce(
        (acc, s) => Math.max(acc, maxLastActive(s)),
        scopedWatermark,
      );
      updateWatermark(activeGatewayId, newest);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [api, activeGatewayId, lastSyncWatermark, setLoading, setError, upsertSessions, updateWatermark]);

  const fetchJobs = useCallback(async () => {
    if (!api) return;
    setJobsError(null);
    try {
      const resp = await api.listJobs();
      setJobs(resp.jobs);
    } catch (e) {
      // PR-5: section-level error state, never a global failure.
      setJobsError(e instanceof Error ? e.message : String(e));
    }
  }, [api]);

  useEffect(() => {
    // Full sync once per app-session per gateway. Owned here — and ONLY here —
    // so the switch effect's wipe can never race the sync fan-out (they now
    // run sequentially: wipe completes, THEN this effect's sync runs).
    queueMicrotask(() => void runSync());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGatewayId]);

  // PR-2: switching profiles resets per-gateway UI state. NOT wiped on first
  // mount. Session rows are NOT wiped on switch — buckets
  // are keyed per gateway, so switching just reads a different cached bucket
  // (instant) while the sync effect incrementally refreshes it. The old
  // wipe-on-switch was a shared-bucket-era band-aid that bought a blank flash
  // and a wasteful full re-sync per switch.
  useEffect(() => {
    if (!activeGatewayId) return;
    // Deferred: fires after paint, no cascading render in the effect body.
    queueMicrotask(() => {
      setJobs([]);
      setJobsError(null);
      setSearchInput('');
      setQuery('');
      setPinOrderState(getPinOrder(activeGatewayId));
      setMessagingOpenState(getMessagingOpen(activeGatewayId));
      void fetchJobs();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGatewayId]);

  // KR-20: background → foreground triggers incremental sync.
  useForegroundSync(
    useCallback(
      () => Promise.all([
        activeGatewayId ? runSync() : Promise.resolve(),
        fetchJobs(),
      ]).then(() => undefined),
      [activeGatewayId, runSync, fetchJobs],
    ),
  );

  const { createSession, renameSession, deleteSession, forkSession, togglePin, toggleArchive } = useSessionActions(activeGatewayId ?? '', api);

  const openChat = useCallback(
    (session: SessionRowType) => {
      if (!activeGatewayId) return;
      navigation.navigate('Chat', { sessionId: session.id, gatewayId: activeGatewayId });
    },
    [navigation, activeGatewayId],
  );

  const confirmDelete = useCallback(
    (session: SessionRowType) => {
      Alert.alert('Delete this session?', `"${session.title}" will be permanently removed.`, [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            deleteSession(session.id).catch((err) =>
              Alert.alert('Delete failed', (err as Error).message),
            ),
        },
      ]);
    },
    [deleteSession],
  );

  const promptRename = useCallback(
    (session: SessionRowType) => {
      Alert.prompt(
        'Rename session',
        undefined,
        (text) => {
          if (text) void renameSession(session.id, text);
        },
        'plain-text',
        session.title,
      );
    },
    [renameSession],
  );

  // PR-3: optimistic pin/unpin — reorder immediately, PATCH the server,
  // roll back + toast on failure (desktop's optimistic-then-honest rule).
  const applyPin = useCallback(
    (session: SessionRowType, pinned: boolean) => {
      if (pinned) {
        setPinOrderState(prependPinOrder(activeGatewayId ?? '', session.id));
      } else {
        setPinOrderState(removeFromPinOrder(activeGatewayId ?? '', session.id));
      }
      void togglePin(session.id, pinned).catch(() => {
        setPinOrderState(getPinOrder(activeGatewayId ?? ''));
        Alert.alert('Pin failed', 'The gateway rejected the pin update. Please try again.');
      });
    },
    [togglePin, activeGatewayId],
  );

  const movePinned = useCallback(
    (session: SessionRowType, delta: -1 | 1) => {
      setPinOrderState(movePinOrder(activeGatewayId ?? '', session.id, delta));
    },
    [activeGatewayId],
  );

  // Bottom-sheet menu (replaces Alert.alert — Android caps native alerts at
  // 3 buttons, which silently truncated Delete + Cancel off the menu).
  const [menuSession, setMenuSession] = useState<SessionRowType | null>(null);
  const menuActions = useMemo((): SessionAction[] => {
    const session = menuSession;
    if (!session) return [];
    const actions: SessionAction[] = [
      {
        icon: session.pinned ? 'star-outline' : 'star',
        label: session.pinned ? 'Unpin' : 'Pin',
        onPress: () => applyPin(session, !session.pinned),
      },
      {
        icon: 'information-circle-outline',
        label: 'View Details',
        onPress: () => {
          if (activeGatewayId) {
            navigation.navigate('SessionDetail', { sessionId: session.id, gatewayId: activeGatewayId });
          }
        },
      },
      { icon: 'create-outline', label: 'Rename', onPress: () => promptRename(session) },
      {
        icon: session.archived ? 'archive' : 'archive-outline',
        label: session.archived ? 'Unarchive' : 'Archive',
        onPress: () =>
          toggleArchive(session.id, !session.archived).catch((err: unknown) =>
            Alert.alert('Archive failed', err instanceof Error ? err.message : String(err)),
          ),
      },
      {
        icon: 'git-branch-outline',
        label: 'Fork',
        onPress: () => {
          forkSession(session.id).catch((err) =>
            Alert.alert('Fork failed', (err as Error).message),
          );
        },
      },
      {
        icon: 'trash-outline',
        label: 'Delete',
        destructive: true,
        onPress: () => confirmDelete(session),
      },
    ];
    if (session.pinned && activeGatewayId) {
      const order = getPinOrder(activeGatewayId);
      const idx = order.indexOf(session.id);
      let insertAt = 1;
      if (idx > 0) {
        actions.splice(insertAt++, 0, { icon: 'chevron-up', label: 'Move Pin Up', onPress: () => movePinned(session, -1) });
      }
      if (idx !== -1 && idx < order.length - 1) {
        actions.splice(insertAt, 0, { icon: 'chevron-down', label: 'Move Pin Down', onPress: () => movePinned(session, 1) });
      }
    }
    return actions;
  }, [menuSession, applyPin, navigation, promptRename, forkSession, confirmDelete, movePinned, activeGatewayId, toggleArchive]);

  const showContextMenu = useCallback(
    (session: SessionRowType) => {
      setMenuSession(session);
    },
    [],
  );

  const newSession = useCallback(() => {
    // Create AND open: silently landing a row at the bottom of the list
    // reads as "nothing happened" (2026-11-30 user report).
    void createSession()
      .then((session) => {
        if (session && activeGatewayId) {
          navigation.navigate('Chat', { sessionId: session.id, gatewayId: activeGatewayId });
        }
      })
      .catch((err) => {
        Alert.alert('Could not create session', (err as Error).message);
      });
  }, [createSession, navigation, activeGatewayId]);

  // PR-4: rectangular split — pinned (ordered), main-list sessions,
  // per-source messaging groups.
  const pinnedRows = useMemo(
    () => orderPinnedRows(sessions.filter(s => s.pinned), pinOrder),
    [sessions, pinOrder],
  );

  const mainRows = useMemo(
    () => sessions.filter(s => !s.pinned && (
      !s.source
      || NON_SESSION_SOURCES.has(s.source)
      || (SOURCE_BADGES[s.source] === undefined && !KNOWN_PLATFORM_SOURCES.has(s.source))
    )),
    [sessions],
  );

  const messagingGroups = useMemo(
    () => deriveMessagingGroups(sessions),
    [sessions],
  );

  const toggleGroupOpen = useCallback(
    (source: string) => {
      const next = { ...messagingOpen, [source]: !(messagingOpen[source] !== false) };
      if (activeGatewayId) setMessagingOpen(activeGatewayId, source, next[source] === true);
      setMessagingOpenState(getMessagingOpen(activeGatewayId ?? ''));
    },
    [messagingOpen, activeGatewayId],
  );

  // PR-6: debounced client-side filter over the synced store.
  const filterRows = useCallback(
    (rows: SessionRowType[]): SessionRowType[] => {
      if (!trimmedQuery) return rows;
      const q = trimmedQuery.toLowerCase();
      return rows.filter(s =>
        s.title?.toLowerCase().includes(q)
        || s.preview?.toLowerCase().includes(q)
        || s.model?.toLowerCase().includes(q));
    },
    [trimmedQuery],
  );

  const visiblePinned = useMemo(() => filterRows(pinnedRows), [filterRows, pinnedRows]);
  const visibleMain = useMemo(() => filterRows(mainRows), [filterRows, mainRows]);
  const visibleGroups = useMemo(
    () => messagingGroups
      .map(g => ({ ...g, rows: filterRows(g.rows) }))
      .filter(g => g.rows.length > 0),
    [messagingGroups, filterRows],
  );

  // Rail = flat heterogeneous item list over the four sections.
  const railItems = useMemo<RailItem[]>(() => {
    const items: RailItem[] = [];
    if (visiblePinned.length > 0) {
      items.push({ key: 'hdr-pinned', type: 'header', title: 'Pinned' });
      for (const s of visiblePinned) items.push({ key: `s-${s.id}`, type: 'session', session: s });
    }
    if (visibleMain.length > 0) {
      items.push({ key: 'hdr-sessions', type: 'header', title: 'Sessions' });
      for (const s of visibleMain) items.push({ key: `s-${s.id}`, type: 'session', session: s });
    }
    for (const g of visibleGroups) {
      const open = messagingOpen[g.source] !== true;
      items.push({
        key: `g-${g.source}`,
        type: 'groupHeader',
        group: g.source,
        label: g.label,
        open,
        total: g.rows.length,
      });
      if (open) {
        const shown = g.rows.slice(0, GROUP_PREVIEW_ROWS);
        for (const s of shown) items.push({ key: `s-${s.id}`, type: 'session', session: s });
        if (g.rows.length > shown.length) {
          items.push({ key: `more-${g.source}`, type: 'more', group: g.source, count: g.rows.length - shown.length });
        }
      }
    }
    if (jobs.length > 0) {
      items.push({ key: 'hdr-jobs', type: 'header', title: 'Scheduled Jobs' });
      for (const job of jobs) items.push({ key: jobItemKey(job), type: 'job', job });
    }
    return items;
  }, [visiblePinned, visibleMain, visibleGroups, jobs, messagingOpen]);

  const renderItem = useCallback(
    ({ item }: { item: RailItem }) => {
      switch (item.type) {
        case 'header':
          return (
            <Text style={[styles.sectionHeader, { color: tokens.muted }]}>{item.title}</Text>
          );
        case 'session':
          return (
            <SessionRow
              session={item.session}
              hasNewActivity={hasNewActivity(
                activeGatewayId ?? '',
                item.session.id,
                item.session.message_count,
              )}
              onPress={openChat}
              onLongPress={showContextMenu}
              // Fork badge: jump to the parent session. Nested pressable —
              // the row's own press won't fire.
              onForkPress={(row) => {
                if (activeGatewayId && row.parent_session_id) {
                  navigation.navigate('Chat', { sessionId: row.parent_session_id, gatewayId: activeGatewayId });
                }
              }}
            />
          );
        case 'groupHeader': {
          return (
            <Pressable
              onPress={() => toggleGroupOpen(item.group)}
              style={[styles.groupHeader, { borderBottomColor: tokens.border }]}
            >
              <Text style={[styles.groupLabel, { color: tokens.text }]}>{item.label}</Text>
              <Text style={[styles.groupMeta, { color: tokens.muted }]}>
                {item.total} · {item.open ? 'hide' : 'show'}
              </Text>
            </Pressable>
          );
        }
        case 'more':
          return (
            <Pressable onPress={() => toggleGroupOpen(item.group)} style={styles.moreRow}>
              <Text style={{ color: tokens.accent, fontSize: 13 }}>Show {item.count} more</Text>
            </Pressable>
          );
        case 'job':
          return (
            <View style={[styles.jobCard, { backgroundColor: tokens.card, borderBottomColor: tokens.border }]}>
              <Text style={styles.jobIcon}>{'⏰'}</Text>
              <View style={styles.jobContent}>
                <Text style={[styles.jobName, { color: tokens.text }]} numberOfLines={1}>{item.job.name}</Text>
                <Text style={[styles.jobSchedule, { color: tokens.muted }]} numberOfLines={1}>
                  {item.job.schedule?.display || formatNextRunAt(item.job.next_run_at)}
                </Text>
                <Text style={[styles.jobMeta, { color: tokens.muted }]}>{jobMetaLine(item.job)}</Text>
              </View>
              <Text style={[styles.jobNext, { color: tokens.muted }]}>
                {item.job.next_run_at ? formatNextRunAt(item.job.next_run_at) : ''}
              </Text>
            </View>
          );
      }
    },
    [tokens, openChat, showContextMenu, toggleGroupOpen, activeGatewayId, navigation],
  );

  const keyExtractor = useCallback((item: RailItem) => item.key, []);

  const pq = trimmedQuery;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['top']}>
      <ScreenHeader
        title="Sessions"
        actions={
          <>
            <Text
              onPress={() => setShowArchived(!showArchived)}
              style={[styles.filterToggle, { color: showArchived ? tokens.accent : tokens.muted }]}
              suppressHighlighting
            >
              {showArchived ? 'Archived: on' : 'Archived: off'}
            </Text>
            <Text onPress={newSession} style={[styles.filterToggle, { color: tokens.accent }]} suppressHighlighting>
              + New
            </Text>
          </>
        }
      />

      {/* PR-6: debounced client-side search over the synced store. */}
      <TextInput
        style={[styles.searchInput, { backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.text }]}
        placeholder="Search sessions (local only)"
        placeholderTextColor={tokens.muted}
        autoCapitalize="none"
        autoCorrect={false}
        value={searchInput}
        onChangeText={setSearchInput}
      />

      {error ? (
        <Text style={[styles.error, { color: tokens.error }]}>{error}</Text>
      ) : null}
      {jobsError ? (
        <Text style={[styles.error, { color: tokens.muted }]}>Scheduled Jobs unavailable: {jobsError}</Text>
      ) : null}

      <FlashList
        data={railItems}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onRefresh={() => void runSync().then(fetchJobs)}
        refreshing={loading}
        ListEmptyComponent={
          loading ? null : pq.length > 0 ? (
            <View style={styles.empty}>
              <Text style={[styles.emptyTitle, { color: tokens.text }]}>{`No local matches for "${pq}"`}</Text>
              <Text style={[styles.emptyNote, { color: tokens.muted }]}>
                {`Search only covers synced sessions (title, preview, model). Server-side search isn't available on mobile yet.`}
              </Text>
            </View>
          ) : (
            <Text style={[styles.emptyTitle, { color: tokens.muted }]}>No sessions yet.</Text>
          )
        }
      />

      {/* PR-2: profile switcher — one row per gateway record, tap to switch,
          long-press to remove (confirm dialog; deletes the paired key too).
          "+" opens the Pairing screen to add another profile (PR-1). */}
      <View style={[styles.profileRail, { borderTopColor: tokens.border }]}>
        {gateways.map((g) => {
          const active = g.id === activeGatewayId;
          return (
            <Pressable
              key={g.id}
              onPress={() => setActive(g.id)}
              onLongPress={() => {
                Alert.alert(
                  `Remove ${g.profile ?? 'default'}?`,
                  'Removes this profile and its paired key from the app. Sessions on the gateway are not affected.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Remove',
                      style: 'destructive',
                      onPress: () => {
                        void AuthService.deleteKey(g.key_ref.replace(/^gw_key_/, ''));
                        removeGateway(g.id);
                      },
                    },
                  ],
                );
              }}
              style={[styles.profileRow, active && styles.profileRowActive]}
            >
              <View style={[styles.profileDot, { backgroundColor: active ? tokens.accent : tokens.border }]} />
              <Text style={[styles.profileLabel, { color: active ? tokens.text : tokens.muted }]}>
                {g.profile ?? 'default'}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={() => goPairing(navigation)}
          style={styles.profileRow}
        >
          <View style={[styles.profileDot, { backgroundColor: tokens.border }]} />
          <Text style={[styles.profileLabel, { color: tokens.accent, fontWeight: '600' }]}>
            + Add profile
          </Text>
        </Pressable>
      </View>

      <SessionActionSheet
        visible={menuSession !== null}
        title={menuSession?.title ?? ''}
        actions={menuActions}
        onClose={() => setMenuSession(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  filterToggle: {
    fontSize: 13,
    fontWeight: '600',
  },
  searchInput: {
    marginHorizontal: 12,
    marginVertical: 6,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
  },
  error: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    fontSize: 12,
  },
  sectionHeader: {
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 4,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: 'rgba(127,127,127,0.06)',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  groupLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  groupMeta: {
    fontSize: 12,
  },
  moreRow: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  jobCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  jobIcon: {
    fontSize: 16,
  },
  jobContent: {
    flex: 1,
    gap: 2,
  },
  jobName: {
    fontSize: 15,
    fontWeight: '600',
  },
  jobSchedule: {
    fontSize: 12,
  },
  jobMeta: {
    fontSize: 11,
  },
  jobNext: {
    fontSize: 11,
  },
  empty: {
    marginTop: 32,
    paddingHorizontal: 24,
    gap: 6,
  },
  emptyTitle: {
    textAlign: 'center',
    fontSize: 14,
  },
  emptyNote: {
    textAlign: 'center',
    fontSize: 12,
  },
  profileRail: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  profileRowActive: {
    backgroundColor: 'rgba(127,127,127,0.12)',
  },
  profileDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  profileLabel: {
    fontSize: 13,
    fontWeight: '600',
  },
});
