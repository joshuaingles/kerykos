import { ReactNode } from 'react';
import { Pressable, Text, View, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Shared tab-screen header: bordered top row, bold title left-aligned,
 * optional right-side actions. Canonical style = the Sessions header
 * (screenTitle typography: 20pt/700). Every tab screen renders this so the
 * three tabs present one consistent header (they were bespoke and diverged:
 * 20pt bordered vs 28pt floating vs 24pt centered).
 */
export function ScreenHeader({
  title,
  actions,
  onBack,
}: {
  title: string;
  actions?: ReactNode;
  onBack?: () => void;
}) {
  const { tokens } = useTheme();
  return (
    <View
      style={[
        styles.header,
        // Space-between only when actions exist — otherwise the title hugs
        // the back chevron (with no actions, space-between shoves the title
        // to the far edge).
        actions ? { justifyContent: 'space-between' } : { justifyContent: 'flex-start' },
        { borderBottomColor: tokens.border },
      ]}
    >
      {onBack && (
        <Pressable onPress={onBack} hitSlop={8} accessibilityLabel="Go back">
          <Ionicons name="chevron-back" size={24} color={tokens.accent} />
        </Pressable>
      )}
      <Text style={[styles.title, !onBack && { marginLeft: 4 }, { color: tokens.text }]}>{title}</Text>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: 16,
  },
});
