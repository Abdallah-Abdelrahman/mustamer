import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Rect, Stop, Text as SvgText } from 'react-native-svg';
import { systemClock } from '../adapters/systemClock';
import { addDays, formatMin, pickerMonth, weekday, weekStart, WEEKDAYS, type PlanDate } from '../core/calendar';
import type { DayPlan } from '../core/plan';
import type { Reflection } from '../core/repository';
import { dayDetail, highlightBreakdown, weekKpis, yAxis, type BreakdownRow, type HighlightBreakdown, type KpiDay, type KpiId, type WeekKpis } from '../core/stats';
import { repo } from './db';
import { DAY_NAMES } from './fields';
import { Kicker, Sheet, TAB_INSET } from './kit';
import { C, R, s } from './theme';
import { dayTitle } from './Today';

export type { KpiId };
const COLOR: Record<KpiId, string> = { highlight: C.gold, tasks: C.green, prayers: C.purple, hours: C.orange };
const ON_TIME = '#5b9cf5'; // F80: started on time, dashed blue
const GRID = '#2a2e37';
const LETTERS = ['S', 'S', 'M', 'T', 'W', 'T', 'F'];

// "Sat 5 to Fri 11 Dec"
export const weekRange = (ws: PlanDate) => `${dayTitle(ws).replace(/ \w+$/, '')} to ${dayTitle(addDays(ws, 6))}`;
// "This week", or "Week of 21 Nov" for an earlier one.
export const weekName = (ws: PlanDate, today: PlanDate) => (ws === weekStart(today) ? 'This week' : `Week of ${dayTitle(ws).replace(/^\w+ /, '')}`);

type Night = { plan: DayPlan; focus?: Reflection['focus']; highlightRating?: Reflection['highlightRating'] };
// Plans and reflections from storage; Reflect passes its night, not saved yet [D22].
function history(from: PlanDate, until: PlanDate, night?: Night) {
  const plans = repo.plans(from, until).map((p) => (p.date === night?.plan.date ? night.plan : p));
  const mine = night?.focus ? [{ planDate: night.plan.date, focus: night.focus, highlightRating: night.highlightRating, note: '', qiyamNothing: false, completedAt: new Date(0) }] : [];
  return { plans, reflections: [...repo.reflections(from, until), ...mine] };
}
const kpiInput = (ws: PlanDate, until: PlanDate, openDates: PlanDate[], night?: Night) => ({ weekStart: ws, until, openDates, rest: new Set(repo.restDays()), ...history(addDays(ws, -7), until, night) });
// The week's KPIs, with last week's for the change.
export const loadKpis = (ws: PlanDate, until: PlanDate, openDates: PlanDate[], night?: Night): WeekKpis => weekKpis(kpiInput(ws, until, openDates, night));
// Q101: the Highlight breakdown of the same week only.
export const loadBreakdown = (ws: PlanDate, until: PlanDate, openDates: PlanDate[], night?: Night): HighlightBreakdown => highlightBreakdown(kpiInput(ws, until, openDates, night));

const peak = (days: KpiDay[], f: (d: KpiDay) => number) => Math.max(1, ...days.map(f));
// D22 (F82): core's y axis, a label at each step and a gridline on every unit.
const stepped = (top: number, fmt: (v: number) => string) => {
  const a = yAxis(top);
  return { max: a.top, unit: 1, label: (v: number) => (v % a.step ? '' : fmt(v)) };
};

// F34: the four tiles: label, core's value and "Last week" line, and that week's line.
function tiles(k: WeekKpis) {
  const d = k.days;
  return [
    { id: 'highlight', label: 'Highlight', shown: k.highlight, line: d.map((x) => x.highlight), max: 1 },
    { id: 'tasks', label: 'Tasks done', shown: k.tasks, line: d.map((x) => x.tasks && x.tasks.done), max: peak(d, (x) => x.tasks?.planned ?? 0) },
    { id: 'prayers', label: 'Prayers on time', shown: k.prayers, line: d.map((x) => x.prayers && x.prayers.onTime), max: peak(d, (x) => x.prayers?.planned ?? 0) },
    { id: 'hours', label: 'Hours done', shown: k.hours, line: d.map((x) => x.hours && x.hours.doneMin), max: peak(d, (x) => Math.max(x.hours?.plannedMin ?? 0, x.hours?.doneMin ?? 0)) },
  ] as const;
}

// Runs of days with a value; a gap (rest day, no plan, later day) breaks the line.
const runs = (values: (number | null)[]) =>
  values.reduce<number[][]>((out, v, i) => (v === null ? out : values[i - 1] == null ? [...out, [i]] : [...out.slice(0, -1), [...out.at(-1)!, i]]), []);

// F34: this week's small line, Sat to today, shaded about 20% in its colour, breaking at gaps; as wide as its tile.
function Spark({ values, max, color }: { values: (number | null)[]; max: number; color: string }) {
  const [W, setW] = useState(0);
  const H = 40;
  const x = (i: number) => 4 + (i * (W - 8)) / 6;
  const y = (v: number) => 4 + (1 - v / max) * (H - 8);
  const last = values.findLastIndex((v) => v !== null);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {W > 0 && (
        <Svg width={W} height={H}>
          {runs(values).map((r) =>
            r.length === 1 ? (
              <Circle key={r[0]} cx={x(r[0])} cy={y(values[r[0]]!)} r={2.5} fill={color} />
            ) : (
              <Path key={r[0]} d={r.map((i, n) => `${n ? 'L' : 'M'}${x(i)},${y(values[i]!)}`).join(' ') + ` L${x(r.at(-1)!)},${H} L${x(r[0])},${H} Z`} fill={color} fillOpacity={0.2} stroke="none" />
            ),
          )}
          {runs(values)
            .filter((r) => r.length > 1)
            .map((r) => (
              <Path key={`l${r[0]}`} d={r.map((i, n) => `${n ? 'L' : 'M'}${x(i)},${y(values[i]!)}`).join(' ')} stroke={color} strokeWidth={2} fill="none" />
            ))}
          {last >= 0 && <Circle cx={x(last)} cy={y(values[last]!)} r={4} fill={color} />}
        </Svg>
      )}
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.caption}>S</Text>
        <Text style={s.caption}>F</Text>
      </View>
    </View>
  );
}

// F34 WK-1, F35 WK-2, F31 RF-7: the D22 KPIs as four tiles, 2 by 2 (Q86 B). The kicker says which days ("So far,
// Sat to Thu"), focus on its right. Lines only when core says so. This week reads "so far" unless `closed` (the
// weekly review); `onTile` opens a KPI's chart (F80, F82). Every tile has the same fixed rows (label, value at 22
// with no shrinking, "Last week", line at the bottom), so tiles side by side line up whatever the text.
export function KpiCard({ k, ws, today, onTile, closed }: { k: WeekKpis; ws: PlanDate; today: PlanDate; onTile?: (id: KpiId) => void; closed?: boolean }) {
  const current = !closed && ws === weekStart(today);
  const t = tiles(k);
  const tile = (r: (typeof t)[number]) => (
    <Pressable
      key={r.id}
      accessibilityRole={onTile ? 'button' : undefined}
      accessibilityLabel={`${r.label}, ${r.shown.value}, ${r.shown.last}`}
      disabled={!onTile}
      onPress={() => onTile?.(r.id)}
      style={{ flex: 1, backgroundColor: C.s1, borderWidth: 1, borderColor: C.s2, borderRadius: R.card, padding: 14, gap: 2 }}
    >
      <Text style={[s.body, { color: C.muted, fontSize: 14, lineHeight: 18, height: 18 }]}>{r.label}</Text>
      <Text style={[s.title, { fontSize: 22, lineHeight: 28, height: 28 }]} numberOfLines={1}>
        {r.shown.value}
      </Text>
      <Text style={[s.body, { color: C.muted, fontSize: 14, lineHeight: 18, height: 18 }]} numberOfLines={1} adjustsFontSizeToFit>
        {r.shown.last}
      </Text>
      {k.lines && (
        <View style={{ marginTop: 'auto' }}>
          <Spark values={r.line} max={r.max} color={COLOR[r.id]} />
        </View>
      )}
    </Pressable>
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Kicker>{current ? `So far, Sat to ${DAY_NAMES[weekday(today)].slice(0, 3)}` : weekRange(ws)}</Kicker>
        {k.focus !== null && <Text style={[s.body, { color: C.muted, fontSize: 15 }]}>{`Focus ${k.focus.toFixed(1)} of 5`}</Text>}
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>{t.slice(0, 2).map(tile)}</View>
      <View style={{ flexDirection: 'row', gap: 10 }}>{t.slice(2).map(tile)}</View>
    </View>
  );
}

type Series = { label: string; values: (number | null)[]; color: string; dashed?: boolean; shaded?: boolean };

// F80, F82, F83: one week, one value per day. A thin gridline on every unit and every day, so the cells can be
// counted; y labels only at `label`'s steps. Planned grey, done shaded, on time dashed. Never a running total.
// A tapped day is focused: dashed guide, ringed points, its letter in a pill. The chart spans the card's
// full width (card padding 16), so each day column is at least 44pt on a 375pt phone: (343 - 34) / 7.
function DayChart({ series, max, unit, label, yTitle, today, ws, xTitle, focus, onDay }: { series: Series[]; max: number; unit: number; label: (v: number) => string; yTitle: string; today: PlanDate; ws: PlanDate; xTitle: string; focus?: number; onDay: (i: number) => void }) {
  const [W, setW] = useState(0);
  const [L, T, B, H] = [34, 12, 158, 204];
  const col = (W - L) / 7;
  const x = (i: number) => L + col * (i + 0.5);
  const y = (v: number) => B - (v / max) * (B - T);
  const grid = Array.from({ length: Math.round(max / unit) + 1 }, (_, n) => n * unit);
  const now = [0, 1, 2, 3, 4, 5, 6].findIndex((i) => addDays(ws, i) === today);
  const line = (v: (number | null)[], r: number[]) => r.map((i, n) => `${n ? 'L' : 'M'}${x(i)},${y(v[i]!)}`).join(' ');
  return (
    <View style={{ marginHorizontal: -16, gap: 8 }}>
      <View style={{ height: H }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {W > 0 && (
          <Svg width={W} height={H}>
            {grid.map((v) => (
              <Line key={`h${v}`} x1={L} x2={W} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth={1} />
            ))}
            {LETTERS.map((_, i) => (
              <Line key={`v${i}`} x1={x(i)} x2={x(i)} y1={T} y2={B} stroke={GRID} strokeWidth={1} />
            ))}
            {grid.map((v) => (
              <SvgText key={`t${v}`} x={L - 6} y={y(v) + 4} fontSize={11} fill={C.muted} textAnchor="end">
                {label(v)}
              </SvgText>
            ))}
            <SvgText x={8} y={(T + B) / 2} fontSize={11} fill={C.muted} textAnchor="middle" transform={`rotate(-90 8 ${(T + B) / 2})`}>
              {yTitle}
            </SvgText>
            {series
              .filter((sr) => sr.shaded)
              .flatMap((sr) => runs(sr.values).filter((r) => r.length > 1).map((r) => <Path key={`a${sr.label}${r[0]}`} d={`${line(sr.values, r)} L${x(r.at(-1)!)},${B} L${x(r[0])},${B} Z`} fill={sr.color} fillOpacity={0.2} />))}
            {focus !== undefined && <Line x1={x(focus)} x2={x(focus)} y1={T - 6} y2={B + 4} stroke={C.text} strokeWidth={1.5} strokeDasharray="3 3" />}
            {series.flatMap((sr) => [
              ...runs(sr.values)
                .filter((r) => r.length > 1)
                .map((r) => <Path key={`l${sr.label}${r[0]}`} d={line(sr.values, r)} stroke={sr.color} strokeWidth={2.5} strokeDasharray={sr.dashed ? '6 4' : undefined} fill="none" />),
              ...sr.values.map((v, i) => (v === null ? null : <Circle key={`d${sr.label}${i}`} cx={x(i)} cy={y(v)} r={i === focus ? 5 : 3.5} fill={sr.color} />)),
              focus !== undefined && sr.values[focus] !== null ? <Circle key={`r${sr.label}`} cx={x(focus)} cy={y(sr.values[focus]!)} r={10} stroke={sr.color} strokeWidth={2.5} fill="none" /> : null,
            ])}
            {focus !== undefined && <Rect x={x(focus) - 13} y={B + 5} width={26} height={22} rx={11} fill={C.text} />}
            {LETTERS.map((l, i) => (
              <SvgText key={`x${i}`} x={x(i)} y={B + 21} fontSize={13} fill={i === focus ? C.bg : i === now ? C.text : C.muted} fontWeight={i === now || i === focus ? '700' : '400'} textAnchor="middle">
                {l}
              </SvgText>
            ))}
            <SvgText x={(L + W) / 2} y={B + 42} fontSize={12} fill={C.muted} textAnchor="middle">
              {xTitle}
            </SvgText>
          </Svg>
        )}
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: L, right: 0, flexDirection: 'row' }}>
          {LETTERS.map((l, i) => (
            <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: i === focus }} accessibilityLabel={DAY_NAMES[weekday(addDays(ws, i))]} onPress={() => onDay(i)} style={{ flex: 1 }} />
          ))}
        </View>
      </View>
      <View style={[s.row, { gap: 14, paddingHorizontal: 12 }]}>
        {series.map((sr) => (
          <View key={sr.label} style={[s.row, { gap: 6 }]}>
            <Svg width={16} height={4}>
              <Line x1={0} x2={16} y1={2} y2={2} stroke={sr.color} strokeWidth={3} strokeDasharray={sr.dashed ? '4 3' : undefined} />
            </Svg>
            <Text style={[s.body, { color: C.muted, fontSize: 14 }]}>{sr.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

// F80 WK-6 Tasks done, F82 WK-6b Highlight, Prayers, Hours, F83 WK-6c a day tapped, F87 WK-6d the Highlight breakdown: one KPI per screen, pushed from
// its tile; Back returns to the week. Tapping a day focuses it and lists core's detail for that day; tapping it
// again clears the focus, another day moves it.
export function KpiScreen({ id, k, ws, today, openDates, back }: { id: KpiId; k: WeekKpis; ws: PlanDate; today: PlanDate; openDates: PlanDate[]; back: () => void }) {
  const [focus, setFocus] = useState<number>();
  const d = k.days;
  const rest = d.filter((x) => repo.restDays().includes(x.date)).map((x) => DAY_NAMES[weekday(x.date)].slice(0, 3));
  const xTitle = `Day, Sat to Fri${id !== 'prayers' && rest.length ? ` (${rest.join(', ')} rest)` : ''}`;
  const grey = (label: string, values: (number | null)[]) => ({ label, values, color: C.faint });
  const worst = k.worstDay && d.find((x) => x.date === k.worstDay)!.tasks!;
  const chart = {
    highlight: {
      title: 'Highlight',
      heads: [[`${k.highlight.done} of ${k.highlight.days}`, 'days done']], // Q103: no overall average
      series: [{ label: 'Done', values: d.map((x) => x.highlight), color: COLOR.highlight, shaded: true }],
      max: 1,
      unit: 1,
      label: (v: number) => (v ? 'yes' : 'no'), // F82: yes or no, no partly [D21]
      yTitle: 'Done',
    },
    tasks: {
      title: 'Tasks done',
      heads: [
        [`${k.tasks.done} of ${k.tasks.planned}`, 'done'],
        [`${k.tasks.onTime} of ${k.tasks.done}`, 'started on time'],
      ],
      series: [grey('Planned', d.map((x) => x.tasks && x.tasks.planned)), { label: 'Done', values: d.map((x) => x.tasks && x.tasks.done), color: COLOR.tasks, shaded: true }, { label: 'Started on time', values: d.map((x) => x.tasks && x.tasks.onTime), color: ON_TIME, dashed: true }],
      ...stepped(peak(d, (x) => x.tasks?.planned ?? 0), String),
      yTitle: 'Tasks',
    },
    prayers: {
      title: 'Prayers on time',
      heads: [
        [`${k.prayers.onTime} of ${k.prayers.planned}`, 'on time'],
        [`${k.prayers.done} of ${k.prayers.planned}`, 'prayed'],
      ],
      series: [grey('Planned', d.map((x) => x.prayers && x.prayers.planned)), { label: 'Prayed', values: d.map((x) => x.prayers && x.prayers.done), color: COLOR.prayers, shaded: true }, { label: 'On time', values: d.map((x) => x.prayers && x.prayers.onTime), color: ON_TIME, dashed: true }],
      max: peak(d, (x) => x.prayers?.planned ?? 0),
      unit: 1,
      label: (v: number) => (v === 0 || v === peak(d, (x) => x.prayers?.planned ?? 0) ? String(v) : ''),
      yTitle: 'Prayers',
    },
    hours: {
      title: 'Hours done',
      heads: [[`${formatMin(k.hours.doneMin)} of ${formatMin(k.hours.plannedMin)}`, 'done']], // exact; the tile rounds
      series: [grey('Planned', d.map((x) => x.hours && x.hours.plannedMin / 60)), { label: 'Done', values: d.map((x) => x.hours && x.hours.doneMin / 60), color: COLOR.hours, shaded: true }],
      ...stepped(peak(d, (x) => Math.max(x.hours?.plannedMin ?? 0, x.hours?.doneMin ?? 0)) / 60, (v) => `${v}h`),
      yTitle: 'Hours',
    },
  }[id];
  const day = focus === undefined ? undefined : d[focus];
  const detail = day && dayDetail(day, id, systemClock.timeZone);
  const b = id === 'highlight' ? loadBreakdown(ws, ws === weekStart(today) ? today : addDays(ws, 6), openDates) : undefined;
  return (
    <ScrollView style={{ backgroundColor: C.bg }} contentContainerStyle={[s.screen, { paddingBottom: TAB_INSET }]}>
      <View>
        <Pressable accessibilityRole="button" accessibilityLabel="Back to the week" onPress={back} style={[s.row, { gap: 2 }]}>
          <ChevronLeft size={14} color={C.muted} />
          <Kicker>{weekName(ws, today)}</Kicker>
        </Pressable>
        <Text style={s.title}>{chart.title}</Text>
      </View>
      <View style={[s.card, { padding: 16, gap: 12 }]}>
        <Kicker>{`${weekRange(ws)}${ws === weekStart(today) ? ' · So far' : ''}`}</Kicker>
        <View style={[s.row, { gap: 28 }]}>
          {chart.heads.map(([v, l]) => (
            <View key={l}>
              <Text style={[s.title, { fontSize: 28 }]}>{v}</Text>
              <Text style={[s.body, { color: C.muted, fontSize: 15 }]}>{l}</Text>
            </View>
          ))}
        </View>
        {b?.best && <Text style={[s.body, { fontSize: 15 }]}>{b.best}</Text>}
        {id === 'tasks' && worst && (
          <Text style={[s.body, { fontSize: 15 }]}>
            {DAY_NAMES[weekday(k.worstDay!)]}: {worst.done} of {worst.planned} done, {worst.onTime} started on time.
          </Text>
        )}
        <DayChart {...chart} today={today} ws={ws} xTitle={xTitle} focus={focus} onDay={(i) => setFocus(i === focus ? undefined : i)} />
        {day && detail && (
          <>
            <Kicker>{`${dayTitle(day.date)} · ${detail.value}`}</Kicker>
            {detail.rows.length ? (
              detail.rows.map((r, n) => (
                <View key={n} style={[s.row, { flexWrap: 'nowrap', justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: n ? 1 : 0, borderTopColor: C.s2 }]}>
                  <Text style={[s.body, { fontSize: 16, flexShrink: 1 }]}>{r.title}</Text>
                  <Text style={[s.body, { fontSize: 16, color: C.muted, textAlign: 'right', flexShrink: 1 }]}>{r.text}</Text>
                </View>
              ))
            ) : (
              (id === 'tasks' || id === 'prayers') && <Text style={[s.body, { color: C.muted }]}>All on time</Text>
            )}
          </>
        )}
        {b && <Breakdown b={b} />}
      </View>
    </ScrollView>
  );
}

// F87 WK-6d, F95 WK-6e (Q101-Q105, Q110): below the Highlight chart, the viewed week as two tables, by activity and
// by time of day. The name column stays put; the other columns scroll sideways together in one strip, so both
// tables share the offset. A fade on the right while there's more; a shadow on the names once scrolled.
// Every row has a fixed height on both sides, so the lines run straight across. Core decides the rows.
const NAME_W = 112;
const COL_W = 62;
const HEAD_H = 36;
const ROW_H = 44;
const GAP = 20;
type Col = { title: string; width?: number; text: (r: BreakdownRow) => string | undefined; color?: (r: BreakdownRow) => string };
const count = (n?: number) => n?.toString();
const DONE: Col = { title: 'Done', text: (r) => `${r.done} of ${r.count}`, color: (r) => (r.done * 2 < r.count ? C.orange : C.text) };
const TOOK: Col = { title: 'Took', width: 80, text: (r) => (r.tookMin === undefined ? undefined : formatMin(r.tookMin)) };
const BY_ACTIVITY: Col[] = [
  DONE,
  { title: 'Rating', text: (r) => r.rating?.toFixed(1), color: () => C.gold },
  { title: 'Beyond', text: (r) => count(r.beyond) },
  { title: 'Planned', text: (r) => count(r.asPlanned) },
  { title: 'Short', text: (r) => count(r.short) },
  TOOK,
];
const BY_TIME: Col[] = [DONE, { title: 'Late', text: (r) => count(r.late) }, TOOK];

function Breakdown({ b }: { b: HighlightBreakdown }) {
  const [x, setX] = useState(0);
  const [w, setW] = useState(0);
  const [contentW, setContentW] = useState(0);
  const groups = (
    [
      ['By activity', b.activities, BY_ACTIVITY],
      ['By time of day', b.windows, BY_TIME],
    ] as const
  ).filter(([, rows]) => rows.length > 0);
  const line = { borderBottomWidth: 1, borderBottomColor: C.s2 };
  const cell = (height: number, width?: number) => [line, { height, width, justifyContent: 'center' as const }];
  return (
    <View style={{ flexDirection: 'row' }}>
      <View style={[{ width: NAME_W, backgroundColor: C.s1, zIndex: 1, gap: GAP }, x > 0 && { shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 6, shadowOffset: { width: 4, height: 0 } }]}>
        {groups.map(([title, rows]) => (
          <View key={title}>
            <View style={cell(HEAD_H)}>
              <Text numberOfLines={1} style={s.kicker}>
                {title}
              </Text>
            </View>
            {rows.map((r) => (
              <View key={r.key} style={cell(ROW_H)}>
                <Text numberOfLines={1} style={[s.body, { fontSize: 16, paddingRight: 8 }]}>
                  {r.name}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
      <View style={{ flex: 1 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={(e) => setX(e.nativeEvent.contentOffset.x)}
          onLayout={(e) => setW(e.nativeEvent.layout.width)}
          onContentSizeChange={(cw) => setContentW(cw)}
          contentContainerStyle={{ gap: GAP, flexDirection: 'column' }}
        >
          {groups.map(([title, rows, cols]) => (
            <View key={title}>
              <View style={{ flexDirection: 'row' }}>
                {cols.map((c) => (
                  <View key={c.title} style={[cell(HEAD_H, c.width ?? COL_W), { alignItems: 'flex-end' }]}>
                    <Kicker>{c.title}</Kicker>
                  </View>
                ))}
              </View>
              {rows.map((r) => (
                <View key={r.key} style={{ flexDirection: 'row' }}>
                  {cols.map((c) => (
                    <View key={c.title} style={[cell(ROW_H, c.width ?? COL_W), { alignItems: 'flex-end' }]}>
                      <Text numberOfLines={1} style={[s.body, { fontSize: 16, color: c.color?.(r) ?? C.text, fontWeight: c.title === 'Rating' ? '700' : undefined }]}>
                        {c.text(r) ?? ''}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
        {x + w < contentW - 1 && (
          <Svg pointerEvents="none" width={28} height="100%" style={{ position: 'absolute', right: 0, top: 0, bottom: 0 }}>
            <Defs>
              <LinearGradient id="fade" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={C.s1} stopOpacity={0} />
                <Stop offset="1" stopColor={C.s1} stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#fade)" />
          </Svg>
        )}
      </View>
    </View>
  );
}

const monthOf = (d: PlanDate) => d.slice(0, 7);

// F81 WK-7: a month calendar where each row is a Sat to Fri week [D30]; months go back to day 1. A row is
// picked, then Open shows it; This week jumps back. Weeks after this one, or before day 1, can't be picked.
export function WeekPicker({ first, today, value, onOpen, onClose }: { first: PlanDate; today: PlanDate; value: PlanDate; onOpen: (ws: PlanDate) => void; onClose: () => void }) {
  const thisWs = weekStart(today);
  const [sel, setSel] = useState(value);
  const [month, setMonth] = useState(monthOf(value));
  const { weeks, prev, next } = pickerMonth(month, first, today);
  const arrow = (to: string | undefined, Icon: typeof ChevronLeft, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!to} onPress={() => to && setMonth(to)} style={{ padding: 8, opacity: to ? 1 : 0.3 }}>
      <Icon size={20} color={C.muted} />
    </Pressable>
  );
  return (
    <Sheet title="Pick a week" onCancel={onClose} cancel={{ label: 'This week', onPress: () => onOpen(thisWs) }} action={{ label: 'Open', onPress: () => onOpen(sel) }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        {arrow(prev, ChevronLeft, 'Earlier month')}
        <Text style={s.section}>{new Date(`${month}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</Text>
        {arrow(next, ChevronRight, 'Later month')}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={[s.body, { flex: 1, textAlign: 'center', color: C.muted }]}>
            {DAY_NAMES[w].slice(0, 2)}
          </Text>
        ))}
      </View>
      {weeks.map(({ start: w, open }) => (
        <Pressable
          key={w}
          accessibilityRole="button"
          accessibilityLabel={weekRange(w)}
          accessibilityState={{ selected: w === sel, disabled: !open }}
          disabled={!open}
          onPress={() => setSel(w)}
          style={{ flexDirection: 'row', paddingVertical: 10, borderRadius: R.button, borderWidth: 2, borderColor: w === sel ? C.gold : 'transparent', backgroundColor: w === sel ? C.gold_dim : undefined, opacity: open ? 1 : 0.35 }}
        >
          {[0, 1, 2, 3, 4, 5, 6].map((n) => {
            const d = addDays(w, n);
            return (
              <Text key={d} style={[s.body, { flex: 1, textAlign: 'center', fontSize: 16, color: monthOf(d) === month ? C.text : C.faint }]}>
                {Number(d.slice(8))}
              </Text>
            );
          })}
        </Pressable>
      ))}
      <Text style={[s.body, { color: C.muted }]}>Tap a week, then Open.</Text>
    </Sheet>
  );
}
