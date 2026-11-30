import { useColorScheme } from 'react-native';
import { useCallback, createContext, useContext, useMemo, useState } from 'react';
import type { PropsWithChildren } from 'react';
import { getTheme } from './themes';
import type { ThemeMode, ThemeTokens } from './tokens';
import { getSetting, setSetting } from '@/services/storage';

interface ThemeContextValue {
  /** Light / Dark / System - which PALETTE VARIANT is used. */
  mode: ThemeMode;
  /** The active palette preset (desktop-parity themes - see themes.ts). */
  themeName: string;
  themeLabel: string;
  tokens: ThemeTokens;
  setMode: (mode: ThemeMode) => void;
  setThemeName: (name: string) => void;
}

const ThemeContext = createContext<ThemeContextValue>(null!);
export const useTheme = () => useContext(ThemeContext);

/**
 * Effective tokens for a theme + mode. 'system' resolves the variant through
 * the phone's color scheme - exactly the desktop's mode-vs-theme split.
 */
export function resolveTokens(themeName: string, mode: ThemeMode, systemScheme: string | null): ThemeTokens {
  const t = getTheme(themeName);
  const effectiveDark = mode === 'system' ? (systemScheme ?? 'light') === 'dark' : mode === 'dark';
  return effectiveDark ? t.dark : t.light;
}

/** Active theme name, migrating the pre-desktop-parity 'theme.skin' key. */
function loadThemeName(): string {
  const name = getSetting<string | null>('theme.name', null);
  if (name) return name;
  const legacySkin = getSetting<string | null>('theme.skin', null);
  if (legacySkin) {
    setSetting('theme.name', legacySkin);
    return legacySkin;
  }
  return 'nous';
}

export function ThemeProvider({ children }: PropsWithChildren) {
  const systemScheme = useColorScheme() ?? null;
  const [mode, setModeState] = useState<ThemeMode>(
    () => getSetting<ThemeMode>('theme.mode', 'system'),
  );
  const [themeName, setThemeNameState] = useState<string>(loadThemeName);

  const tokens = useMemo(
    () => resolveTokens(themeName, mode, systemScheme),
    [themeName, mode, systemScheme],
  );

  const setMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    setSetting('theme.mode', next);
  }, []);

  const setThemeName = useCallback((next: string) => {
    setThemeNameState(next);
    setSetting('theme.name', next);
  }, []);

  const value = useMemo(
    () => ({
      mode,
      themeName,
      themeLabel: getTheme(themeName).label,
      tokens,
      setMode,
      setThemeName,
    }),
    [mode, themeName, tokens, setMode, setThemeName],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
