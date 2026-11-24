import { ReactNode } from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Shared tab-screen header: bordered top row, bold title left-aligned,
 * optional right-side actions. Canonical style = the Sessions header
 * (screenTitle typography: 20pt/700). Every tab screen renders this so the
 * three tabs present one consistent header (they were bespoke and diverged:
 * 20pt bordered vs 28pt floating vs 24pt centered).
 */
export function ScreenHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  const { tokens } = useTheme();
  return (
    <View style={[styles.header, { borderBottomColor: tokens.border }]}>
      <Text style={[styles.title, { color: tokens.text }]}>{title}</Text>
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
