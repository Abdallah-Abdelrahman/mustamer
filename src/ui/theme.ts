import { StyleSheet } from 'react-native';

// Always-dark "night gold" [D38, D42].
export const C = {
  bg: '#0f1115',
  card: '#1a1d24',
  line: '#2a2e37',
  text: '#f2f2f2',
  muted: '#8a8f98',
  gold: '#e8b931', // Highlight
  orange: '#f5873a', // streaks and jars
  purple: '#8b7cf6', // Reflect
  danger: '#e5484d',
};

export const s = StyleSheet.create({
  screen: { flexGrow: 1, backgroundColor: C.bg, paddingTop: 64, paddingHorizontal: 16, paddingBottom: 48, gap: 12 },
  kicker: { color: C.muted, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  h1: { color: C.text, fontSize: 26, fontWeight: '700' },
  h2: { color: C.text, fontSize: 17, fontWeight: '600', marginTop: 12 },
  text: { color: C.text, fontSize: 15 },
  note: { color: C.muted, fontSize: 13, lineHeight: 18 },
  error: { color: C.danger, fontSize: 13 },
  card: { backgroundColor: C.card, borderRadius: 12, padding: 12, gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  input: { backgroundColor: C.card, color: C.text, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
});
