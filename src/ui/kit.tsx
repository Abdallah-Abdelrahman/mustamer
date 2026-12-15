// Design-system components, one per component on the design-system sheet [D80].
import DateTimePicker from '@react-native-community/datetimepicker';
import { AlarmClock, Check, ChevronDown, ChevronRight, Menu, type LucideIcon } from 'lucide-react-native';
import { Children, Fragment, useEffect, useState, type ReactNode } from 'react';
import { Alert, KeyboardAvoidingView, Modal, Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { formatMin } from '../core/calendar';
import { C, R, s } from './theme';

// Tab bar height + 16: the last row of a scrolling tab clears the tab bar [F9].
export const TAB_INSET = 84 + 16;

// D70 empty states (F15, F56, F58-F64): icon in two rings (dashed outer, filled inner), a title, one sentence,
// then an optional primary and text action. 'card' is F61's boxed variant, 'inline' F64's row inside a group.
export function EmptyState({ icon: Icon, color = C.gold, title, body, action, text, kind = 'rings' }: { icon: LucideIcon; color?: string; title?: string; body: string; action?: { label: string; onPress: () => void }; text?: { label: string; onPress: () => void }; kind?: 'rings' | 'card' | 'inline' }) {
  if (kind === 'inline')
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 16 }}>
        <Icon size={26} color={C.muted} />
        <Text style={[s.body, { color: C.muted, flex: 1, lineHeight: 19 }]}>{body}</Text>
      </View>
    );
  return (
    <View style={[{ alignItems: 'center', gap: 8, paddingVertical: 16 }, kind === 'card' && [s.card, { paddingVertical: 20 }]]}>
      {kind === 'card' ? (
        <Icon size={30} color={color} />
      ) : (
        <View style={{ width: 132, height: 132, borderRadius: 66, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, alignItems: 'center', justifyContent: 'center', marginBottom: 12 }}>
          <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: C.s1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon size={36} color={color} />
          </View>
        </View>
      )}
      {title && <Text style={[s.section, { textAlign: 'center' }]}>{title}</Text>}
      <Text style={[s.body, { color: C.muted, textAlign: 'center', lineHeight: 20, paddingHorizontal: 16 }]}>{body}</Text>
      {action && <Btn title={action.label} kind="primary" onPress={action.onPress} style={{ alignSelf: 'stretch', marginHorizontal: 40, marginTop: 12 }} />}
      {text && <Btn title={text.label} kind="text" onPress={text.onPress} />}
    </View>
  );
}

type BtnKind = 'primary' | 'secondary' | 'purple' | 'destructive' | 'text';
const BTN: Record<BtnKind, { bg?: string; fg: string }> = {
  primary: { bg: C.gold, fg: C.bg },
  secondary: { bg: C.s2, fg: C.text },
  purple: { bg: C.purple, fg: '#ffffff' },
  destructive: { bg: C.s2, fg: C.red },
  text: { fg: C.gold },
};

export function Btn({ title, onPress, kind = 'secondary', small, icon: Icon, style }: { title: string; onPress: () => void; kind?: BtnKind; small?: boolean; icon?: LucideIcon; style?: StyleProp<ViewStyle> }) {
  const k = BTN[kind];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[
        { backgroundColor: k.bg, borderRadius: small ? 999 : R.button, paddingVertical: small ? 7 : 14, paddingHorizontal: small ? 14 : 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
        small && { alignSelf: 'flex-start' },
        style,
      ]}
    >
      {Icon && <Icon size={small ? 14 : 16} color={k.fg} />}
      <Text style={{ color: k.fg, fontSize: small ? 13 : 15, fontWeight: '700' }}>{title}</Text>
    </Pressable>
  );
}

export function Chip({ label, on, onPress, color = C.gold }: { label: string; on: boolean; onPress: () => void; color?: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: on ? color : C.s2 }}
    >
      <Text style={{ color: on ? (color === C.gold ? C.bg : '#ffffff') : C.text, fontSize: 13.5, fontWeight: on ? '700' : '400' }}>{label}</Text>
    </Pressable>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={{ flexDirection: 'row', backgroundColor: C.s1, borderRadius: R.button, padding: 3 }}>
      {options.map((o) => (
        <Pressable
          key={o}
          accessibilityRole="tab"
          accessibilityState={{ selected: o === value }}
          onPress={() => onChange(o)}
          style={{ flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: 'center', backgroundColor: o === value ? C.s2 : undefined }}
        >
          <Text style={{ color: o === value ? C.text : C.muted, fontSize: 13.5, fontWeight: o === value ? '700' : '400' }}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Grouped list: rows with a hairline between them.
export function Group({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={[{ backgroundColor: C.s2, borderRadius: R.button, overflow: 'hidden' }, style]}>
      {rows.map((r, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={{ height: 1, backgroundColor: C.line, marginLeft: 14 }} />}
          {r}
        </Fragment>
      ))}
    </View>
  );
}

// Label on the left, value and chevron on the right; a check marks a picked option.
export function Row({ label, sub, value, valueColor = C.muted, onPress, icon: Icon, check, right, labelColor = C.text }: { label: string; sub?: string; value?: string; valueColor?: string; onPress?: () => void; icon?: LucideIcon; check?: boolean; right?: ReactNode; labelColor?: string }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 13, gap: 10 }}>
      {Icon && <Icon size={16} color={labelColor} />}
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { color: labelColor, fontSize: 14 }]}>{label}</Text>
        {!!sub && <Text style={s.caption}>{sub}</Text>}
      </View>
      {!!value && <Text style={{ color: valueColor, fontSize: 14 }}>{value}</Text>}
      {right}
      {check && <Check size={18} color={C.gold} />}
      {onPress && check === undefined && !right && <ChevronRight size={16} color={C.faint} />}
    </Pressable>
  );
}

const TAGS = { done: C.green, late: C.orange, skipped: C.red, missed: C.red, started: C.muted, qiyam: C.purple, partly: C.orange };
export function Tag({ kind, label }: { kind: keyof typeof TAGS; label: string }) {
  return (
    <View style={{ backgroundColor: `${TAGS[kind]}26`, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Text style={{ color: TAGS[kind], fontSize: 10.5, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function Kicker({ children, color = C.muted }: { children: string; color?: string }) {
  return <Text style={[s.kicker, { color }]}>{children}</Text>;
}

// Screen header: date kicker, large title, settings button on the right.
// F34, F70: the menu button sits left of the title and opens the push drawer; no gear in the header [D36].
// F34, F81: `onTitle` makes the title a button with a down chevron (the Week tab's week picker).
export function Header({ kicker, title, onMenu, onTitle }: { kicker: string; title: string; onMenu?: () => void; onTitle?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
      {onMenu && (
        <Pressable accessibilityRole="button" accessibilityLabel="Menu" onPress={onMenu} style={{ backgroundColor: C.s1, borderRadius: 999, padding: 11 }}>
          <Menu size={20} color={C.muted} />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <Kicker>{kicker}</Kicker>
        <Pressable accessibilityRole={onTitle ? 'button' : undefined} disabled={!onTitle} onPress={onTitle} style={[s.row, { gap: 6 }]}>
          <Text style={s.title}>{title}</Text>
          {onTitle && <ChevronDown size={20} color={C.text} />}
        </Pressable>
      </View>
    </View>
  );
}

// Bottom sheet: grabber, Cancel on the left, the action on the right in gold. Mount it to open it.
// `cancel` can be another left button (F81 "This week"); the backdrop still calls onCancel.
type SheetButton = { label: string; onPress: () => void };
export function Sheet({ title, onCancel, action, children, scroll = true, cancel = true }: { title: ReactNode; onCancel: () => void; action?: SheetButton; children: ReactNode; scroll?: boolean; cancel?: boolean | SheetButton }) {
  const Body = scroll ? ScrollView : View;
  return (
    <Modal transparent visible animationType="slide" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}>
        <Pressable accessibilityLabel="Close" style={{ flex: 1 }} onPress={onCancel} />
        <View style={{ backgroundColor: C.s1, borderTopLeftRadius: R.sheet, borderTopRightRadius: R.sheet, paddingBottom: 34, maxHeight: '88%' }}>
          <View style={{ alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: C.faint, marginTop: 8 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 14 }}>
            <Pressable accessibilityRole="button" disabled={!cancel} onPress={typeof cancel === 'object' ? cancel.onPress : onCancel} style={{ flex: 1 }}>
              {cancel && <Text style={{ color: C.muted, fontSize: 15 }}>{typeof cancel === 'object' ? cancel.label : 'Cancel'}</Text>}
            </Pressable>
            {typeof title === 'string' ? <Text style={[s.headline, { fontSize: 15 }]}>{title}</Text> : title}
            <View style={{ flex: 1, alignItems: 'flex-end' }}>
              {action && (
                <Pressable accessibilityRole="button" onPress={action.onPress}>
                  <Text style={{ color: C.gold, fontSize: 15, fontWeight: '700' }}>{action.label}</Text>
                </Pressable>
              )}
            </View>
          </View>
          <Body style={{ paddingHorizontal: 16 }} contentContainerStyle={scroll ? { gap: 12, paddingBottom: 8 } : undefined} keyboardShouldPersistTaps="handled">
            {children}
          </Body>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// iOS alert, for destructive confirms only: Cancel on the left, the red action on the right.
export const confirm = (title: string, message: string, action: string, onConfirm: () => void) =>
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ]);

// Success toast, 3 s, with Undo when given.
type ToastMsg = { text: string; undo?: () => void; at: number };
let showToast: (t: ToastMsg) => void = () => {};
export const toast = (text: string, undo?: () => void) => showToast({ text, undo, at: Date.now() });

export function ToastHost({ bottom = 100 }: { bottom?: number }) {
  const [t, setT] = useState<ToastMsg>();
  useEffect(() => {
    showToast = setT;
  }, []);
  useEffect(() => {
    if (!t) return;
    const id = setTimeout(() => setT(undefined), 3000);
    return () => clearTimeout(id);
  }, [t]);
  if (!t) return null;
  return (
    <View accessibilityLiveRegion="polite" style={{ position: 'absolute', left: 16, right: 16, bottom, backgroundColor: C.s2, borderRadius: R.button, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.line }}>
      <Check size={16} color={C.text} />
      <Text style={[s.body, { flex: 1 }]}>{t.text}</Text>
      {t.undo && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            t.undo!();
            setT(undefined);
          }}
        >
          <Text style={{ color: C.gold, fontWeight: '700', fontSize: 15 }}>Undo</Text>
        </Pressable>
      )}
    </View>
  );
}

export function ErrorText({ children }: { children?: string }) {
  return children ? <Text style={[s.error, { marginLeft: 4 }]}>{children}</Text> : null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const toMin = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const fromMin = (m: number) => `${pad(Math.floor((((m % 1440) + 1440) % 1440) / 60))}:${pad((((m % 1440) + 1440) % 1440) % 60)}`;
export const addMin = (t: string, m: number) => fromMin(toMin(t) + m);
// Minutes from a to b, past midnight when b is not after a.
export const minutesBetween = (a: string, b: string) => (toMin(b) - toMin(a) + 1440) % 1440 || 1440;
// D79: the start wheel opens on the next free minute: `from`, pushed past any taken 'HH:MM' range it lands in.
export function nextFreeSlot(from: string, taken: [string, string][]) {
  let t = from;
  for (const [a, b] of [...taken].sort()) if (a <= t && t < b) t = b;
  return t;
}

// SH-4 (F20): the one time wheel, hours 00 to 23 and minutes in 1-minute steps [D79].
export function TimeSheet({ title, value, onCancel, onDone, action = 'Done', note }: { title: string; value: string; onCancel: () => void; onDone: (v: string) => void; action?: string; note?: string }) {
  const [v, setV] = useState(value);
  const shown = new Date();
  shown.setHours(+v.slice(0, 2), +v.slice(3, 5), 0, 0);
  return (
    <Sheet title={title} onCancel={onCancel} action={{ label: action, onPress: () => onDone(v) }} scroll={false}>
      <DateTimePicker
        mode="time"
        display="spinner"
        minuteInterval={1}
        locale="en_GB"
        themeVariant="dark"
        textColor={C.text}
        value={shown}
        onValueChange={(_, d) => setV(`${pad(d.getHours())}:${pad(d.getMinutes())}`)}
        style={{ backgroundColor: C.s2, borderRadius: R.button }}
      />
      {!!note && <Text style={[s.caption, { textAlign: 'center', marginTop: 12, fontSize: 13 }]}>{note}</Text>}
    </Sheet>
  );
}

// A time row: the value in gold, tap opens the wheel. Empty shows "Set" and opens on `suggest`.
export function TimeRow({ label, value, onChange, suggest, sheetTitle, icon }: { label: string; value: string; onChange: (v: string) => void; suggest?: string; sheetTitle?: string; icon?: LucideIcon }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Row label={label} icon={icon} value={value || 'Set'} valueColor={value ? C.gold : C.muted} onPress={() => setOpen(true)} />
      {open && (
        <TimeSheet
          title={sheetTitle ?? `${label} time`}
          value={value || suggest || '09:00'}
          onCancel={() => setOpen(false)}
          onDone={(v) => {
            setOpen(false);
            onChange(v);
          }}
        />
      )}
    </>
  );
}

// D79 (F16, F17, F21, F40): one start wheel; the end comes from length chips (the activity's own length
// preselected, plus 15/30/45/60/90). Custom opens the end wheel. Summary "16:00 to 16:45 · 45 min".
// F67: `startRow` replaces the start wheel (Around a prayer) and `day` prefixes the summary ("today 17:26 to 17:56").
export function SlotPicker({ start, length, own, suggest, error, onChange, accent, startRow, day }: { start: string; length: number; own?: number; suggest?: string; error?: string; onChange: (start: string, length: number) => void; accent?: string; startRow?: ReactNode; day?: string }) {
  const [custom, setCustom] = useState(false);
  const lengths = [...new Set([own, 15, 30, 45, 60, 90].filter((n): n is number => !!n))].sort((a, b) => a - b);
  return (
    <>
      <Group>{startRow ?? <TimeRow label="Start" value={start} suggest={suggest} onChange={(v) => onChange(v, length)} />}</Group>
      <ErrorText>{error}</ErrorText>
      <Kicker>Length</Kicker>
      <View style={s.row}>
        {lengths.map((n) => (
          <Chip key={n} label={String(n)} on={n === length} color={accent} onPress={() => onChange(start, n)} />
        ))}
        <Chip label="Custom" on={!lengths.includes(length)} color={accent} onPress={() => setCustom(true)} />
      </View>
      {!!start && (
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <View style={s.row}>
            <AlarmClock size={14} color={C.muted} />
            <Text style={[s.body, { color: C.muted }]}>
              {day ? `${day} ` : ''}
              {start} to {addMin(start, length)}
            </Text>
          </View>
          <Text style={[s.body, { color: C.muted }]}>{formatMin(length)}</Text>
        </View>
      )}
      {custom && (
        <TimeSheet
          title="End time"
          value={addMin(start || suggest || '09:00', length)}
          onCancel={() => setCustom(false)}
          onDone={(v) => {
            setCustom(false);
            onChange(start, minutesBetween(start || suggest || '09:00', v));
          }}
        />
      )}
    </>
  );
}

