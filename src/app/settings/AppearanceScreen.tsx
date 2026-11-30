import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, useColorScheme } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTheme } from '@/theme/ThemeProvider';
import { THEMES } from '@/theme/themes';
import type { KerykosTheme } from '@/theme/themes';
import type { ThemeMode } from '@/theme/tokens';
import { ScreenHeader } from '@/components/ScreenHeader';
import { SegmentedControl, type SegmentOption } from '@/components/SegmentedControl';

type THEME_MODE = ThemeMode;
const MODE_OPTIONS: readonly SegmentOption<ThemeMode>[] = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'System' },
];

const SEARCH_DEBOUNCE_MS = 200;

/**
 * Settings -> Appearance. Desktop-parity theme switching:
 *   mode SegmentedControl (Light/Dark/System - 'system' resolves through the
 *   phone's color scheme) -> search box -> grid of theme cards with palette
 *   previews, tap to apply.
 * Marketplace INSTALL (adding themes beyond the built-ins) is a follow-up -
 * the desktop installs VS Code extensions; mobile needs a theme-pack source.
 */
export default function AppearanceScreen() {
  const { mode, themeName, setMode, setThemeName, tokens } = useTheme();
  const navigation = useNavigation();
  const systemScheme = useColorScheme();
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return THEMES;
    return THEMES.filter(
      (t) =>
        t.label.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  }, [query]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: tokens.background }]} edges={['top']}>
      <ScreenHeader title="Appearance" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: tokens.muted }]}>THEME MODE</Text>
          <SegmentedControl<THEME_MODE> options={MODE_OPTIONS} value={mode} onChange={setMode} />
          <Text style={[styles.hint, { color: tokens.muted }]}>
            {mode === 'system'
              ? `Following system: ${systemScheme ?? 'unknown'}`
              : `Always ${mode}, regardless of the phone setting`}
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={[styles.sectionLabel, { color: tokens.muted }]}>THEME</Text>
          <TextInput
            style={[styles.searchInput, { backgroundColor: tokens.card, borderColor: tokens.border, color: tokens.text }]}
            placeholder="Search themes"
            placeholderTextColor={tokens.muted}
            autoCapitalize="none"
            autoCorrect={false}
            value={searchInput}
            onChangeText={(t) => {
              setSearchInput(t);
              setTimeout(() => setQuery(t), SEARCH_DEBOUNCE_MS);
            }}
          />
          {filtered.length === 0 ? (
            <Text style={[styles.hint, { color: tokens.muted }]}>
              No themes match &quot;{searchInput.trim()}&quot;.
            </Text>
          ) : (
            <View style={styles.grid}>
              {filtered.map((t) => (
                <ThemeCard
                  key={t.name}
                  theme={t}
                  active={t.name === themeName}
                  onSelect={() => setThemeName(t.name)}
                />
              ))}
            </View>
          )}
          <Text style={[styles.hint, { color: tokens.muted }]}>
            More themes: install from the desktop app (Marketplace import comes to mobile later).
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Desktop ThemePreview port - palette swatches from the theme's CURRENT mode. */
function ThemeCard({ theme, active, onSelect }: {
  theme: KerykosTheme;
  active: boolean;
  onSelect: () => void;
}) {
  const { tokens, mode } = useTheme();
  const preview = mode === 'system' ? tokens : mode === 'dark' ? theme.dark : theme.light;
  const swatches = [preview.background, preview.card, preview.sidebar, preview.border, preview.accent];

  return (
    <Pressable
      onPress={onSelect}
      style={[
        styles.card,
        { backgroundColor: tokens.card, borderColor: active ? tokens.accent : tokens.border },
        active && { borderWidth: 2 },
      ]}
    >
      <View style={styles.swatchStrip}>
        {swatches.map((c, i) => (
          <View key={i} style={[styles.swatch, { backgroundColor: c, borderColor: tokens.border }]} />
        ))}
      </View>
      <View style={styles.cardText}>
        <Text style={[styles.cardLabel, { color: tokens.text }]} numberOfLines={1}>
          {theme.label}
        </Text>
        <Text style={[styles.cardDesc, { color: tokens.muted }]} numberOfLines={2}>
          {theme.description}
        </Text>
      </View>
      <Ionicons
        name={active ? 'checkmark-circle' : 'ellipse-outline'}
        size={18}
        color={active ? tokens.accent : tokens.muted}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingBottom: 24 },
  section: { gap: 8, padding: 16 },
  sectionLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5 },
  hint: { fontSize: 12 },
  searchInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 14,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  card: {
    width: '47%',
    flexGrow: 1,
    borderRadius: 10,
    borderWidth: 1,
    padding: 10,
    gap: 8,
  },
  swatchStrip: {
    flexDirection: 'row',
    gap: 3,
  },
  swatch: {
    flex: 1,
    height: 22,
    borderRadius: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  cardText: { gap: 2 },
  cardLabel: { fontSize: 14, fontWeight: '600' },
  cardDesc: { fontSize: 11 },
});
