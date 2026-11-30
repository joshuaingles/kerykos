import { Pressable, ScrollView, StyleSheet, Text, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useTheme } from '@/theme/ThemeProvider';
import type { SkinName, ThemeMode } from '@/theme/tokens';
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

/**
 * Settings → Appearance. Theme mode (Light/Dark/System — 'system' resolves
 * through the phone's color scheme) + skin. The desktop-style theme
 * marketplace (light/dark variants per theme, searchable) lands here next.
 */
export default function AppearanceScreen() {
  const { theme, skin, setTheme, setSkin, tokens } = useTheme();
  const navigation = useNavigation();
  const systemScheme = useColorScheme();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['top']}>
      <ScreenHeader title="Appearance" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: tokens.muted }]}>THEME</Text>
          <SegmentedControl<THEME_MODE> options={THEME_OPTIONS} value={theme} onChange={setTheme} />
          <Text style={[styles.hint, { color: tokens.muted }]}>
            {theme === 'system'
              ? `Following system: ${systemScheme ?? 'unknown'}`
              : `Always ${theme}, regardless of the phone setting`}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: tokens.muted }]}>SKIN</Text>
          <Pressable onPress={() => setSkin(nextOf(skin, SKIN_ORDER))} hitSlop={8}>
            <Text style={{ color: tokens.accent }}>Skin: {skin} (tap to cycle)</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingBottom: 24 },
  section: { gap: 8, padding: 16 },
  sectionLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  hint: { fontSize: 12 },
});
