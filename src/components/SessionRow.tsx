import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';
import type { SessionRow as SessionRowData } from '@/store/sessions';

export function SessionRowItem({ session, onPress, onLongPress, onForkPress, hasNewActivity }: {
  session: SessionRowData;
  onPress: (session: SessionRowData) => void;
  onLongPress: (session: SessionRowData) => void;
  /** Present => tapping the fork badge navigates to the parent session. */
  onForkPress?: (session: SessionRowData) => void;
  /** Wire message_count exceeds the stored last-seen count. */
  hasNewActivity?: boolean;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable onPress={() => onPress(session)} onLongPress={() => onLongPress(session)}>
      <View style={[styles.row, { backgroundColor: tokens.card, borderBottomColor: tokens.border }]}>
        {/* Option A (2026-12-02): icon-only source slot — FIXED width so the
            title starts at the same x on every row regardless of source name
            ("Home/CLI" vs "API" pushed titles around). The source NAME moves
            into the model meta line below the title. */}
        <View style={styles.sourceSlot} accessibilityLabel={`Source: ${session.sourceBadge}`}>
          <Ionicons name={session.sourceIcon as never} size={16} color={tokens.muted} />
        </View>
        <View style={styles.content}>
          <Text style={[styles.title, { color: tokens.text }]} numberOfLines={1}>
            {session.title}
          </Text>
          <Text style={[styles.model, { color: tokens.muted }]} numberOfLines={1}>
            {[session.model, session.sourceBadge].filter(Boolean).join(' · ')}
          </Text>
          <Text style={[styles.preview, { color: tokens.muted }]} numberOfLines={1}>
            {session.preview}
          </Text>
        </View>
        <View style={styles.meta}>
          <View style={styles.timeRow}>
            {hasNewActivity && (
              <View
                style={[styles.newDot, { backgroundColor: tokens.accent }]}
                accessibilityLabel="New messages since last opened"
              />
            )}
            <Text style={[styles.time, { color: tokens.muted }]}>{session.relativeTime}</Text>
          </View>
          <View style={styles.metaBottom}>
            {/* Fork marker lives in the trailing meta column — leading
                elements vary by row and must not shift the title column. */}
            {session.isFork && (
              <Pressable
                onPress={() => onForkPress?.(session)}
                disabled={!onForkPress}
                accessibilityLabel="Open parent session"
                hitSlop={6}
              >
                <Ionicons name="git-branch" size={12} color={tokens.accent} />
              </Pressable>
            )}
            {session.isActive && (
              <View style={[styles.dot, { backgroundColor: tokens.success }]} />
            )}
            {/* Unknown pricing renders NOTHING here — a bare dash read like
                an unfinished affordance. The detail page keeps its honest —. */}
            {session.costDisplay !== '—' && (
              <Text style={[styles.cost, { color: tokens.muted }]}>{session.costDisplay}</Text>
            )}
          </View>
        </View>
      </View>
    </Pressable>
  );
}

export const SessionRow = memo(SessionRowItem);

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10,
  },
  sourceSlot: {
    width: 26,                // fixed: alignment column for the icon
    alignItems: 'center',
  },
  forkBadge: {
    width: 26,
    alignItems: 'center',
  },
  content: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
  },
  model: {
    fontSize: 12,
  },
  preview: {
    fontSize: 12,
  },
  meta: {
    alignItems: 'flex-end',
    gap: 4,
  },
  time: {
    fontSize: 11,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  newDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  metaBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  cost: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
});
