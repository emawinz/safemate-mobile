import AcceptedScreen from '@/components/accepted-screen';
import ChatScreen from '@/components/chat-screen';
import FindMatchScreen from '@/components/find-match-screen';
import HomeScreen from '@/components/home-screen';
import ProfileScreen from '@/components/profile-screen';
import { usePushNotifications } from '@/lib/notifications';
import { usePresence } from '@/lib/presence';
import { supabase } from '@/lib/supabase';
import { Btn, C, Cloud, PopIn, Sky, T } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const PAD = 4; // space inside the bar around the pill
const SPRING = { damping: 18, stiffness: 190, mass: 0.8 };

export type Tab = 'home' | 'match' | 'accepted' | 'chat' | 'profile';
export type Step = 'verify' | 'quiz' | 'profile';
export type Access = { isGuest: boolean; isVerified: boolean; hasVibe: boolean; profileComplete: boolean };
type IconName = keyof typeof Ionicons.glyphMap;

// Same icons as before
const TABS: { key: Tab; label: string; icon: IconName; iconActive: IconName }[] = [
  { key: 'home', label: 'Home', icon: 'home-outline', iconActive: 'home' },
  { key: 'match', label: 'Find Match', icon: 'people-outline', iconActive: 'people' },
  { key: 'accepted', label: 'Accepted', icon: 'checkmark-circle-outline', iconActive: 'checkmark-circle' },
  { key: 'chat', label: 'Chat', icon: 'chatbubble-outline', iconActive: 'chatbubble' },
  { key: 'profile', label: 'Profile', icon: 'person-outline', iconActive: 'person' },
];

const PAGE_TITLE: Record<Tab, string> = {
  home: 'Home',
  match: 'Find Match',
  accepted: 'Accepted Matches',
  chat: 'Chat',
  profile: 'My Profile',
};

const STEP_INFO: Record<Step, { icon: IconName; label: string }> = {
  verify: { icon: 'shield-checkmark-outline', label: 'Verify your identity' },
  quiz: { icon: 'compass-outline', label: 'Take the Vibe Quiz' },
  profile: { icon: 'person-circle-outline', label: 'Complete your profile' },
};

// Red number on each tab (0 = hidden)
type Badges = Partial<Record<Tab, number>>;

// Loads the numbers for the bottom bar: every 20 seconds, when the app opens again,
// and whenever the tab changes
function useBadges(enabled: boolean, tab: Tab): Badges {
  const [badges, setBadges] = useState<Badges>({});

  const load = async () => {
    const { data, error } = await supabase.rpc('get_badge_counts');
    if (error) {
      console.log('Badge counts error:', error);
      return;
    }
    const row = ((data ?? []) as { match_count: number; accepted_count: number; chat_count: number; profile_count: number }[])[0];
    if (!row) return;
    setBadges({ match: row.match_count, accepted: row.accepted_count, chat: row.chat_count, profile: row.profile_count });
  };

  useEffect(() => {
    if (!enabled) {
      setBadges({});
      return;
    }
    load();
    const timer = setInterval(load, 20000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') load();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, [enabled]);

  // Opening Accepted clears its badge; other tabs refresh the numbers
  useEffect(() => {
    if (!enabled) return;
    (async () => {
      if (tab === 'accepted') {
        setBadges((b) => ({ ...b, accepted: 0 }));
        await supabase.rpc('mark_badge_seen', { p_badge: 'accepted' });
      }
      load();
    })();
  }, [tab, enabled]);

  return badges;
}

type Lock = { icon: IconName; title: string; desc: string; button: string; action: 'signup' | Step };

// Forward chaining rules: which tab is locked, and why
function getLock(tab: Tab, a: Access): Lock | null {
  if (tab === 'home') return null;
  const page = PAGE_TITLE[tab];
  if (a.isGuest) {
    return {
      icon: 'person-add-outline',
      title: `Sign up to use ${page}`,
      desc: 'Create a free account to find travel buddies, chat and manage your profile.',
      button: 'Create Account',
      action: 'signup',
    };
  }
  if (tab === 'profile') return null;
  if (!a.isVerified) {
    return {
      icon: 'shield-checkmark-outline',
      title: `Verify your identity to use ${page}`,
      desc: "For everyone's safety, only verified users can find matches and chat.",
      button: 'Verify Now',
      action: 'verify',
    };
  }
  if (!a.hasVibe) {
    return {
      icon: 'compass-outline',
      title: `Take the Vibe Quiz to use ${page}`,
      desc: 'We use your travel vibe to find buddies who match you.',
      button: 'Start Quiz',
      action: 'quiz',
    };
  }
  if (!a.profileComplete) {
    return {
      icon: 'person-circle-outline',
      title: `Complete your profile to use ${page}`,
      desc: "Add your age, gender, religion and languages so others know who they're travelling with.",
      button: 'Complete Profile',
      action: 'profile',
    };
  }
  return null;
}

function nextStep(a: Access): Step | null {
  if (a.isGuest) return null;
  if (!a.isVerified) return 'verify';
  if (!a.hasVibe) return 'quiz';
  if (!a.profileComplete) return 'profile';
  return null;
}

// Locked page: shows the layout with sample cards, but no real data
function LockedPage({ title, lock, onUnlock }: { title: string; lock: Lock; onUnlock: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <Sky style={[styles.pageHeader, { paddingTop: insets.top + 18 }]}>
        <T size={26} bold>{title}</T>
      </Sky>

      {/* Sample cards (not real users) */}
      <View style={{ padding: 20, gap: 12, opacity: 0.45 }}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.skelCard}>
            <View style={styles.skelAvatar} />
            <View style={{ flex: 1, gap: 8 }}>
              <View style={[styles.skelLine, { width: '55%' }]} />
              <View style={[styles.skelLine, { width: '85%' }]} />
              <View style={[styles.skelLine, { width: '35%' }]} />
            </View>
          </View>
        ))}
      </View>

      {/* Lock card in front */}
      <View style={styles.lockWrap} pointerEvents="box-none">
        <PopIn>
          <View style={styles.lockCard}>
            <View style={styles.lockIcon}>
              <Ionicons name={lock.icon} size={34} color={C.primary} />
            </View>
            <T size={19} bold center>{lock.title}</T>
            <T size={14} color={C.muted} center style={{ marginTop: 8, lineHeight: 21 }}>{lock.desc}</T>
            <Btn title={lock.button} icon="lock-open-outline" onPress={onUnlock} style={{ alignSelf: 'stretch', marginTop: 20 }} />
          </View>
        </PopIn>
      </View>
    </View>
  );
}

// Home page for guests (no account)
function GuestHome({
  onSignUp,
  onLogin,
  onTryFeature,
}: {
  onSignUp: () => void;
  onLogin: () => void;
  onTryFeature: (t: Tab) => void;
}) {
  const insets = useSafeAreaInsets();
  const items: { tab: Tab; icon: IconName; title: string; desc: string; bg: string; fg: string }[] = [
    { tab: 'match', icon: 'people-outline', title: 'Find Match', desc: 'Discover verified travel buddies nearby who share your vibe.', bg: C.accentSoft, fg: '#5B21B6' },
    { tab: 'accepted', icon: 'checkmark-circle-outline', title: 'Accepted Matches', desc: 'See the buddies who said yes to travelling with you.', bg: C.successSoft, fg: '#15803D' },
    { tab: 'chat', icon: 'chatbubble-outline', title: 'Chat', desc: 'Plan your trip safely with your matched buddies.', bg: C.skySoft, fg: C.skyText },
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
      <Sky style={[styles.guestHeader, { paddingTop: insets.top + 24 }]}>
        <Cloud top={insets.top + 10} size={50} />
        <T size={28} bold>Hi, Guest</T>
        <T color={C.muted} style={{ marginTop: 6, lineHeight: 21 }}>
          You're exploring SafeMate Trip. Create an account to start finding travel buddies.
        </T>
        <Btn title="Create account" onPress={onSignUp} style={{ marginTop: 20 }} />
        <Pressable onPress={onLogin} style={{ marginTop: 14, alignSelf: 'center' }} hitSlop={8}>
          <Text style={{ color: C.accent, fontWeight: '700', fontSize: 15 }}>I already have an account</Text>
        </Pressable>
      </Sky>

      <T size={17} bold style={{ marginTop: 22, marginBottom: 12, marginHorizontal: 20 }}>What you can do</T>
      {items.map((i, idx) => (
        <PopIn key={i.tab} delay={idx * 100}>
          <Pressable style={({ pressed }) => [styles.guestCard, pressed && { transform: [{ scale: 0.98 }] }]} onPress={() => onTryFeature(i.tab)}>
            <View style={[styles.featureIcon, { backgroundColor: i.bg }]}>
              <Ionicons name={i.icon} size={22} color={i.fg} />
            </View>
            <View style={{ flex: 1 }}>
              <T bold>{i.title}</T>
              <T size={13} color={C.muted} style={{ marginTop: 2, lineHeight: 18 }}>{i.desc}</T>
            </View>
            <Ionicons name="lock-closed" size={18} color={C.faint} />
          </Pressable>
        </PopIn>
      ))}

      <View style={styles.safetyNote}>
        <Ionicons name="shield-checkmark" size={20} color="#15803D" />
        <T size={13} color="#14532D" style={{ flex: 1, lineHeight: 19 }}>
          Every traveller verifies their IC and face before they can match, so you always know who you meet.
        </T>
      </View>
    </ScrollView>
  );
}

// iPhone-style bottom bar: an oval pill slides to the tab you tap,
// and you can drag your finger along the bar to move it.
function TabBar({ tab, access, badges, onChange }: { tab: Tab; access: Access; badges: Badges; onChange: (t: Tab) => void }) {
  const [barW, setBarW] = useState(0);
  const tabW = barW > 0 ? (barW - PAD * 2) / TABS.length : 0;
  const index = TABS.findIndex((t) => t.key === tab);

  const x = useSharedValue(0); // pill position
  const stretch = useSharedValue(1); // pill gets a bit wider while dragging
  const startX = useRef(0);
  const dragIndex = useRef(index);
  const [hover, setHover] = useState<number | null>(null); // tab under the finger while dragging

  // Slide the pill when the tab changes
  useEffect(() => {
    if (tabW > 0) x.value = withSpring(index * tabW, SPRING);
  }, [index, tabW]);

  // Keep the latest values for the drag handlers
  const live = useRef({ tabW, index, onChange });
  live.current = { tabW, index, onChange };

  const pan = useMemo(
    () =>
      PanResponder.create({
        // only start dragging after a small sideways move, so normal taps still work
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderGrant: () => {
          startX.current = live.current.index * live.current.tabW;
          stretch.value = withSpring(1.12, SPRING);
        },
        onPanResponderMove: (_e, g) => {
          const w = live.current.tabW;
          const max = w * (TABS.length - 1);
          const nx = Math.min(max, Math.max(0, startX.current + g.dx));
          x.value = nx;
          const i = Math.round(nx / w);
          if (i !== dragIndex.current) {
            dragIndex.current = i;
            setHover(i);
          }
        },
        onPanResponderRelease: () => {
          const w = live.current.tabW;
          const i = Math.round(x.value / w);
          stretch.value = withSpring(1, SPRING);
          x.value = withSpring(i * w, SPRING);
          setHover(null);
          live.current.onChange(TABS[i].key);
        },
        onPanResponderTerminate: () => {
          stretch.value = withSpring(1, SPRING);
          x.value = withSpring(live.current.index * live.current.tabW, SPRING);
          setHover(null);
        },
      }),
    [],
  );

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scaleX: stretch.value }, { scaleY: 1 + (stretch.value - 1) * 0.4 }],
  }));

  const shown = hover ?? index; // which tab looks active right now

  return (
    <View style={styles.bar} onLayout={(e) => setBarW(e.nativeEvent.layout.width)} {...pan.panHandlers}>
      {tabW > 0 && (
        <Animated.View pointerEvents="none" style={[styles.pill, { width: tabW, left: PAD }, pillStyle]} />
      )}
      {TABS.map((t, i) => {
        const active = shown === i;
        const locked = !!getLock(t.key, access);
        const count = badges[t.key] ?? 0;
        return (
          <Pressable key={t.key} style={styles.tab} onPress={() => onChange(t.key)} hitSlop={4}>
            <View>
              <Ionicons name={active ? t.iconActive : t.icon} size={21} color={active ? C.primary : C.faint} />
              {locked ? (
                <View style={styles.lockBadge}>
                  <Ionicons name="lock-closed" size={8} color="#FFFFFF" />
                </View>
              ) : count > 0 ? (
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{count > 9 ? '9+' : count}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.tabLabel, active && styles.tabLabelActive]} numberOfLines={1}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

type Props = {
  access: Access;
  onOpenStep: (s: Step) => void;
  onSignUp: () => void;
  onLogin: () => void;
};

export default function MainTabs({ access, onOpenStep, onSignUp, onLogin }: Props) {
  usePresence();
  usePushNotifications(!access.isGuest); // phone push for logged-in users only
  const [tab, setTab] = useState<Tab>('home');
  const [hideBar, setHideBar] = useState(false); // hidden while a chat room is open
  const badges = useBadges(!access.isGuest && access.isVerified, tab);
  const insets = useSafeAreaInsets();

  // Registered users can open Find Match in preview mode; guests still get the locked page
  const tabLock = tab === 'match' && !access.isGuest ? null : getLock(tab, access);
  const matchLock = access.isGuest ? null : getLock('match', access);

  const runAction = (action: 'signup' | Step) => {
    if (action === 'signup') onSignUp();
    else onOpenStep(action);
  };

  let screen;
  if (tabLock) {
    // Page opens, but features are locked
    screen = <LockedPage title={PAGE_TITLE[tab]} lock={tabLock} onUnlock={() => runAction(tabLock.action)} />;
  } else {
    switch (tab) {
      case 'home':
        screen = access.isGuest ? (
          <GuestHome onSignUp={onSignUp} onLogin={onLogin} onTryFeature={setTab} />
        ) : (
          <HomeScreen onNavigate={setTab} />
        );
        break;
      case 'match':
        screen = (
          <FindMatchScreen
            onNavigate={setTab}
            locked={
              matchLock
                ? {
                    title: matchLock.title.replace('use Find Match', 'send requests'),
                    desc: matchLock.desc,
                    button: matchLock.button,
                    onUnlock: () => runAction(matchLock.action),
                  }
                : null
            }
          />
        );
        break;
      case 'accepted':
        screen = <AcceptedScreen onNavigate={setTab} />;
        break;
      case 'chat':
        screen = <ChatScreen onNavigate={setTab} onRoomChange={setHideBar} />;
        break;
      case 'profile':
        screen = <ProfileScreen />;
        break;
    }
  }

  const step = nextStep(access);

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ flex: 1 }}>{screen}</View>

      {step && !hideBar && (
        <Pressable style={({ pressed }) => [styles.banner, pressed && { opacity: 0.9 }]} onPress={() => onOpenStep(step)}>
          <View style={styles.bannerIcon}>
            <Ionicons name={STEP_INFO[step].icon} size={20} color="#B45309" />
          </View>
          <View style={{ flex: 1 }}>
            <T size={13} bold color="#92400E">Finish setting up</T>
            <T size={12} color="#92400E" style={{ marginTop: 1 }}>{STEP_INFO[step].label} to unlock all features</T>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#B45309" />
        </Pressable>
      )}

      {!hideBar && (
        <View style={{ backgroundColor: C.bg, paddingHorizontal: 22, paddingTop: 6, paddingBottom: Math.max(insets.bottom, 10) }}>
          <TabBar tab={tab} access={access} badges={badges} onChange={setTab} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Bottom bar (floating, rounded)
  bar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 999, // oval bar like iPhone
    borderWidth: 1.5,
    borderColor: C.border,
    padding: PAD,
    shadowColor: C.primary,
    shadowOpacity: 0.1,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  },
  // the oval that slides behind the active tab
  pill: {
    position: 'absolute',
    top: PAD,
    bottom: PAD,
    borderRadius: 999,
    backgroundColor: '#EFE9F7',
    borderWidth: 1,
    borderColor: '#E2D8F1',
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, paddingVertical: 6 },
  tabLabel: { fontSize: 10, color: C.faint, fontWeight: '600' },
  tabLabelActive: { color: C.primary, fontWeight: '700' },
  countBadge: {
    position: 'absolute',
    top: -5,
    right: -11,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  countText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  lockBadge: {
    position: 'absolute',
    top: -3,
    right: -8,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: C.faint,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },

  // Finish setting up banner
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: C.warningSoft,
    borderRadius: 18,
    marginHorizontal: 12,
    marginTop: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  bannerIcon: { width: 36, height: 36, borderRadius: 12, backgroundColor: '#FDE68A', alignItems: 'center', justifyContent: 'center' },

  // Locked page
  pageHeader: { paddingHorizontal: 22, paddingBottom: 22, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  skelCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#FFFFFF', borderRadius: 20, padding: 16 },
  skelAvatar: { width: 52, height: 52, borderRadius: 26, backgroundColor: C.accentSoft },
  skelLine: { height: 10, borderRadius: 5, backgroundColor: C.border },
  lockWrap: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'center', padding: 24 },
  lockCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 26,
    padding: 24,
    alignItems: 'center',
    elevation: 6,
    shadowColor: C.primary,
    shadowOpacity: 0.12,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  lockIcon: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },

  // Guest home
  guestHeader: { paddingHorizontal: 22, paddingBottom: 26, borderBottomLeftRadius: 36, borderBottomRightRadius: 36, overflow: 'hidden' },
  guestCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: C.border,
    padding: 16,
    marginHorizontal: 20,
    marginBottom: 10,
  },
  featureIcon: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  safetyNote: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    backgroundColor: C.successSoft,
    borderRadius: 18,
    padding: 14,
    marginHorizontal: 20,
    marginTop: 8,
  },
});