import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { LayoutGrid, List, Medal, SlidersVertical, Sun } from 'lucide-react-native';
import { AccessibilityInfo, Animated, AppState, Image, Modal, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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

// First run until settings exist [S1-S8].
export default function App() {
  const [ready, setReady] = useState(() => !!repo.settings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [version, setVersion] = useState(0);
  const [reflectOpen, setReflectOpen] = useState(false);
  const [celebrations, setCelebrations] = useState<BadgeAward[]>([]);
  const [stale, setStale] = useState(false);
  const [badgesOpen, setBadgesOpen] = useState(false);
  // F70 DR-1 push drawer [D36]: the whole app (tabs included) slides right and peeks; the menu sits underneath.
  const { width } = useWindowDimensions();
  const [drawer, setDrawer] = useState(false);
  const [earned, setEarned] = useState(0);
  const [still, setStill] = useState(false);
  const [slide] = useState(() => new Animated.Value(0));
  const openDrawer = () => {
    setEarned(earnedCount());
    setDrawer(true);
  };
  // A swipe right from the left edge opens it; any touch on the peek (tap or swipe left) closes it.
  const [edge] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => g.x0 < 24 && g.dx > 12 && Math.abs(g.dx) > 2 * Math.abs(g.dy),
      onPanResponderRelease: (_, g) => {
        if (g.dx < 40) return;
        setEarned(earnedCount());
        setDrawer(true);
      },
    }),
  );
  const [peek] = useState(() => PanResponder.create({ onStartShouldSetPanResponder: () => true, onPanResponderRelease: () => setDrawer(false) }));
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    // Reduce Motion: open and close without the slide.
    if (still) slide.setValue(drawer ? 1 : 0);
    else Animated.timing(slide, { toValue: drawer ? 1 : 0, duration: 250, useNativeDriver: true }).start();
  }, [drawer, still, slide]);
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
      if (!r || r.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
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
    <View style={{ flex: 1, backgroundColor: '#0a0b0e' }}>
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
            onPress={() => {
              setDrawer(false);
              setBadgesOpen(true);
            }}
          />
          <Row
            icon={SlidersVertical}
            label="Settings"
            onPress={() => {
              setDrawer(false);
              setSettingsOpen(true);
            }}
          />
        </Group>
      </View>
      <Animated.View
        {...edge.panHandlers}
        style={{
          flex: 1,
          shadowColor: '#000',
          shadowOpacity: 0.5,
          shadowRadius: 24,
          transform: [{ translateX: slide.interpolate({ inputRange: [0, 1], outputRange: [0, width * 0.75] }) }],
        }}
      >
        <View style={{ flex: 1, backgroundColor: C.bg, overflow: 'hidden', borderRadius: drawer ? 32 : 0 }}>
          <View style={{ flex: 1, backgroundColor: C.bg }}>
            {tab === 'Today' && <Today key={generation} onMenu={openDrawer} onReflect={() => setReflectOpen(true)} onTemplates={() => setTab('Templates')} version={version} />}
        {/* F9: a refresh re-renders the tabs (version prop) instead of remounting them, so the Today segment,
            day and any open sheet survive switching apps. Only a restore (generation) remounts. */}
            {tab === 'Week' && <Week key={generation} onMenu={openDrawer} version={version} />}
            {tab === 'Templates' && <Templates key={generation} onMenu={openDrawer} />}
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
          {drawer && (
            <View
              {...peek.panHandlers}
              accessible
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onAccessibilityTap={() => setDrawer(false)}
              style={StyleSheet.absoluteFill}
            />
          )}
        </View>
      </Animated.View>
      {stale && !reflectOpen && (
        <StillRunningSheet
          close={() => {
            setStale(false);
            setVersion((v) => v + 1);
          }}
        />
      )}
      <Modal visible={badgesOpen} animationType="slide" onRequestClose={() => setBadgesOpen(false)}>
        <Badges onBack={() => setBadgesOpen(false)} />
      </Modal>
      <Modal visible={reflectOpen} animationType="slide" onRequestClose={() => setReflectOpen(false)}>
        <Reflect
          onClose={() => {
            setReflectOpen(false);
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
      <Modal visible={settingsOpen} animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
        <Settings
          onClose={() => setSettingsOpen(false)}
          onRestored={() => {
            setSettingsOpen(false);
            setGeneration((g) => g + 1);
            setReady(!!repo.settings());
            sync();
            toast('Backup restored · alerts rescheduled');
          }}
        />
      </Modal>
    </View>
  );
}
