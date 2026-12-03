import { useCallback } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '@/theme/ThemeProvider';
import { useGatewayStore } from '@/store/gateway';
import { AuthService } from '@/services/auth';
import { ScreenHeader } from '@/components/ScreenHeader';

/**
 * Settings → Gateway. Shows the paired gateways and the unpair action for the
 * active one (deletes its stored key + registry record; sessions on the
 * gateway are not affected).
 */
export default function GatewayScreen() {
  const { tokens } = useTheme();
  const navigation = useNavigation();
  const gateways = useGatewayStore((s) => s.gateways);
  const activeGatewayId = useGatewayStore((s) => s.activeGatewayId);
  const removeGateway = useGatewayStore((s) => s.removeGateway);

  const activeGateway = gateways.find((g) => g.id === activeGatewayId);

  const resetGateway = useCallback(async () => {
    if (!activeGatewayId) return;
    await AuthService.deleteKey(activeGatewayId);
    removeGateway(activeGatewayId);
    // If the registry emptied, RootNavigator's initialRouteName logic no
    // longer applies mid-session — goHome-style reset lands us back safely.
    if (useGatewayStore.getState().gateways.length === 0) {
      navigation.goBack();
    }
  }, [activeGatewayId, removeGateway, navigation]);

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
      <ScreenHeader title="Gateway" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.sectionLabel, { color: tokens.muted }]}>PAIRED PROFILES</Text>
        {gateways.map((g) => (
          <View key={g.id} style={[styles.row, { backgroundColor: tokens.card, borderColor: tokens.border }]}>
            <View style={styles.rowText}>
              <Text style={[styles.rowTitle, { color: tokens.text }]}>{g.profile ?? 'default'}</Text>
              <Text style={[styles.rowSub, { color: tokens.muted }]} numberOfLines={1}>
                {g.base_url}
              </Text>
            </View>
            {g.id === activeGatewayId && (
              <Text style={[styles.activeTag, { color: tokens.accent }]}>Active</Text>
            )}
          </View>
        ))}

        {activeGatewayId && (
          <Pressable onPress={confirmResetGateway} hitSlop={8}>
            <Text style={[styles.danger, { color: tokens.error }]}>
              Reset Gateway ({activeGateway?.label ?? 'paired'})
            </Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { padding: 16, gap: 12 },
  sectionLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 12 },
  activeTag: { fontSize: 12, fontWeight: '700' },
  danger: { fontSize: 14, fontWeight: '600', paddingVertical: 8 },
});
