import { useCallback } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme/ThemeProvider';
import type { SkinName, ThemeMode } from '@/theme/tokens';
import { useGatewayStore } from '@/store/gateway';
import { AuthService } from '@/services/auth';
import { useFeature } from '@/hooks/useFeature';
import { ProUpgradePrompt } from '@/components/ProUpgradePrompt';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SegmentedControl, type SegmentOption } from '@/components/SegmentedControl';

type THEME_MODE = ThemeMode;
const THEME_OPTIONS: readonly SegmentOption<ThemeMode>[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const SKIN_ORDER: readonly SkinName[] = [
  'default',
  'ares',
  'mono',
  'slate',
  'daylight',
  'warm-lightmode',
  'poseidon',
  'sisyphus',
  'charizard',
];

function nextOf<T>(current: T, order: readonly T[]): T {
  const idx = order.indexOf(current);
  const nextIndex = (idx + 1) % order.length;
  return order[nextIndex] ?? current;
}

export default function SettingsScreen() {
  const { theme, skin, setTheme, setSkin, tokens } = useTheme();
  // The phone's actual scheme — surfaced under the segmented control when
  // System is selected.
  const systemScheme = useColorScheme();
  // Phase 6: license status from the feature-flag system (audit W1) — the
  // flag set is all-Pro today, so any Pro feature name reflects license state.
  const isLicensed = useFeature('cost_dashboard');

  // Audit W4: unpair flow — AuthService.deleteKey finally has a caller.
  const activeGatewayId = useGatewayStore((s) => s.activeGatewayId);
  const activeGateway = useGatewayStore((s) =>
    s.gateways.find((g) => g.id === s.activeGatewayId),
  );
  const removeGateway = useGatewayStore((s) => s.removeGateway);

  const resetGateway = useCallback(async () => {
    if (!activeGatewayId) return;
    await AuthService.deleteKey(activeGatewayId);
    removeGateway(activeGatewayId);
    // RootNavigator switches back to Pairing automatically once the gateway
    // list empties — no explicit navigation needed.
  }, [activeGatewayId, removeGateway]);

  const confirmResetGateway = useCallback(() => {
    Alert.alert(
      'Reset gateway?',
      `"${activeGateway?.label ?? 'This gateway'}" and its stored API key will be removed. You will return to the Pairing screen.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset', style: 'destructive', onPress: () => void resetGateway() },
      ],
    );
  }, [activeGateway, resetGateway]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['top']}>
      <ScreenHeader title="Settings" />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Appearance — theme mode as a desktop-style segmented control
            (Light | Dark | System). 'system' resolves through the phone's
            color scheme (ThemeProvider: useColorScheme). */}
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: tokens.muted }]}>APPEARANCE</Text>
          <SegmentedControl<THEME_MODE>
            options={THEME_OPTIONS}
            value={theme}
            onChange={setTheme}
          />
          {theme === 'system' && (
            <Text style={[styles.hint, { color: tokens.muted }]}>
              Following system: {systemScheme ?? 'unknown'}
            </Text>
          )}
        </View>

        <Pressable onPress={() => setSkin(nextOf(skin, SKIN_ORDER))} hitSlop={8}>
          <Text style={{ color: tokens.accent }}>Skin: {skin} (tap to cycle)</Text>
        </Pressable>

        {/* Phase 6: license status (audit W1) */}
        <View style={styles.licenseSection}>
          <Text style={{ color: tokens.text }}>
            License: {isLicensed ? 'Pro' : 'Free'}
          </Text>
          {!isLicensed && (
            <Text style={{ color: tokens.muted }}>
              Pro features (cost analytics, budget alerts) are locked.
            </Text>
          )}
        </View>

        {!isLicensed && (
          <View style={styles.upgradeBox}>
            <ProUpgradePrompt feature="Cost Analytics" />
          </View>
        )}

        {/* Audit W4: unpair / switch-gateway affordance */}
        {activeGatewayId && (
          <Pressable onPress={confirmResetGateway} hitSlop={8}>
            <Text style={{ color: tokens.error }}>Reset Gateway ({activeGateway?.label ?? 'paired'})</Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 24,
    gap: 16,
  },
  section: {
    gap: 8,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  hint: {
    fontSize: 12,
  },
  licenseSection: {
    alignItems: 'flex-start',
    gap: 4,
  },
  upgradeBox: {
    flex: 1,
    alignSelf: 'stretch',
  },
});
