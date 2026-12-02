import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';
import type { SessionRow as SessionRowData } from '@/store/sessions';

export function SessionRowItem({ session, onPress, onLongPress }: {
  session: SessionRowData;
  onPress: (session: SessionRowData) => void;
  onLongPress: (session: SessionRowData) => void;
}) {
  const { tokens } = useTheme();
  return (
    <Pressable onPress={() => onPress(session)} onLongPress={() => onLongPress(session)}>
      <View style={[styles.row, { backgroundColor: tokens.card, borderBottomColor: tokens.border }]}>
        {/* Source pill: theme-token colors only — background sits inside the
            card in both light and dark themes, so the label stays readable
            under any skin (the old unstyled Text inherited the OS default
            color: black on dark cards). */}
        <View
          style={[styles.badge, { backgroundColor: tokens.background, borderColor: tokens.border }]}
          accessibilityLabel={`Source: ${session.sourceBadge}`}
        >
          <Ionicons name={session.sourceIcon as never} size={12} color={tokens.muted} />
          <Text style={[styles.badgeText, { color: tokens.muted }]}>{session.sourceBadge}</Text>
        </View>
        {session.isFork && (
          <View
            style={[styles.badge, { backgroundColor: tokens.background, borderColor: tokens.border }]}
            accessibilityLabel="Forked session"
          >
            <Ionicons name="git-branch" size={12} color={tokens.accent} />
          </View>
        )}
        <View style={styles.content}>
          <Text style={[styles.title, { color: tokens.text }]} numberOfLines={1}>
            {session.title}
          </Text>
          <Text style={[styles.model, { color: tokens.muted }]}>{session.model}</Text>
          <Text style={[styles.preview, { color: tokens.muted }]} numberOfLines={1}>
            {session.preview}
          </Text>
        </View>
        <View style={styles.meta}>
          <Text style={[styles.time, { color: tokens.muted }]}>{session.relativeTime}</Text>
          <View style={styles.metaBottom}>
            {session.isActive && (
              <View style={[styles.dot, { backgroundColor: tokens.success }]} />
            )}
            <Text style={[styles.cost, { color: tokens.muted }]}>{session.costDisplay}</Text>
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
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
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
