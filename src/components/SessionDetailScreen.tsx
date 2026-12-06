import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRoute, type RouteProp } from '@react-navigation/native';
import { useTheme } from '@/theme/ThemeProvider';
import { useGatewayAPI } from '@/app/composition';
import { formatCost, relativeTime, useSessionsStore } from '@/store/sessions';
import type { SessionResponse } from '@/services/gateway-api';
import type { RootStackParamList } from '@/app/navigation';

type SessionDetailRoute = RouteProp<RootStackParamList, 'SessionDetail'>;

// Wire-verified 2026-12-02: GET /api/sessions/:id OMITS list-only fields —
// last_active and preview are absent entirely (the LIST endpoint computes
// them). Every numeric formatter here is null-safe because of that.
function num(v: unknown): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString() : '—';
}
function ts(v: unknown): string {
  return typeof v === 'number' && Number.isFinite(v)
    ? new Date(v * 1000).toLocaleString()
    : '—';
}

/**
 * Plan §2.6 session detail (was a stub — audit W5): full SessionResponse
 * fields for one session, fetched live from the gateway.
 */
export default function SessionDetailScreen() {
  const route = useRoute<SessionDetailRoute>();
  const { sessionId, gatewayId } = route.params;
  const { tokens } = useTheme();
  const api = useGatewayAPI(gatewayId);

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // last_active/preview are ABSENT from the detail endpoint — fall back to
  // the list-synced store row (which carries the computed last_active).
  // Hook MUST sit above the early returns (rules of hooks).
  const storedRow = useSessionsStore((s) =>
    s.getSessionById(gatewayId, sessionId));

  useEffect(() => {
    let cancelled = false;
    void api.getSession(sessionId)
      .then((s) => {
        if (!cancelled) {
          setSession(s);
          setFetchedAt(Date.now());
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => { cancelled = true; };
  }, [api, sessionId]);

  if (error) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['left', 'right', 'bottom']}>
        <Text style={[styles.error, { color: tokens.error }]}>{error}</Text>
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['left', 'right', 'bottom']}>
        <Text style={[styles.muted, { color: tokens.muted }]}>Loading…</Text>
      </SafeAreaView>
    );
  }

  const rows: [string, string][] = [
    ['Title', session.title ?? '—'],
    ['Model', session.model || '—'],
    ['Source', session.source ?? '—'],
    ['Status', session.ended_at === null ? 'Active' : `Ended (${session.end_reason ?? 'unknown'})`],
    ['Messages', num(session.message_count)],
    ['API calls', num(session.api_call_count)],
    ['Tool calls', num(session.tool_call_count)],
    ['Input tokens', num(session.input_tokens)],
    ['Output tokens', num(session.output_tokens)],
    ['Cache read', num(session.cache_read_tokens)],
    ['Cache write', num(session.cache_write_tokens)],
    ['Reasoning tokens', num(session.reasoning_tokens)],
    ['Cost', formatCost(session.estimated_cost_usd, session.actual_cost_usd)],
    ['Started', ts(session.started_at)],
    // Prefer the store row's last_active (list endpoint computes it); the
    // detail response never carries it.
    ['Last active',
      typeof session.last_active === 'number'
        ? relativeTime(session.last_active, fetchedAt / 1000)
        : storedRow
          ? relativeTime(storedRow.last_active, fetchedAt / 1000)
          : '—'],
    ['Parent session', session.parent_session_id ?? '—'],
    ['Pinned', session.pinned ? 'Yes' : 'No'],
    ['Archived', session.archived ? 'Yes' : 'No'],
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        {rows.map(([label, value]) => (
          <View key={label} style={styles.row}>
            <Text style={[styles.label, { color: tokens.muted }]}>{label}</Text>
            <Text numberOfLines={2} style={[styles.value, { color: tokens.text }]}>{value}</Text>
          </View>
        ))}
        {session.preview ? (
          <View style={styles.row}>
            <Text style={[styles.label, { color: tokens.muted }]}>Preview</Text>
            <Text style={[styles.value, { color: tokens.text }]}>{session.preview}</Text>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 10,
  },
  row: {
    gap: 2,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  value: {
    fontSize: 15,
  },
  error: {
    fontSize: 14,
    padding: 16,
  },
  muted: {
    fontSize: 14,
    padding: 16,
  },
});
