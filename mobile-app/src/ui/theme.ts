import { Platform, StyleSheet, useColorScheme } from 'react-native';
import { useThemePref } from '@/lib/themePref';

/** Brand palette, same tokens as the website (web/src/styles.css). */
const light = {
  bg: '#f5f7fb',
  surface: '#ffffff',
  elevated: '#eef1f5',
  border: '#dce2eb',
  borderStrong: '#c3cbd6',
  fg: '#12151c',
  muted: '#5a6270',
  subtle: '#5f6879',
  primary: '#164fd6',
  /** Fill behind white text or icons (buttons, badges). */
  primarySolid: '#164fd6',
  primaryPressed: '#1541b5',
  primarySoft: '#e8eefc',
  onPrimary: '#f7f8fc',
  ink: '#0d1117',
  brand: '#0a2342',
  danger: '#b42318',
  dangerSolid: '#b42318',
  dangerSoft: '#fdecea',
  ok: '#1f7a4d',
  okSolid: '#1f7a4d',
  okSoft: '#e6f4ec',
  warn: '#875800',
  warnSoft: '#fdf3d8',
  urgent: '#d92d20',
  urgentSolid: '#d92d20',
  overlay: 'rgba(13,17,23,0.45)',
  photoOverlay: 'rgba(6,18,39,0.68)',
  photoText: '#ffffff',
  bubbleMine: '#164fd6',
  bubbleMineText: '#ffffff',
  bubbleOther: '#ffffff',
  skeleton: '#e4e8ee',
};

export type Colors = typeof light;

const dark: Colors = {
  bg: '#0b0e13',
  surface: '#141922',
  elevated: '#1b212c',
  border: '#262e3b',
  borderStrong: '#344052',
  fg: '#eef1f6',
  muted: '#a3abb8',
  subtle: '#929eaf',
  primary: '#759bff',
  // White on the bright primary is 3.7:1; the solid fill keeps buttons readable.
  primarySolid: '#3565ea',
  primaryPressed: '#2b55c9',
  primarySoft: '#1a2647',
  onPrimary: '#ffffff',
  ink: '#ffffff',
  brand: '#f7f8fc',
  danger: '#f97066',
  dangerSolid: '#b42318',
  dangerSoft: '#3a1714',
  ok: '#47cd89',
  okSolid: '#1f7a4d',
  okSoft: '#11291d',
  warn: '#fdb022',
  warnSoft: '#33260a',
  urgent: '#f97066',
  urgentSolid: '#d92d20',
  overlay: 'rgba(0,0,0,0.6)',
  photoOverlay: light.photoOverlay,
  photoText: light.photoText,
  bubbleMine: '#3d68e6',
  bubbleMineText: '#ffffff',
  bubbleOther: '#1b212c',
  skeleton: '#1f2632',
};

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 14, xl: 20, pill: 999 } as const;

export const font = {
  xs: 12,
  sm: 13,
  md: 15,
  lg: 17,
  xl: 20,
  xxl: 24,
  display: 28,
} as const;

export const weight = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
} as const;

export type Theme = { dark: boolean; c: Colors };

export function useTheme(): Theme {
  const scheme = useColorScheme();
  const pref = useThemePref();
  const isDark = pref === 'system' ? scheme === 'dark' : pref === 'dark';
  return isDark ? { dark: true, c: dark } : { dark: false, c: light };
}

export function shadow(level: 1 | 2 = 1) {
  return Platform.select({
    ios: {
      shadowColor: '#0d1117',
      shadowOpacity: level === 1 ? 0.06 : 0.14,
      shadowRadius: level === 1 ? 8 : 18,
      shadowOffset: { width: 0, height: level === 1 ? 2 : 8 },
    },
    default: { elevation: level === 1 ? 1 : 6 },
  });
}

export const hairline = StyleSheet.hairlineWidth;
