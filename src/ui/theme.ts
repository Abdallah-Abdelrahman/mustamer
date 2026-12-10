import { StyleSheet } from 'react-native';

// Design-system sheet tokens [D80]. Always dark; gold = Highlight and primary actions, orange = streaks and jars,
// purple = Reflect and prayers, red = destructive and skipped only.
export const C = {
  bg: '#0f1115',
  s1: '#1a1d24',
  s2: '#22262e',
  line: '#2c313c',
  text: '#e8eaed',
  muted: '#8a8f98',
  faint: '#5b6270',
  gold: '#f5c542',
  gold_dim: '#3a2f10',
  orange: '#ff8a3d',
  purple: '#8b7cf6',
  purple_dim: '#221d3d',
  green: '#4ecb8f',
  red: '#ff5d73',
  freeze: '#2a4a6b',
};

export const R = { card: 14, button: 12, sheet: 22 };

export const s = StyleSheet.create({
  screen: { flexGrow: 1, backgroundColor: C.bg, paddingTop: 64, paddingHorizontal: 16, paddingBottom: 48, gap: 12 },
  kicker: { color: C.muted, fontSize: 10, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
  title: { color: C.text, fontSize: 26, fontWeight: '700' },
  section: { color: C.text, fontSize: 17, fontWeight: '600' },
  headline: { color: C.text, fontSize: 14, fontWeight: '700' },
  body: { color: C.text, fontSize: 13.5 },
  caption: { color: C.muted, fontSize: 12, lineHeight: 16 },
  error: { color: C.red, fontSize: 12 },
  card: { backgroundColor: C.s1, borderRadius: R.card, paddingVertical: 12, paddingHorizontal: 14, gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  input: { backgroundColor: C.s2, color: C.text, borderRadius: R.button, paddingHorizontal: 12, paddingVertical: 12, fontSize: 13.5 },
});
