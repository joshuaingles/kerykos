/**
 * Kerykos theme presets — ported from the desktop app's single source of truth
 * (apps/shared/src/theme-presets.ts). Values are the desktop's own; edit THERE
 * and re-port rather than hand-tuning hexes here (they drift silently).
 *
 * Model mirrors the desktop: every theme carries a LIGHT palette and, when the
 * upstream preset hand-tunes one, a DARK palette. Dark-classic presets
 * (midnight, ember, mono, cyberpunk, slate) ship only a dark palette — their
 * light variant is synthesized on the base light scaffold with the theme's
 * accent (the desktop's OKLCH synth pass, simplified).
 *
 * Slot mapping (desktop → Kerykos): background→background, foreground→text,
 * midground ?? primary→accent, sidebarBackground ?? card→sidebar,
 * mutedForeground→muted, destructive→error. success/warning have no desktop
 * slot — they keep the semantic values from the mode's base tokens.
 */
import type { ThemeTokens } from './tokens';
import { darkBase, lightBase } from './tokens';

interface PresetColors {
  background: string;
  foreground: string;
  card: string;
  /** Unused by the Kerykos mapper (muted comes from mutedForeground). */
  muted?: string;
  mutedForeground: string;
  primary: string;
  border: string;
  midground?: string;
  destructive: string;
  sidebarBackground?: string;
}

interface PresetPalette {
  colors: PresetColors;
  darkColors?: PresetColors;
}

export interface KerykosTheme {
  name: string;
  label: string;
  description: string;
  light: ThemeTokens;
  dark: ThemeTokens;
}

const mapPalette = (c: PresetColors, base: ThemeTokens): ThemeTokens => ({
  background: c.background,
  text: c.foreground,
  accent: c.midground ?? c.primary,
  sidebar: c.sidebarBackground ?? c.card,
  border: c.border,
  muted: c.mutedForeground,
  card: c.card,
  success: base.success,
  warning: base.warning,
  error: c.destructive,
});

/**
 * Light variant for a dark-only classic: the theme's own accent + error hue
 * on the base light scaffold (all other neutrals stay GitHub-light, which is
 * the desktop's default-look fallback for dark-only skins).
 */
const synthesizeLight = (dark: PresetColors, base = lightBase): ThemeTokens => ({
  ...base,
  accent: dark.midground ?? dark.primary,
  error: dark.destructive,
});

const theme = (
  name: string,
  label: string,
  description: string,
  preset: PresetPalette,
): KerykosTheme => ({
  name,
  label,
  description,
  // Hand-tuned pair: colors = light, darkColors = dark. Dark classic (no
  // darkColors): `colors` IS the dark palette; light is synthesized on the
  // base light scaffold with the theme's own accent/error hue.
  light: preset.darkColors ? mapPalette(preset.colors, lightBase) : synthesizeLight(preset.colors),
  dark: mapPalette(preset.darkColors ?? preset.colors, darkBase),
});

/**
 * Built-in themes — the desktop's preset list (names/labels/descriptions match
 * apps/desktop/src/themes/presets.ts). `nous-alt` and `classic` are omitted:
 * nous-alt uses CSS color-mix() (unparseable in RN), classic is the CLI-era
 * fork of github.
 */
export const THEMES: KerykosTheme[] = [
  theme('github', 'GitHub', 'GitHub Light Default and Dark Default', {
    colors: {
      background: '#ffffff',
      foreground: '#1f2328',
      card: '#f6f8fa',
      mutedForeground: '#656d76',
      primary: '#196d31',
      border: '#d0d7de',
      midground: '#196d31',
      destructive: '#cf222e',
      sidebarBackground: '#f6f8fa',
    },
    darkColors: {
      background: '#0d1117',
      foreground: '#e6edf3',
      card: '#010409',
      mutedForeground: '#7d8590',
      primary: '#4f9e5e',
      border: '#30363d',
      midground: '#4f9e5e',
      destructive: '#f85149',
      sidebarBackground: '#010409',
    },
  }),
  theme('nous', 'Nous', 'GitHub chrome, Nous blue accent', {
    colors: {
      background: '#ffffff',
      foreground: '#1f2328',
      card: '#f6f8fa',
      mutedForeground: '#656d76',
      primary: '#0053fd',
      border: '#d0d7de',
      midground: '#0053fd',
      destructive: '#cf222e',
      sidebarBackground: '#f6f8fa',
    },
    darkColors: {
      background: '#0d1117',
      foreground: '#e6edf3',
      card: '#010409',
      mutedForeground: '#7d8590',
      primary: '#4a84fe',
      border: '#30363d',
      midground: '#4a84fe',
      destructive: '#f85149',
      sidebarBackground: '#010409',
    },
  }),
  theme('catppuccin', 'Catppuccin', 'Soothing pastels — Latte and Mocha', {
    colors: {
      background: '#eff1f5',
      foreground: '#4c4f69',
      card: '#e6e9ef',
      mutedForeground: '#4c4f69',
      primary: '#6d2ebf',
      border: '#acb0be',
      midground: '#6d2ebf',
      destructive: '#d20f39',
      sidebarBackground: '#e6e9ef',
    },
    darkColors: {
      background: '#1e1e2e',
      foreground: '#cdd6f4',
      card: '#181825',
      mutedForeground: '#cdd6f4',
      primary: '#cba6f7',
      border: '#585b70',
      midground: '#cba6f7',
      destructive: '#f38ba8',
      sidebarBackground: '#181825',
    },
  }),
  theme('everforest', 'Everforest', 'Warm, low-contrast forest greens', {
    colors: {
      background: '#fdf6e3',
      foreground: '#5c6a72',
      card: '#fdf6e3',
      mutedForeground: '#939f91',
      primary: '#586b35',
      border: '#fdf6e3',
      midground: '#586b35',
      destructive: '#f1706f',
      sidebarBackground: '#fdf6e3',
    },
    darkColors: {
      background: '#2d353b',
      foreground: '#d3c6aa',
      card: '#2d353b',
      mutedForeground: '#859289',
      primary: '#a7c080',
      border: '#2d353b',
      midground: '#a7c080',
      destructive: '#da6362',
      sidebarBackground: '#2d353b',
    },
  }),
  theme('solarized', 'Solarized', 'Fixed-contrast light and dark', {
    colors: {
      background: '#fdf6e3',
      foreground: '#1f1f1f',
      card: '#d3cbb7',
      mutedForeground: '#9ca8a6',
      primary: '#675e34',
      border: '#ddd6c1',
      midground: '#675e34',
      destructive: '#e25563',
      sidebarBackground: '#eee8d5',
    },
    darkColors: {
      background: '#002b36',
      foreground: '#839496',
      card: '#002b36',
      mutedForeground: '#586e75',
      primary: '#6ea1c4',
      border: '#234751',
      midground: '#6ea1c4',
      destructive: '#e35957',
      sidebarBackground: '#001f26',
    },
  }),
  // Dark classics — dark palette only; light is synthesized.
  theme('midnight', 'Midnight', 'Deep blue-violet with cool accents', {
    colors: {
      background: '#08081c',
      foreground: '#ddd6ff',
      card: '#0d0d28',
      mutedForeground: '#7c7ab0',
      primary: '#ddd6ff',
      border: '#1e1e52',
      midground: '#8b80e8',
      destructive: '#b03060',
      sidebarBackground: '#06061a',
    },
  }),
  theme('ember', 'Ember', 'Warm crimson and bronze — forge vibes', {
    colors: {
      background: '#160800',
      foreground: '#ffd8b0',
      card: '#1e0e04',
      mutedForeground: '#aa7a56',
      primary: '#ffd8b0',
      border: '#3a1c08',
      midground: '#d97316',
      destructive: '#c43010',
      sidebarBackground: '#100600',
    },
  }),
  theme('mono', 'Mono', 'Clean grayscale — minimal and focused', {
    colors: {
      background: '#0e0e0e',
      foreground: '#eaeaea',
      card: '#141414',
      mutedForeground: '#808080',
      primary: '#eaeaea',
      border: '#2a2a2a',
      midground: '#9a9a9a',
      destructive: '#a84040',
      sidebarBackground: '#0a0a0a',
    },
  }),
  theme('cyberpunk', 'Cyberpunk', 'Neon green on black — matrix terminal', {
    colors: {
      background: '#000a00',
      foreground: '#00ff41',
      card: '#001200',
      mutedForeground: '#1a8a30',
      primary: '#00ff41',
      border: '#003000',
      midground: '#00ff41',
      destructive: '#ff003c',
      sidebarBackground: '#000600',
    },
  }),
  theme('slate', 'Slate', 'Cool slate blue — focused developer theme', {
    colors: {
      background: '#0d1117',
      foreground: '#c9d1d9',
      card: '#161b22',
      mutedForeground: '#8b949e',
      primary: '#c9d1d9',
      border: '#30363d',
      midground: '#58a6ff',
      destructive: '#cf4848',
      sidebarBackground: '#090d13',
    },
  }),
];

export const getTheme = (name: string): KerykosTheme => THEMES.find((t) => t.name === name) ?? THEMES[0]!;
