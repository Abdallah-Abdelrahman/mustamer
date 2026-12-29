import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { LayoutGrid, List, Medal, SlidersVertical, Sun } from 'lucide-react-native';
import { AppState, Image, Modal, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, useCompetingGestures, usePanGesture, useTapGesture } from 'react-native-gesture-handler';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import app from '../../app.json';
import { followGps } from '../adapters/location';
import { refresh } from '../adapters/refresh';
import { systemClock } from '../adapters/systemClock';
import type { BadgeAward } from '../core/repository';
import { reflectDate } from '../core/calendar';
import { prayerTimes } from '../core/prayer';
import { runningBefore } from '../core/reflect';
import { repo } from './db';
import { groupOnScreen } from './fields';
import FirstRun from './FirstRun';
import Reflect, { Celebration, pastCelebrations, StillRunningSheet } from './Reflect';
import Settings from './Settings';
import Templates from './Templates';
import { Group, Row, toast, ToastHost } from './kit';
import { C, s } from './theme';
import Today from './Today';
import Week, { Badges, badgeStatuses, pendingReview } from './Week';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Bottom tabs Today, Week and Templates; Settings is the gear at the top right [S73, D36].
const TABS = ['Today', 'Week', 'Templates'] as const;
const ICONS = { Today: Sun, Week: LayoutGrid, Templates: List };
type Tab = (typeof TABS)[number];

// A task left running on a day that's over, and Reflect hasn't closed it: asked on app open [D50].
function staleRunning() {
  const st = repo.settings();
  if (!st) return false;
  const date = reflectDate(new Date(), systemClock.timeZone, (d) => prayerTimes(d, st.coordinates, st.prayerMethod).fajr);
  return runningBefore(repo, date).length > 0;
}
const earnedCount = () => badgeStatuses().filter((b) => b.earned).length;
const SPRING = { duration: 350, dampingRatio: 1, overshootClamping: true, reduceMotion: ReduceMotion.System }; // no bounce
// F74: the iOS push, about 300 ms with no bounce; Reduce Motion shows and hides the screen without the slide.
const PUSH = { ...SPRING, duration: 300 };

// First run until settings exist [S1-S8].
export default function App() {
  const [ready, setReady] = useState(() => !!repo.settings());
  const [generation, setGeneration] = useState(0);
  const [version, setVersion] = useState(0);
  const [reflectOpen, setReflectOpen] = useState(false);
  const [catchUp, setCatchUp] = useState<string>(); // a missed night caught up from Week (Q97 A, F89)
  const [celebrations, setCelebrations] = useState<BadgeAward[]>([]);
  const [stale, setStale] = useState(false);
  // F74 DR-2 [D36]: Badges and Settings push in from the right over the open menu and peek, one motion.
  // Back or the left-edge swipe slides it out to the right; the menu underneath stays open.
  const [pushed, setPushed] = useState<'badges' | 'settings'>();
  // F70 DR-1 push drawer [D36]: the whole app (tabs included) slides right and peeks; the menu sits underneath.
  // The slide is a Reanimated shared value driven by gesture handler pans on the UI thread, so it follows the
  // finger 1:1. Reduce Motion (ReduceMotion.System) makes the spring jump without the slide.
  const { width } = useWindowDimensions();
  const max = width * 0.75;
  const [drawer, setDrawer] = useState(false);
  const [earned, setEarned] = useState(0);
  const x = useSharedValue(0);
  const setOpen = (open: boolean) => {
    if (open) setEarned(earnedCount());
    setDrawer(open);
  };
  const springTo = (open: boolean) => {
    x.value = withSpring(open ? max : 0, SPRING);
    setOpen(open);
  };
  // On release: a flick faster than 0.3 px/ms decides, otherwise open past 40% of the way.
  const release = (velocityX: number) => {
    'worklet';
    const open = Math.abs(velocityX) > 300 ? velocityX > 0 : x.value > 0.4 * max;
    x.value = withSpring(open ? max : 0, SPRING);
    scheduleOnRN(setOpen, open);
  };
  // Only inside the 24 px left edge, and only once it moves right; vertical scrolls and the Today pager
  // elsewhere aren't stolen (the pager waits for this gesture to fail, see Today).
  const edge = usePanGesture({
    enabled: !drawer && !pushed,
    hitSlop: { left: 0, width: 24 },
    activeOffsetX: 10,
    failOffsetX: -10,
    failOffsetY: [-15, 15],
    onUpdate: (e) => {
      'worklet';
      x.value = Math.min(max, Math.max(0, e.translationX));
    },
    onDeactivate: (e) => {
      'worklet';
      release(e.velocityX);
    },
  });
  // The peek: drag it left to close (same tracking and release), or tap it.
  const peekPan = usePanGesture({
    enabled: drawer,
    activeOffsetX: [-10, 10],
    onUpdate: (e) => {
      'worklet';
      x.value = Math.min(max, Math.max(0, max + e.translationX));
    },
    onDeactivate: (e) => {
      'worklet';
      release(e.velocityX);
    },
  });
  const peekTap = useTapGesture({
    enabled: drawer,
    onActivate: () => {
      'worklet';
      x.value = withSpring(0, SPRING);
      scheduleOnRN(setOpen, false);
    },
  });
  const peek = useCompetingGestures(peekPan, peekTap);
  const appStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  const clipStyle = useAnimatedStyle(() => ({ borderRadius: x.value > 0 ? 32 : 0 }));
  // The peek greys out with the slide: black at 0 closed, 50% open.
  const greyStyle = useAnimatedStyle(() => ({ opacity: (0.5 * x.value) / max }));
  const px = useSharedValue(width);
  const push = (screen: 'badges' | 'settings') => {
    px.value = width;
    setPushed(screen);
    px.value = withSpring(0, PUSH);
  };
  const pop = () => {
    'worklet';
    px.value = withSpring(width, PUSH, (finished) => finished && scheduleOnRN(setPushed, undefined));
  };
  // The iOS back swipe: from the pushed screen's left edge, follows the finger, same release rule as the drawer.
  const back = usePanGesture({
    enabled: !!pushed,
    hitSlop: { left: 0, width: 24 },
    activeOffsetX: 10,
    failOffsetY: [-15, 15],
    onUpdate: (e) => {
      'worklet';
      px.value = Math.max(0, e.translationX);
    },
    onDeactivate: (e) => {
      'worklet';
      if (Math.abs(e.velocityX) > 300 ? e.velocityX > 0 : px.value > 0.4 * width) pop();
      else px.value = withSpring(0, PUSH);
    },
  });
  const pushStyle = useAnimatedStyle(() => ({ transform: [{ translateX: px.value }] }));
  // A weekly review still waiting is offered on open [D35].
  const [tab, setTab] = useState<Tab>(() => (pendingReview() ? 'Week' : 'Today'));
  // The notification refresh on every open [spec module 4]; it also applies the queued taps.
  // Badges earned on days the app wasn't opened are celebrated now [module 8]. GPS mode re-reads the position first [D18].
  const sync = () =>
    followGps(repo, systemClock.now(), systemClock.timeZone)
      .then(() => refresh(repo))
      .then(() => {
        setVersion((v) => v + 1);
        if (repo.settings()) setCelebrations(pastCelebrations());
        setStale(staleRunning());
      });
  useEffect(() => {
    sync();
    const sub = AppState.addEventListener('change', (state) => state === 'active' && sync());
    return () => sub.remove();
  }, []);

  // Tapping the Reflect reminder opens the flow, the review reminder opens Week; also when the tap launched the app.
  useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      // F76: "Open" on the 00:30 reminder works like a tap [D54].
      if (!r || (r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER && r.actionIdentifier !== 'open')) return;
      const id = r.notification.request.identifier;
      if (/:reflect:\d+$/.test(id)) setReflectOpen(true);
      if (/:review:\d+$/.test(id)) setTab('Week');
    };
    Notifications.getLastNotificationResponseAsync().then((r) => {
      open(r);
      Notifications.clearLastNotificationResponseAsync();
    });
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);

  if (!ready)
    return (
      <FirstRun
        onDone={() => {
          setReady(true);
          sync();
        }}
      />
    );
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#0a0b0e' }}>
      <StatusBar style="light" />
      {/* F70: the menu, one level underneath at about 75% */}
      <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: width * 0.75, paddingTop: 72, paddingHorizontal: 20, gap: 24 }}>
        <View style={[s.row, { gap: 14 }]}>
          <Image source={require('../../assets/icon.png')} accessibilityIgnoresInvertColors style={{ width: 56, height: 56, borderRadius: 14 }} />
          <View>
            <Text style={s.section}>Mustamer</Text>
            <Text style={[s.body, { color: C.muted }]}>{app.expo.version}</Text>
          </View>
        </View>
        <Group style={groupOnScreen}>
          <Row
            icon={Medal}
            label="Badges"
            value={String(earned)}
            onPress={() => push('badges')}
          />
          <Row
            icon={SlidersVertical}
            label="Settings"
            onPress={() => push('settings')}
          />
        </Group>
      </View>
      <GestureDetector gesture={edge}>
        <Animated.View style={[{ flex: 1, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 24 }, appStyle]}>
          <Animated.View style={[{ flex: 1, backgroundColor: C.bg, overflow: 'hidden' }, clipStyle]}>
          <View style={{ flex: 1, backgroundColor: C.bg }}>
            {tab === 'Today' && <Today key={generation} edge={edge} onMenu={() => springTo(true)} onReflect={() => setReflectOpen(true)} onTemplates={() => setTab('Templates')} version={version} />}
        {/* F9: a refresh re-renders the tabs (version prop) instead of remounting them, so the Today segment,
            day and any open sheet survive switching apps. Only a restore (generation) remounts. */}
            {tab === 'Week' && <Week key={generation} onMenu={() => springTo(true)} onCatchUp={(d) => (setCatchUp(d), setReflectOpen(true))} version={version} />}
            {tab === 'Templates' && <Templates key={generation} onMenu={() => springTo(true)} />}
          </View>
          <ToastHost />
          <View style={{ flexDirection: 'row', backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.s2, paddingBottom: 28 }}>
            {TABS.map((t) => {
              const Icon = ICONS[t];
              const color = tab === t ? C.gold : C.muted;
              return (
                <Pressable
                  key={t}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: tab === t }}
                  onPress={() => {
                    setTab(t);
                    setVersion((v) => v + 1); // fresh numbers after edits elsewhere
                  }}
                  style={{ flex: 1, alignItems: 'center', paddingVertical: 8, gap: 3 }}
                >
                  <Icon size={22} color={color} />
                  <Text style={{ color, fontSize: 11, fontWeight: '600' }}>{t}</Text>
                </Pressable>
              );
            })}
          </View>
          <GestureDetector gesture={peek}>
            <Animated.View
              accessible={drawer}
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onAccessibilityTap={() => springTo(false)}
              style={[StyleSheet.absoluteFill, { backgroundColor: '#000', pointerEvents: drawer ? 'auto' : 'none' }, greyStyle]}
            />
          </GestureDetector>
          </Animated.View>
        </Animated.View>
      </GestureDetector>
      {pushed && (
        <GestureDetector gesture={back}>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, shadowColor: '#000', shadowOffset: { width: -4, height: 0 }, shadowOpacity: 0.4, shadowRadius: 12 }, pushStyle]}>
            {pushed === 'badges' ? (
              <Badges onBack={pop} />
            ) : (
              <Settings
                onBack={pop}
                onRestored={() => {
                  setPushed(undefined); // push() resets the slide before the next open
                  setGeneration((g) => g + 1);
                  setReady(!!repo.settings());
                  sync();
                  toast('Backup restored · alerts rescheduled');
                }}
              />
            )}
          </Animated.View>
        </GestureDetector>
      )}
      {stale && !reflectOpen && (
        <StillRunningSheet
          close={() => {
            setStale(false);
            setVersion((v) => v + 1);
          }}
        />
      )}
      <Modal visible={reflectOpen} animationType="slide" onRequestClose={() => (setReflectOpen(false), setCatchUp(undefined))}>
        <Reflect
          catchUp={catchUp}
          onClose={() => {
            setReflectOpen(false);
            setCatchUp(undefined);
            setCelebrations([]); // Reflect celebrates every uncelebrated badge itself
            setVersion((v) => v + 1);
          }}
        />
      </Modal>
      <Modal visible={celebrations.length > 0 && !reflectOpen} animationType="fade">
        {celebrations.length > 0 && (
          <Celebration
            awards={celebrations}
            onDone={() => {
              celebrations.forEach((a) => repo.saveBadge({ ...a, celebratedAt: new Date() }));
              setCelebrations([]);
            }}
          />
        )}
      </Modal>
    </GestureHandlerRootView>
  );
}
