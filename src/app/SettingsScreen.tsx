import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { ComponentProps } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';
import { useGatewayStore } from '@/store/gateway';
import { useFeature } from '@/hooks/useFeature';
import { ProUpgradePrompt } from '@/components/ProUpgradePrompt';
import { ScreenHeader } from '@/components/ScreenHeader';
import type { RootStackParamList } from './navigation-types';

type SettingsNav = NativeStackNavigationProp<RootStackParamList>;
type IonName = ComponentProps<typeof Ionicons>['name'];
type SettingsRoute = 'SettingsAppearance' | 'SettingsGateway';

interface HubRow {
  icon: IonName;
  label: string;
  sublabel?: string;
  route: SettingsRoute;
}

export default function SettingsScreen() {
  const { tokens } = useTheme();
  const navigation = useNavigation<SettingsNav>();
  const activeGateway = useGatewayStore((s) => s.gateways.find((g) => g.id === s.activeGatewayId));
  // Phase 6: license status from the feature-flag system (audit W1) — the
  // flag set is all-Pro today, so any Pro feature name reflects license state.
  const isLicensed = useFeature('cost_dashboard');

  const rows: HubRow[] = [
    { icon: 'color-palette-outline', label: 'Appearance', sublabel: 'Theme & skin', route: 'SettingsAppearance' },
    {
      icon: 'server-outline',
      label: 'Gateway',
      sublabel: activeGateway ? `Paired: ${activeGateway.profile ?? 'default'}` : 'Not paired',
      route: 'SettingsGateway',
    },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['top']}>
      <ScreenHeader title="Settings" />
      <View style={styles.content}>
        {rows.map(({ icon, label, sublabel, route }) => (
          <Pressable
            key={route}
            onPress={() => navigation.navigate(route)}
            style={[styles.row, { backgroundColor: tokens.card, borderColor: tokens.border }]}
          >
            <Ionicons name={icon} size={20} color={tokens.accent} />
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: tokens.text }]}>{label}</Text>
              {sublabel ? (
                <Text style={[styles.rowSub, { color: tokens.muted }]}>{sublabel}</Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={tokens.muted} />
          </Pressable>
        ))}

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
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    gap: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderRadius: 10,
    padding: 14,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  rowSub: {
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
