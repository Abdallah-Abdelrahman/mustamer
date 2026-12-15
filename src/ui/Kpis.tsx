import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { addDays, formatMin, weekday, weekStart, WEEKDAYS, type PlanDate } from '../core/calendar';
import type { DayPlan } from '../core/plan';
import type { Reflection } from '../core/repository';
import { weekKpis, type KpiDay, type Slip, type WeekKpis } from '../core/stats';
import { repo } from './db';
import { DAY_NAMES } from './fields';
import { Kicker, Sheet, TAB_INSET } from './kit';
import { C, R, s } from './theme';
import { dayTitle } from './Today';

export type KpiId = 'highlight' | 'tasks' | 'prayers' | 'hours';
const COLOR: Record<KpiId, string> = { highlight: C.gold, tasks: C.green, prayers: C.purple, hours: C.orange };
const ON_TIME = '#5b9cf5'; // F80: started on time, dashed blue
const GRID = '#2a2e37';
const LETTERS = ['S', 'S', 'M', 'T', 'W', 'T', 'F'];
const cap = (w: string) => w[0].toUpperCase() + w.slice(1);

// "Sat 5 to Fri 11 Dec"
export const weekRange = (ws: PlanDate) => `${dayTitle(ws).replace(/ \w+$/, '')} to ${dayTitle(addDays(ws, 6))}`;
// "This week", or "Week of 21 Nov" for an earlier one.
export const weekName = (ws: PlanDate, today: PlanDate) => (ws === weekStart(today) ? 'This week' : `Week of ${dayTitle(ws).replace(/^\w+ /, '')}`);

// The week's KPIs from storage; Reflect passes its night, not saved yet [D22].
export function loadKpis(ws: PlanDate, until: PlanDate, openDates: PlanDate[], night?: { plan: DayPlan; focus?: Reflection['focus'] }): WeekKpis {
  const plans = repo.plans(addDays(ws, -7), until).map((p) => (p.date === night?.plan.date ? night.plan : p));
  const mine = night?.focus ? [{ planDate: night.plan.date, focus: night.focus, note: '', qiyamNothing: false, completedAt: new Date(0) }] : [];
  return weekKpis({ weekStart: ws, until, openDates, plans, rest: new Set(repo.restDays()), reflections: [...repo.reflections(ws, until), ...mine] });
}

const peak = (days: KpiDay[], f: (d: KpiDay) => number) => Math.max(1, ...days.map(f));

// F34: label, value, change and meaning of each KPI, with that week's line.
function rows(k: WeekKpis) {
  const d = k.days;
  const under = k.hours.plannedMin - k.hours.doneMin;
  return [
    { id: 'highlight', label: 'Highlight rate', value: `${k.highlight.done} of ${k.highlight.days} days`, change: k.highlight.change, notes: ['Your one thing, done'], line: d.map((x) => x.highlight), max: 1 },
    {
      id: 'tasks',
      label: 'Tasks done',
      value: `${k.tasks.done} of ${k.tasks.planned}`,
      change: k.tasks.change,
      notes: [`${k.tasks.onTime} started on time`, 'Prayers not included'],
      line: d.map((x) => x.tasks && x.tasks.done),
      max: peak(d, (x) => x.tasks?.planned ?? 0),
    },
    {
      id: 'prayers',
      label: 'Prayers on time',
      value: `${k.prayers.onTime} of ${k.prayers.planned}`,
      change: k.prayers.change,
      notes: ['Started within 5 min'],
      line: d.map((x) => x.prayers && x.prayers.onTime),
      max: peak(d, (x) => x.prayers?.planned ?? 0),
    },
    {
      id: 'hours',
      label: 'Hours',
      value: `${formatMin(k.hours.doneMin)} of ${formatMin(k.hours.plannedMin)}`,
      change: k.hours.change,
      notes: [under > 0 ? `${formatMin(under)} under plan` : under < 0 ? `${formatMin(-under)} over plan` : 'On plan', 'Hours done each day'],
      line: d.map((x) => x.hours && x.hours.doneMin),
      max: peak(d, (x) => Math.max(x.hours?.plannedMin ?? 0, x.hours?.doneMin ?? 0)),
    },
  ] as const;
}

// Runs of days with a value; a gap (rest day, no plan, later day) breaks the line.
const runs = (values: (number | null)[]) =>
  values.reduce<number[][]>((out, v, i) => (v === null ? out : values[i - 1] == null ? [...out, [i]] : [...out.slice(0, -1), [...out.at(-1)!, i]]), []);

// F34: this week's small line, Sat to today, shaded about 20% in its colour, breaking at gaps.
function Spark({ values, max, color }: { values: (number | null)[]; max: number; color: string }) {
  const W = 110;
  const H = 44;
  const x = (i: number) => 4 + (i * (W - 8)) / 6;
  const y = (v: number) => 4 + (1 - v / max) * (H - 8);
  const last = values.findLastIndex((v) => v !== null);
  return (
    <View style={{ width: W }}>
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
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Text style={s.caption}>S</Text>
        <Text style={s.caption}>F</Text>
      </View>
    </View>
  );
}

// F34 WK-1, F35 WK-2, F31 RF-7: the D22 KPI card. Lines only once the week has 2 final days.
// This week reads "so far" unless `closed` (the weekly review); `onRow` opens a KPI's chart (F80, F82).
export function KpiCard({ k, ws, today, onRow, closed }: { k: WeekKpis; ws: PlanDate; today: PlanDate; onRow?: (id: KpiId) => void; closed?: boolean }) {
  const current = !closed && ws === weekStart(today);
  const foot = [k.focus !== null && `Focus ${k.focus.toFixed(1)} of 5`, current ? 'each line is this week, Sat to today' : 'each line is that week, Sat to Fri', onRow && 'tap a row for its chart'];
  return (
    <View style={[s.card, { padding: 16, gap: 14 }]}>
      <Kicker>{current ? `So far · day ${WEEKDAYS.indexOf(weekday(today)) + 1} of 7` : weekRange(ws)}</Kicker>
      {rows(k).map((r) => (
        <Pressable key={r.id} accessibilityRole={onRow ? 'button' : undefined} disabled={!onRow} onPress={() => onRow?.(r.id)} style={[s.row, { flexWrap: 'nowrap', alignItems: 'flex-start' }]}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.body, { color: C.muted, fontSize: 15 }]}>{r.label}</Text>
            <Text style={[s.title, { fontSize: 24 }]}>{r.value}</Text>
            {!!r.change && <Text style={[s.body, { fontSize: 15, color: r.change.startsWith('down') ? C.orange : C.muted }]}>{r.change}</Text>}
            {r.notes.map((n) => (
              <Text key={n} style={[s.body, { fontSize: 15, color: C.muted }]}>
                {n}
              </Text>
            ))}
          </View>
          {k.finalDays >= 2 && <Spark values={r.line} max={r.max} color={COLOR[r.id]} />}
        </Pressable>
      ))}
      <Text style={[s.body, { fontSize: 15, color: C.muted }]}>{foot.filter(Boolean).join(' · ')}</Text>
    </View>
  );
}

type Series = { label: string; values: (number | null)[]; color: string; dashed?: boolean; shaded?: boolean };

// F80, F82: one week, one value per day. Gridlines on every y step and every day, so each point sits on a
// crossing; planned grey, done shaded, on time dashed. Never a running total.
function DayChart({ series, max, step, yLabel, yTitle, today, ws, xTitle, onDay }: { series: Series[]; max: number; step: number; yLabel: (v: number) => string; yTitle: string; today: PlanDate; ws: PlanDate; xTitle: string; onDay?: (i: number) => void }) {
  const W = 320;
  const H = 200;
  const [L, Rt, T, B] = [48, 312, 10, 156];
  const x = (i: number) => L + 12 + (i * (Rt - L - 24)) / 6;
  const y = (v: number) => B - (v / max) * (B - T);
  const steps = Array.from({ length: Math.round(max / step) + 1 }, (_, n) => n * step);
  const col = x(1) - x(0);
  const now = [0, 1, 2, 3, 4, 5, 6].findIndex((i) => addDays(ws, i) === today);
  const line = (v: (number | null)[], r: number[]) => r.map((i, n) => `${n ? 'L' : 'M'}${x(i)},${y(v[i]!)}`).join(' ');
  return (
    <View>
      <View style={{ width: '100%', aspectRatio: W / H }}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}>
          {steps.map((v) => (
            <Line key={`h${v}`} x1={L} x2={Rt} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth={1} />
          ))}
          {LETTERS.map((_, i) => (
            <Line key={`v${i}`} x1={x(i)} x2={x(i)} y1={T} y2={B} stroke={GRID} strokeWidth={1} />
          ))}
          {steps.map((v) => (
            <SvgText key={`t${v}`} x={L - 6} y={y(v) + 4} fontSize={11} fill={C.muted} textAnchor="end">
              {yLabel(v)}
            </SvgText>
          ))}
          <SvgText x={12} y={(T + B) / 2} fontSize={11} fill={C.muted} textAnchor="middle" transform={`rotate(-90 12 ${(T + B) / 2})`}>
            {yTitle}
          </SvgText>
          {series
            .filter((sr) => sr.shaded)
            .flatMap((sr) => runs(sr.values).filter((r) => r.length > 1).map((r) => <Path key={`a${sr.label}${r[0]}`} d={`${line(sr.values, r)} L${x(r.at(-1)!)},${B} L${x(r[0])},${B} Z`} fill={sr.color} fillOpacity={0.2} />))}
          {series.flatMap((sr) => [
            ...runs(sr.values)
              .filter((r) => r.length > 1)
              .map((r) => <Path key={`l${sr.label}${r[0]}`} d={line(sr.values, r)} stroke={sr.color} strokeWidth={2.5} strokeDasharray={sr.dashed ? '6 4' : undefined} fill="none" />),
            ...sr.values.map((v, i) => (v === null ? null : <Circle key={`d${sr.label}${i}`} cx={x(i)} cy={y(v)} r={3.5} fill={sr.color} />)),
          ])}
          {LETTERS.map((l, i) => (
            <SvgText key={`x${i}`} x={x(i)} y={B + 18} fontSize={13} fill={i === now ? C.text : C.muted} fontWeight={i === now ? '700' : '400'} textAnchor="middle">
              {l}
            </SvgText>
          ))}
          <SvgText x={(L + Rt) / 2} y={B + 38} fontSize={12} fill={C.muted} textAnchor="middle">
            {xTitle}
          </SvgText>
        </Svg>
        {onDay && (
          <View style={{ position: 'absolute', top: 0, bottom: 0, left: `${((x(0) - col / 2) / W) * 100}%`, width: `${((7 * col) / W) * 100}%`, flexDirection: 'row' }}>
            {LETTERS.map((l, i) => (
              <Pressable key={i} accessibilityRole="button" accessibilityLabel={DAY_NAMES[weekday(addDays(ws, i))]} onPress={() => onDay(i)} style={{ flex: 1 }} />
            ))}
          </View>
        )}
      </View>
      <View style={[s.row, { gap: 14 }]}>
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

// "skipped · Overplanned", "missed", "done, 20 min late"
const slipText = (sl: Slip) => (sl.outcome === 'done' ? `done, ${formatMin(sl.lateMin!)} late` : [sl.outcome, sl.reason && cap(sl.reason)].filter(Boolean).join(' · '));

// F80 WK-6 Tasks done, F82 WK-6b Highlight, Prayers, Hours: one KPI per screen, pushed from its row; Back
// returns to the week. Tasks: tap a day for what slipped that day.
export function KpiScreen({ id, k, ws, today, back }: { id: KpiId; k: WeekKpis; ws: PlanDate; today: PlanDate; back: () => void }) {
  const [picked, setPicked] = useState(() => k.days.findIndex((d) => d.date === k.worstDay));
  const d = k.days;
  const rest = d.filter((x) => repo.restDays().includes(x.date)).map((x) => DAY_NAMES[weekday(x.date)].slice(0, 3));
  const xTitle = `Day, Sat to Fri${id !== 'prayers' && rest.length ? ` (${rest.join(', ')} rest)` : ''}`;
  const grey = (label: string, values: (number | null)[]) => ({ label, values, color: C.faint });
  const worst = k.worstDay && d.find((x) => x.date === k.worstDay)!.tasks!;
  const chart = {
    highlight: {
      title: 'Highlight rate',
      heads: [[`${k.highlight.done} of ${k.highlight.days}`, 'days done']],
      series: [{ label: 'Done', values: d.map((x) => x.highlight), color: COLOR.highlight, shaded: true }],
      max: 1,
      step: 0.5,
      yLabel: (v: number) => (v === 1 ? 'yes' : v ? 'partly' : 'none'),
      yTitle: 'Done',
    },
    tasks: {
      title: 'Tasks done',
      heads: [
        [`${k.tasks.done} of ${k.tasks.planned}`, 'done'],
        [`${k.tasks.onTime} of ${k.tasks.done}`, 'started on time'],
      ],
      series: [grey('Planned', d.map((x) => x.tasks && x.tasks.planned)), { label: 'Done', values: d.map((x) => x.tasks && x.tasks.done), color: COLOR.tasks, shaded: true }, { label: 'Started on time', values: d.map((x) => x.tasks && x.tasks.onTime), color: ON_TIME, dashed: true }],
      max: peak(d, (x) => x.tasks?.planned ?? 0),
      step: 1,
      yLabel: String,
      yTitle: 'Tasks',
    },
    prayers: {
      title: 'Prayers on time',
      heads: [
        [`${k.prayers.done} of ${k.prayers.planned}`, 'prayed'],
        [`${k.prayers.onTime} of ${k.prayers.done}`, 'on time'],
      ],
      series: [grey('Planned', d.map((x) => x.prayers && x.prayers.planned)), { label: 'Done', values: d.map((x) => x.prayers && x.prayers.done), color: COLOR.prayers, shaded: true }, { label: 'On time', values: d.map((x) => x.prayers && x.prayers.onTime), color: ON_TIME, dashed: true }],
      max: peak(d, (x) => x.prayers?.planned ?? 0),
      step: 1,
      yLabel: String,
      yTitle: 'Prayers',
    },
    hours: {
      title: 'Hours',
      heads: [[`${formatMin(k.hours.doneMin)} of ${formatMin(k.hours.plannedMin)}`, 'done']],
      series: [grey('Planned', d.map((x) => x.hours && x.hours.plannedMin / 60)), { label: 'Done', values: d.map((x) => x.hours && x.hours.doneMin / 60), color: COLOR.hours, shaded: true }],
      max: Math.ceil(peak(d, (x) => Math.max(x.hours?.plannedMin ?? 0, x.hours?.doneMin ?? 0)) / 60),
      step: 1,
      yLabel: (v: number) => `${v} h`,
      yTitle: 'Hours',
    },
  }[id];
  const day = d[picked];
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
        {id === 'tasks' && worst && (
          <Text style={[s.body, { fontSize: 15 }]}>
            {DAY_NAMES[weekday(k.worstDay!)]}: {worst.done} of {worst.planned} done, {worst.onTime} started on time.
          </Text>
        )}
        <DayChart series={chart.series} max={chart.max} step={chart.step} yLabel={chart.yLabel} yTitle={chart.yTitle} today={today} ws={ws} xTitle={xTitle} onDay={id === 'tasks' ? setPicked : undefined} />
        {id === 'tasks' && day?.tasks && (
          <>
            <Kicker>{dayTitle(day.date)}</Kicker>
            {day.slipped.length ? (
              day.slipped.map((sl, n) => (
                <View key={n} style={[s.row, { justifyContent: 'space-between', paddingVertical: 10, borderTopWidth: n ? 1 : 0, borderTopColor: C.s2 }]}>
                  <Text style={[s.body, { fontSize: 16 }]}>{sl.title}</Text>
                  <Text style={[s.body, { fontSize: 16, color: C.muted }]}>{slipText(sl)}</Text>
                </View>
              ))
            ) : (
              <Text style={[s.body, { color: C.muted }]}>Everything done on time.</Text>
            )}
          </>
        )}
      </View>
    </ScrollView>
  );
}

const monthOf = (d: PlanDate) => d.slice(0, 7);
const shiftMonth = (m: string, n: number) => monthOf(addDays(`${m}-15`, n * 30));

// F81 WK-7: a month calendar where each row is a Sat to Fri week [D30]; months go back to day 1. A row is
// picked, then Open shows it; This week jumps back. Weeks after this one, or before day 1, can't be picked.
export function WeekPicker({ first, today, value, onOpen, onClose }: { first: PlanDate; today: PlanDate; value: PlanDate; onOpen: (ws: PlanDate) => void; onClose: () => void }) {
  const thisWs = weekStart(today);
  const [sel, setSel] = useState(value);
  const [month, setMonth] = useState(monthOf(value));
  const end = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const weeks: PlanDate[] = [];
  for (let w = weekStart(`${month}-01`); w <= end; w = addDays(w, 7)) weeks.push(w);
  const can = (w: PlanDate) => w <= thisWs && addDays(w, 6) >= first;
  const arrow = (n: number, on: boolean, Icon: typeof ChevronLeft, label: string) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={!on} onPress={() => setMonth(shiftMonth(month, n))} style={{ padding: 8, opacity: on ? 1 : 0.3 }}>
      <Icon size={20} color={C.muted} />
    </Pressable>
  );
  return (
    <Sheet title="Pick a week" onCancel={onClose} cancel={{ label: 'This week', onPress: () => onOpen(thisWs) }} action={{ label: 'Open', onPress: () => onOpen(sel) }}>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        {arrow(-1, month > monthOf(first), ChevronLeft, 'Earlier month')}
        <Text style={s.section}>{new Date(`${month}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</Text>
        {arrow(1, month < monthOf(today), ChevronRight, 'Later month')}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={[s.body, { flex: 1, textAlign: 'center', color: C.muted }]}>
            {DAY_NAMES[w].slice(0, 2)}
          </Text>
        ))}
      </View>
      {weeks.map((w) => (
        <Pressable
          key={w}
          accessibilityRole="button"
          accessibilityLabel={weekRange(w)}
          accessibilityState={{ selected: w === sel, disabled: !can(w) }}
          disabled={!can(w)}
          onPress={() => setSel(w)}
          style={{ flexDirection: 'row', paddingVertical: 10, borderRadius: R.button, borderWidth: 2, borderColor: w === sel ? C.gold : 'transparent', backgroundColor: w === sel ? C.gold_dim : undefined, opacity: can(w) ? 1 : 0.35 }}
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
