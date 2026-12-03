import type { Tab } from '@/components/main-tabs';
import TravellerProfile, { SmallButton, TravelMix } from '@/components/traveller-profile';
import { getCurrentArea, saveMyLocation } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { trustLevel } from '@/lib/trust';
import { Btn, C, Cloud, Dots, PopIn, Sky } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  Image,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Colours come from lib/ui.tsx (one place for the whole app)
const COLORS = {
  primary: C.primary,
  primaryLight: C.accentSoft,
  bg: C.bg,
  card: C.card,
  text: C.text,
  muted: C.muted,
  border: C.border,
  barBg: C.field,
  danger: C.danger,
  success: C.success,
  warning: '#B45309',
};

type Person = {
  match_id?: number;
  user_id: string;
  name: string;
  age: number;
  gender: string;
  language: string;
  bio: string | null;
  profile_photo: string | null;
  travel_style: string | null;
  trust_score: number;
  nature_score: number | null;
  food_score: number | null;
  culture_score: number | null;
  adventure_score: number | null;
  distance_km: number | null;
  similarity: number | null;
  followers?: number;
  joined_at?: string;
  declined_at?: string | null; // set when they rejected MY request
  decline_seen?: boolean;
};

type View3 = 'suggested' | 'requests' | 'sent';
type SortKey = 'top' | 'popular' | 'newest';
type Status = 'loading' | 'needLocation' | 'gpsOff' | 'ready' | 'error';
type IconName = keyof typeof Ionicons.glyphMap;

type Filters = {
  radius: number;
  gender: string;
  age: [number, number]; // [min, max] from the age slider
  trust: string;
};

export type MatchLock = { title: string; desc: string; button: string; onUnlock: () => void };

const RADIUS_OPTIONS = [5, 10, 25, 50];
const PAGE_SIZE = 20; // load 20 travellers at a time
const SEG_PAD = 4; // space inside the tab bar around the oval
const SEG_SPRING = { damping: 18, stiffness: 190, mass: 0.8 };
const SORTS: { key: SortKey; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'top', label: 'Top', icon: 'sparkles' },
  { key: 'popular', label: 'Popular', icon: 'flame' },
  { key: 'newest', label: 'Newest', icon: 'time' },
];
const isNew = (iso?: string) => !!iso && Date.now() - new Date(iso).getTime() < 7 * 24 * 60 * 60 * 1000;
const GENDER_OPTIONS = ['Any', 'Male', 'Female'];
const TRUST_OPTIONS = ['Any', '40+', '70+'];
const AGE_MIN = 18;
const AGE_MAX = 60; // 60 means "60 and above"
const DEFAULT_FILTERS: Filters = { radius: 25, gender: 'Any', age: [AGE_MIN, AGE_MAX], trust: 'Any' };

const ageLabel = ([lo, hi]: [number, number]) =>
  lo === AGE_MIN && hi === AGE_MAX ? 'Any age' : `${lo} - ${hi === AGE_MAX ? `${AGE_MAX}+` : hi}`;

function toParams(f: Filters, sort: SortKey, offset: number) {
  const [lo, hi] = f.age;
  return {
    p_sort: sort,
    p_limit: PAGE_SIZE,
    p_offset: offset,
    p_radius_km: f.radius,
    p_gender: f.gender === 'Any' ? null : f.gender,
    p_min_age: lo > AGE_MIN ? lo : null,
    p_max_age: hi < AGE_MAX ? hi : null,
    p_min_trust: f.trust === 'Any' ? null : parseInt(f.trust, 10),
  };
}

// ---------- Tabs with a sliding lilac oval (tap or drag, same as the bottom nav) ----------

type SlideItem<K extends string> = { key: K; label: string; count?: number };

function SlideTabs<K extends string>({
  tabs,
  value,
  onChange,
  small,
}: {
  tabs: SlideItem<K>[];
  value: K;
  onChange: (v: K) => void;
  small?: boolean; // smaller version (used in the Filters sheet)
}) {
  const [w, setW] = useState(0);
  const itemW = w > 0 ? (w - SEG_PAD * 2) / tabs.length : 0;
  const index = Math.max(0, tabs.findIndex((t) => t.key === value));
  const x = useSharedValue(0); // oval position
  const stretch = useSharedValue(1); // oval gets a bit wider while dragging
  const startX = useRef(0);
  const dragIndex = useRef(index);
  const [hover, setHover] = useState<number | null>(null); // tab under the finger while dragging

  useEffect(() => {
    if (itemW > 0) x.value = withSpring(index * itemW, SEG_SPRING);
  }, [index, itemW]);

  // Latest values for the drag handlers
  const live = useRef({ itemW, index, onChange, tabs });
  live.current = { itemW, index, onChange, tabs };

  const pan = useRef(
    PanResponder.create({
      // start dragging only after a small sideways move, so taps still work
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        startX.current = live.current.index * live.current.itemW;
        dragIndex.current = live.current.index;
        stretch.value = withSpring(1.1, SEG_SPRING);
      },
      onPanResponderMove: (_e, g) => {
        const iw = live.current.itemW;
        const max = iw * (live.current.tabs.length - 1);
        const nx = Math.min(max, Math.max(0, startX.current + g.dx));
        x.value = nx;
        const i = Math.round(nx / iw);
        if (i !== dragIndex.current) {
          dragIndex.current = i;
          setHover(i);
        }
      },
      onPanResponderRelease: () => {
        const iw = live.current.itemW;
        const i = Math.round(x.value / iw);
        stretch.value = withSpring(1, SEG_SPRING);
        x.value = withSpring(i * iw, SEG_SPRING);
        setHover(null);
        live.current.onChange(live.current.tabs[i].key);
      },
      onPanResponderTerminate: () => {
        stretch.value = withSpring(1, SEG_SPRING);
        x.value = withSpring(live.current.index * live.current.itemW, SEG_SPRING);
        setHover(null);
      },
    }),
  ).current;

  const pill = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scaleX: stretch.value }, { scaleY: 1 + (stretch.value - 1) * 0.4 }],
  }));

  const shown = hover ?? index; // which tab looks active right now

  return (
    <View
      style={[styles.segment, small && styles.segmentSmall]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      {...pan.panHandlers}
    >
      {itemW > 0 && <Animated.View pointerEvents="none" style={[styles.segPill, { width: itemW }, pill]} />}
      {tabs.map((t, i) => {
        const active = shown === i;
        return (
          <Pressable key={t.key} style={[styles.segmentItem, small && { paddingVertical: 7 }]} onPress={() => onChange(t.key)}>
            <Text style={[styles.segmentText, small && { fontSize: 12, fontWeight: '700' }, active && styles.segmentTextActive, small && { fontWeight: '700' }]}>{t.label}</Text>
            {!!t.count && (
              <View style={[styles.countBadge, t.key === 'requests' && { backgroundColor: COLORS.danger }]}>
                <Text style={styles.countText}>{t.count}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

// ---------- Match tick: one smooth pop-in (no shaking) ----------
function MatchTick() {
  const scale = useSharedValue(0.6);
  const opacity = useSharedValue(0);
  const tick = useSharedValue(0);

  useEffect(() => {
    const ease = Easing.out(Easing.cubic);
    opacity.value = withTiming(1, { duration: 220, easing: ease });
    scale.value = withTiming(1, { duration: 320, easing: ease });
    tick.value = withDelay(180, withTiming(1, { duration: 220, easing: ease })); // tick appears just after the circle
  }, []);

  const circle = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ scale: scale.value }] }));
  const mark = useAnimatedStyle(() => ({ opacity: tick.value, transform: [{ scale: 0.7 + tick.value * 0.3 }] }));

  return (
    <Animated.View style={[styles.tickRing, circle]}>
      <View style={styles.tickCircle}>
        <Animated.View style={mark}>
          <Ionicons name="checkmark" size={34} color="#FFFFFF" />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

// ---------- Age range slider (two handles, no extra library) ----------
const THUMB = 22;

function AgeSlider({ value, onChange }: { value: [number, number]; onChange: (v: [number, number]) => void }) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const startX = useRef(0);
  valueRef.current = value;
  onChangeRef.current = onChange;

  const range = AGE_MAX - AGE_MIN;
  const toX = (v: number) => ((v - AGE_MIN) / range) * width;

  const makeResponder = (which: 0 | 1) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startX.current = ((valueRef.current[which] - AGE_MIN) / range) * widthRef.current;
      },
      onPanResponderMove: (_, g) => {
        const w = widthRef.current;
        if (!w) return;
        const x = Math.min(Math.max(startX.current + g.dx, 0), w);
        const v = Math.round(AGE_MIN + (x / w) * range);
        const [lo, hi] = valueRef.current;
        const next: [number, number] = which === 0 ? [Math.min(v, hi - 1), hi] : [lo, Math.max(v, lo + 1)];
        if (next[0] !== lo || next[1] !== hi) onChangeRef.current(next);
      },
    });

  const lowThumb = useRef(makeResponder(0)).current;
  const highThumb = useRef(makeResponder(1)).current;
  const [lo, hi] = value;

  return (
    <View
      style={styles.sliderWrap}
      onLayout={(e) => {
        widthRef.current = e.nativeEvent.layout.width;
        setWidth(e.nativeEvent.layout.width);
      }}
    >
      <View style={styles.sliderTrack} />
      <View style={[styles.sliderFill, { left: toX(lo), width: Math.max(toX(hi) - toX(lo), 0) }]} />
      <View {...lowThumb.panHandlers} style={[styles.sliderThumb, { left: toX(lo) - THUMB / 2 }]} />
      <View {...highThumb.panHandlers} style={[styles.sliderThumb, { left: toX(hi) - THUMB / 2 }]} />
    </View>
  );
}

export default function FindMatchScreen({
  onNavigate,
  locked = null,
}: {
  onNavigate: (tab: Tab) => void;
  locked?: MatchLock | null;
}) {
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View3>('suggested');

  // Suggested
  const [status, setStatus] = useState<Status>('loading');
  const [area, setArea] = useState('');
  const [suggested, setSuggested] = useState<Person[]>([]);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [draft, setDraft] = useState<Filters>(DEFAULT_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<SortKey>('top');
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Requests + Sent
  const [requests, setRequests] = useState<Person[]>([]);
  const [sent, setSent] = useState<Person[]>([]);
  const [declined, setDeclined] = useState<Person[]>([]); // my requests that were rejected (last 7 days)
  const [listsLoading, setListsLoading] = useState(true);

  // UI
  const [busyId, setBusyId] = useState<string | null>(null);
  const [matched, setMatched] = useState<Person | null>(null);
  const [toast, setToast] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Preview mode (not verified / quiz / profile not done)
  const [showLock, setShowLock] = useState(false);
  const [viewing, setViewing] = useState<{ person: Person; from: View3 } | null>(null);
  const limited = !!locked;
  const shownName = (p: Person) => (limited ? p.name.split(' ')[0] : p.name);
  const shownDistance = (d: number | null) =>
    d === null ? null : limited ? `Within ${Math.max(5, Math.ceil(d / 5) * 5)} km` : `${d} km`;

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 2500);
  };

  // ---------- Load Suggested ----------
  const loadSuggested = async (f: Filters = filters, s: SortKey = sort) => {
    setStatus('loading');
    setError('');
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) {
        setStatus('needLocation');
        return;
      }
      if (!(await Location.hasServicesEnabledAsync())) {
        setStatus('gpsOff');
        return;
      }
      const loc = await getCurrentArea();
      setArea(loc.area);
      await saveMyLocation(loc.latitude, loc.longitude, loc.area);

      // First page only. More pages load when the user scrolls down.
      const { data, error } = await supabase.rpc('find_matches', toParams(f, s, 0));
      if (error) throw error;
      const list = (data ?? []) as Person[];
      setSuggested(list);
      setHasMore(list.length === PAGE_SIZE);
      setStatus('ready');
    } catch (e: any) {
      console.log('Find match error:', e);
      setError(e?.message ?? 'Could not load matches.');
      setStatus('error');
    }
  };

  // ---------- Load the next page (when scrolling near the bottom) ----------
  const loadMore = async () => {
    if (!hasMore || loadingMore || status !== 'ready') return;
    setLoadingMore(true);
    const { data, error } = await supabase.rpc('find_matches', toParams(filters, sort, suggested.length));
    setLoadingMore(false);
    if (error) {
      console.log('Load more error:', error);
      return;
    }
    const list = (data ?? []) as Person[];
    setSuggested((prev) => {
      const seen = new Set(prev.map((p) => p.user_id));
      return [...prev, ...list.filter((p) => !seen.has(p.user_id))];
    });
    setHasMore(list.length === PAGE_SIZE);
  };

  const changeSort = (s: SortKey) => {
    if (s === sort) return;
    setSort(s);
    loadSuggested(filters, s);
  };

  // ---------- Load Requests + Sent ----------
  const loadLists = async () => {
    setListsLoading(true);
    const [inc, out, dec] = await Promise.all([
      supabase.rpc('get_match_requests', { p_direction: 'incoming' }),
      supabase.rpc('get_match_requests', { p_direction: 'outgoing' }),
      supabase.rpc('get_declined_requests'),
    ]);
    if (!inc.error) setRequests((inc.data ?? []) as Person[]);
    if (!out.error) setSent((out.data ?? []) as Person[]);
    if (!dec.error) setDeclined((dec.data ?? []) as Person[]);
    if (inc.error || out.error || dec.error) console.log('Requests error:', inc.error ?? out.error ?? dec.error);
    setListsLoading(false);
  };

  // ---------- Declined requests (shown in Find Match, not only Notifications) ----------
  const unseenDeclines = declined.filter((d) => !d.decline_seen);

  const markDeclinesSeen = async () => {
    if (unseenDeclines.length === 0) return;
    setDeclined((prev) => prev.map((d) => ({ ...d, decline_seen: true })));
    const { error } = await supabase.rpc('mark_declines_seen');
    if (error) console.log('Mark declines seen error:', error);
  };

  // Opening the Sent tab counts as "seen"
  useEffect(() => {
    if (view === 'sent') markDeclinesSeen();
  }, [view, declined.length]);

  // Same as loadLists, but without the loading dots (used for background checks)
  const loadListsQuiet = async () => {
    const [inc, out, dec] = await Promise.all([
      supabase.rpc('get_match_requests', { p_direction: 'incoming' }),
      supabase.rpc('get_match_requests', { p_direction: 'outgoing' }),
      supabase.rpc('get_declined_requests'),
    ]);
    if (!inc.error) setRequests((inc.data ?? []) as Person[]);
    if (!out.error) setSent((out.data ?? []) as Person[]);
    if (!dec.error) setDeclined((dec.data ?? []) as Person[]);
  };

  const refreshAll = () => {
    loadSuggested();
    loadLists();
  };

  useEffect(() => {
    refreshAll();
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  // Keep Requests / Sent / Declined up to date while Find Match is open:
  // check every 20 seconds, and again when the app comes back to the screen
  useEffect(() => {
    const timer = setInterval(() => loadListsQuiet(), 20000);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') loadListsQuiet();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  const enableLocation = async () => {
    const current = await Location.getForegroundPermissionsAsync();
    if (!current.granted && !current.canAskAgain) {
      Alert.alert('Location blocked', 'Please allow location for SafeMate in Settings.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    const res = await Location.requestForegroundPermissionsAsync();
    if (res.granted) loadSuggested();
  };

  const openFilters = () => {
    setDraft(filters);
    setShowFilters(true);
  };

  const applyFilters = () => {
    setFilters(draft);
    setShowFilters(false);
    loadSuggested(draft, sort);
  };

  // ---------- Actions ----------
  const act = async (p: Person, action: 'connect' | 'skip' | 'cancel') => {
    if (busyId) return;
    if (limited) {
      setShowLock(true);
      return;
    }
    setBusyId(p.user_id);
    const { data, error } = await supabase.rpc('respond_match', { p_other: p.user_id, p_action: action });
    setBusyId(null);

    if (error) {
      Alert.alert('Something went wrong', error.message);
      return;
    }
    setViewing(null);

    switch (data) {
      case 'requested':
        setSuggested((prev) => prev.filter((x) => x.user_id !== p.user_id));
        showToast(`Request sent to ${p.name}`);
        loadLists();
        break;
      case 'skipped':
        setSuggested((prev) => prev.filter((x) => x.user_id !== p.user_id));
        break;
      case 'matched':
        setRequests((prev) => prev.filter((x) => x.user_id !== p.user_id));
        setMatched(p);
        break;
      case 'rejected':
        setRequests((prev) => prev.filter((x) => x.user_id !== p.user_id));
        showToast(`Request from ${p.name} rejected`);
        break;
      case 'cancelled':
        setSent((prev) => prev.filter((x) => x.user_id !== p.user_id));
        showToast('Request cancelled');
        break;
      default:
        refreshAll();
    }
  };

  const confirmCancel = (p: Person) => {
    if (limited) {
      setShowLock(true);
      return;
    }
    Alert.alert('Cancel request?', `Your request to ${p.name} will be withdrawn.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => act(p, 'cancel') },
    ]);
  };

  // ---------- Pieces ----------
  const gpsOn = status !== 'needLocation' && status !== 'gpsOff';

  // How many filters are changed from default (shown on the Filters button)
  const activeFilters =
    (filters.radius !== DEFAULT_FILTERS.radius ? 1 : 0) +
    (filters.gender !== 'Any' ? 1 : 0) +
    (filters.age[0] !== AGE_MIN || filters.age[1] !== AGE_MAX ? 1 : 0) +
    (filters.trust !== 'Any' ? 1 : 0);

  const Avatar = ({ p, size }: { p: Person; size: number }) =>
    p.profile_photo ? (
      <Image
        source={{ uri: p.profile_photo }}
        blurRadius={limited ? 30 : 0}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
    ) : (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: C.accentSoft,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="person" size={size * 0.45} color="#5B21B6" />
      </View>
    );

  const Message = ({
    icon,
    title,
    desc,
    button,
    onPress,
  }: {
    icon: IconName;
    title: string;
    desc: string;
    button?: string;
    onPress?: () => void;
  }) => (
    <View style={styles.message}>
      <View style={styles.messageIcon}>
        <Ionicons name={icon} size={34} color="#5B21B6" />
      </View>
      <Text style={styles.messageTitle}>{title}</Text>
      <Text style={styles.messageDesc}>{desc}</Text>
      {button && onPress && <Btn title={button} onPress={onPress} style={{ marginTop: 20, alignSelf: 'stretch' }} />}
    </View>
  );

  // Buttons shown on the traveller's profile (next to Follow)
  const ProfileActions = ({ p, from }: { p: Person; from: View3 }) => {
    const busy = busyId === p.user_id;
    if (from === 'suggested') {
      return (
        <>
          <SmallButton label="Send Request" variant="primary" loading={busy} onPress={() => act(p, 'connect')} />
          <SmallButton label="Skip" onPress={() => act(p, 'skip')} disabled={busy} />
        </>
      );
    }
    if (from === 'requests') {
      return (
        <>
          <SmallButton label="Accept" variant="success" loading={busy} onPress={() => act(p, 'connect')} />
          <SmallButton label="Reject" variant="danger" onPress={() => act(p, 'skip')} disabled={busy} />
        </>
      );
    }
    if (p.declined_at) {
      return <SmallButton label="Request declined" icon="close-circle-outline" variant="danger" disabled onPress={() => {}} />;
    }
    return <SmallButton label="Cancel Request" variant="danger" loading={busy} onPress={() => confirmCancel(p)} />;
  };

  const Card = ({ p, from }: { p: Person; from: View3 }) => {
    const busy = busyId === p.user_id;
    const level = trustLevel(p.trust_score);
    const line1 = [p.travel_style, shownDistance(p.distance_km)].filter(Boolean).join('  ·  ');

    return (
      <Pressable
        style={({ pressed }) => [styles.card, pressed && { transform: [{ scale: 0.98 }] }]}
        onPress={() => (limited ? setShowLock(true) : setViewing({ person: p, from }))}
      >
        <Avatar p={p} size={54} />

        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {shownName(p)}, {p.age}
            </Text>
            {from === 'suggested' && isNew(p.joined_at) && <Text style={styles.newTag}>NEW</Text>}
          </View>

          {line1 ? (
            <Text style={styles.meta} numberOfLines={1}>
              {line1}
            </Text>
          ) : null}

          <View style={styles.statsRow}>
            <Ionicons name="shield-checkmark" size={12} color={level.color} />
            <Text style={[styles.stat, { color: level.color }]}>{p.trust_score}</Text>
            {p.followers !== undefined && (
              <Text style={styles.stat}>
                {'  ·  '}
                {p.followers} {p.followers === 1 ? 'follower' : 'followers'}
              </Text>
            )}
            {p.similarity !== null && (
              <Text style={[styles.stat, styles.matchText]}>
                {'  ·  '}
                {p.similarity}% match
              </Text>
            )}
          </View>

          {from === 'requests' && (
            <Text style={[styles.note, { color: COLORS.warning }]}>Wants to travel with you</Text>
          )}
          {from === 'sent' &&
            (p.declined_at ? (
              <Text style={[styles.note, { color: COLORS.danger }]}>Declined your request</Text>
            ) : (
              <Text style={styles.note}>Waiting for reply</Text>
            ))}
        </View>

        {/* Actions (text buttons, main action on top) */}
        {busy ? (
          <ActivityIndicator color={COLORS.primary} style={{ width: 80 }} />
        ) : from === 'suggested' ? (
          <View style={styles.pillCol}>
            <Pressable style={[styles.pill, styles.pillPrimary]} onPress={() => act(p, 'connect')} hitSlop={4}>
              <Text style={[styles.pillText, { color: '#FFFFFF' }]}>{limited ? 'Locked' : 'Request'}</Text>
            </Pressable>
            <Pressable style={styles.pill} onPress={() => act(p, 'skip')} hitSlop={4}>
              <Text style={[styles.pillText, { color: COLORS.muted }]}>Skip</Text>
            </Pressable>
          </View>
        ) : from === 'requests' ? (
          <View style={styles.pillCol}>
            <Pressable style={[styles.pill, styles.pillSuccess]} onPress={() => act(p, 'connect')} hitSlop={4}>
              <Text style={[styles.pillText, { color: '#FFFFFF' }]}>Accept</Text>
            </Pressable>
            <Pressable style={[styles.pill, styles.pillDanger]} onPress={() => act(p, 'skip')} hitSlop={4}>
              <Text style={[styles.pillText, { color: COLORS.danger }]}>Reject</Text>
            </Pressable>
          </View>
        ) : p.declined_at ? (
          <View style={styles.declinedTag}>
            <Ionicons name="close-circle" size={14} color={COLORS.danger} />
            <Text style={[styles.pillText, { color: COLORS.danger }]}>Declined</Text>
          </View>
        ) : (
          <Pressable style={[styles.pill, styles.pillDanger]} onPress={() => confirmCancel(p)} hitSlop={4}>
            <Text style={[styles.pillText, { color: COLORS.danger }]}>Cancel</Text>
          </Pressable>
        )}
      </Pressable>
    );
  };

  const renderList = (data: Person[], from: View3) => (
    <FlatList
      data={data}
      keyExtractor={(p) => p.user_id}
      renderItem={({ item, index }) => (
        <PopIn delay={Math.min(index, 6) * 70}>
          <Card p={item} from={from} />
        </PopIn>
      )}
      contentContainerStyle={{ padding: 16, paddingBottom: 30, gap: 10 }}
      onRefresh={from === 'suggested' ? () => loadSuggested() : loadLists}
      refreshing={false}
      onEndReached={from === 'suggested' ? loadMore : undefined}
      onEndReachedThreshold={0.5}
      initialNumToRender={8}
      windowSize={7}
      ListFooterComponent={
        from === 'suggested' ? (
          loadingMore ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 16 }} />
          ) : !hasMore && data.length > 0 ? (
            <Text style={styles.endText}>You've seen everyone nearby</Text>
          ) : null
        ) : null
      }
    />
  );

  // ---------- Body per tab ----------
  let body;
  if (view === 'suggested') {
    if (status === 'loading') {
      body = (
        <View style={styles.message}>
          <Dots />
          <Text style={[styles.messageDesc, { marginTop: 16 }]}>Finding travellers near you...</Text>
        </View>
      );
    } else if (status === 'needLocation') {
      body = (
        <Message
          icon="location-outline"
          title="Location required"
          desc="Suggestions use your location to show verified travellers near you. Your exact location is never shown to others."
          button="Enable Location"
          onPress={enableLocation}
        />
      );
    } else if (status === 'gpsOff') {
      body = (
        <Message
          icon="navigate-outline"
          title="Turn on location"
          desc="Your phone's Location (GPS) is off. Please turn it on, then try again."
          button="Try Again"
          onPress={() => loadSuggested()}
        />
      );
    } else if (status === 'error') {
      body = (
        <Message
          icon="cloud-offline-outline"
          title="Something went wrong"
          desc={error}
          button="Try Again"
          onPress={() => loadSuggested()}
        />
      );
    } else if (suggested.length === 0) {
      body = (
        <Message
          icon="search-outline"
          title="No travellers found"
          desc={`No verified travellers match your filters within ${filters.radius} km. Try changing your filters or check again later.`}
          button="Adjust Filters"
          onPress={openFilters}
        />
      );
    } else {
      body = renderList(suggested, 'suggested');
    }
  } else if (listsLoading) {
    body = (
      <View style={styles.message}>
        <Dots />
      </View>
    );
  } else if (view === 'requests') {
    body =
      requests.length === 0 ? (
        <Message
          icon="mail-open-outline"
          title="No requests yet"
          desc="When a traveller sends you a request, it will appear here for you to accept or reject."
          button="Refresh"
          onPress={loadLists}
        />
      ) : (
        renderList(requests, 'requests')
      );
  } else {
    body =
      sent.length === 0 && declined.length === 0 ? (
        <Message
          icon="paper-plane-outline"
          title="No pending requests"
          desc="Requests you send from Suggested will appear here until the other traveller replies."
          button="Find travellers"
          onPress={() => setView('suggested')}
        />
      ) : (
        // Waiting first, then declined ones (last 7 days)
        renderList([...sent, ...declined], 'sent')
      );
  }

  const tabs: { key: View3; label: string; count?: number }[] = [
    { key: 'suggested', label: 'Suggested' },
    { key: 'requests', label: 'Requests', count: requests.length },
    { key: 'sent', label: 'Sent', count: sent.length },
  ];

  // ---------- Open a traveller's profile + feed ----------
  if (viewing) {
    const p = viewing.person;
    const mix: TravelMix = {
      nature: p.nature_score ?? 0,
      food: p.food_score ?? 0,
      culture: p.culture_score ?? 0,
      adventure: p.adventure_score ?? 0,
    };
    return (
      <TravellerProfile
        userId={p.user_id}
        onBack={() => setViewing(null)}
        similarity={p.similarity}
        mix={mix}
        distance={shownDistance(p.distance_km)}
        actions={<ProfileActions p={p} from={viewing.from} />}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* ---------- Sky header ---------- */}
      <Sky style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <Cloud top={insets.top + 6} size={44} />
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Find Match</Text>
            {area ? (
              <View style={styles.subtitleRow}>
                <Ionicons name="location" size={13} color="#C2410C" />
                <Text style={styles.subtitle} numberOfLines={1}>
                  Near {area}
                </Text>
              </View>
            ) : null}
          </View>

          {/* GPS status (tap to refresh) */}
          <Pressable style={styles.gpsPill} onPress={refreshAll} hitSlop={6}>
            <View style={[styles.gpsDot, { backgroundColor: gpsOn ? '#22C55E' : C.faint }]} />
            <Text style={styles.gpsText}>{gpsOn ? 'GPS Active' : 'GPS Off'}</Text>
          </Pressable>

        </View>

        {/* Tabs: lilac oval slides like the bottom nav */}
        <SlideTabs tabs={tabs} value={view} onChange={setView} />

        {/* Filters + Sort (Suggested only) */}
        {view === 'suggested' && (
          <View style={styles.toolsRow}>
            <Pressable style={styles.filterBtn} onPress={openFilters} hitSlop={6}>
              <Ionicons name="options-outline" size={17} color={COLORS.text} />
              {activeFilters > 0 && (
                <View style={styles.filterCount}>
                  <Text style={styles.filterCountText}>{activeFilters}</Text>
                </View>
              )}
            </Pressable>

            <View style={styles.sortRow}>
              {SORTS.map((o) => {
                const active = sort === o.key;
                return (
                  <Pressable key={o.key} style={[styles.sortItem, active && styles.sortItemActive]} onPress={() => changeSort(o.key)} hitSlop={6}>
                    <Ionicons name={o.icon} size={14} color={active ? COLORS.primary : C.faint} />
                    <Text style={[styles.sortText, active && styles.sortTextActive]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}
      </Sky>

      {/* ---------- Preview mode bar ---------- */}
      {limited && locked && (
        <Pressable style={styles.previewBar} onPress={locked.onUnlock}>
          <Ionicons name="eye-outline" size={18} color={COLORS.warning} />
          <Text style={styles.previewText}>
            Preview mode: {locked.button.toLowerCase()} to see full profiles and send requests
          </Text>
          <Ionicons name="chevron-forward" size={16} color={COLORS.warning} />
        </Pressable>
      )}

      {/* ---------- Someone declined my request ---------- */}
      {!limited && unseenDeclines.length > 0 && (
        <PopIn style={styles.declineBanner}>
          <Pressable
            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}
            onPress={() => setView('sent')}
          >
            <View style={styles.declineIcon}>
              <Ionicons name="close" size={16} color={COLORS.danger} />
            </View>
            <Text style={styles.declineText} numberOfLines={2}>
              {unseenDeclines.length === 1
                ? `${unseenDeclines[0].name} declined your travel request`
                : `${unseenDeclines.length} travellers declined your requests`}
            </Text>
            <Text style={styles.declineView}>View</Text>
          </Pressable>
          <Pressable onPress={markDeclinesSeen} hitSlop={10} style={{ paddingLeft: 4 }}>
            <Ionicons name="close" size={18} color={COLORS.muted} />
          </Pressable>
        </PopIn>
      )}

      <View style={{ flex: 1 }}>{body}</View>

      {/* ---------- Toast ---------- */}
      {toast ? (
        <PopIn key={toast} style={styles.toast}>
          <Ionicons name="checkmark-circle" size={18} color="#86EFAC" />
          <Text style={styles.toastText}>{toast}</Text>
        </PopIn>
      ) : null}

      {/* ---------- Filters popup ---------- */}
      <Modal visible={showFilters} transparent animationType="slide" onRequestClose={() => setShowFilters(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setShowFilters(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetTop}>
              <Text style={styles.sheetTitle}>Filters</Text>
              <Pressable onPress={() => setShowFilters(false)} hitSlop={10} style={styles.sheetClose}>
                <Ionicons name="close" size={18} color={COLORS.text} />
              </Pressable>
            </View>

            {/* Distance */}
            <View style={styles.sheetRow}>
              <Ionicons name="navigate-outline" size={15} color={C.accent} />
              <Text style={styles.sheetLabel}>Distance</Text>
            </View>
            <SlideTabs
              small
              tabs={RADIUS_OPTIONS.map((r) => ({ key: String(r), label: `${r} km` }))}
              value={String(draft.radius)}
              onChange={(k) => setDraft((d) => ({ ...d, radius: Number(k) }))}
            />

            {/* Gender */}
            <View style={styles.sheetRow}>
              <Ionicons name="person-outline" size={15} color={C.accent} />
              <Text style={styles.sheetLabel}>Gender</Text>
            </View>
            <SlideTabs
              small
              tabs={GENDER_OPTIONS.map((g) => ({ key: g, label: g }))}
              value={draft.gender}
              onChange={(k) => setDraft((d) => ({ ...d, gender: k }))}
            />

            {/* Age range slider */}
            <View style={[styles.sheetRow, { justifyContent: 'space-between' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="calendar-outline" size={15} color={C.accent} />
                <Text style={styles.sheetLabel}>Age</Text>
              </View>
              <View style={styles.agePill}>
                <Text style={styles.ageValue}>{ageLabel(draft.age)}</Text>
              </View>
            </View>
            <AgeSlider value={draft.age} onChange={(age) => setDraft((d) => ({ ...d, age }))} />
            <View style={styles.ageEnds}>
              <Text style={styles.ageEndText}>{AGE_MIN}</Text>
              <Text style={styles.ageEndText}>{AGE_MAX}+</Text>
            </View>

            {/* Trust */}
            <View style={styles.sheetRow}>
              <Ionicons name="shield-checkmark-outline" size={15} color={C.accent} />
              <Text style={styles.sheetLabel}>Minimum trust score</Text>
            </View>
            <SlideTabs
              small
              tabs={TRUST_OPTIONS.map((t) => ({ key: t, label: t }))}
              value={draft.trust}
              onChange={(k) => setDraft((d) => ({ ...d, trust: k }))}
            />

            <View style={styles.sheetButtons}>
              <Btn small title="Reset" variant="light" onPress={() => setDraft(DEFAULT_FILTERS)} style={{ flex: 1 }} />
              <Btn small title="Apply" onPress={applyFilters} style={{ flex: 2 }} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Locked action popup ---------- */}
      <Modal visible={showLock} transparent animationType="fade" onRequestClose={() => setShowLock(false)}>
        <View style={styles.centerOverlay}>
          <PopIn style={styles.matchCard}>
            <View style={styles.matchIcon}>
              <Ionicons name="lock-closed-outline" size={30} color="#5B21B6" />
            </View>
            <Text style={[styles.matchTitle, { textAlign: 'center' }]}>{locked?.title}</Text>
            <Text style={styles.matchDesc}>{locked?.desc}</Text>
            <View style={styles.sheetButtons}>
              <Btn title="Not now" variant="light" onPress={() => setShowLock(false)} style={{ flex: 1 }} />
              <Btn
                title={locked?.button ?? 'Unlock'}
                onPress={() => {
                  setShowLock(false);
                  locked?.onUnlock();
                }}
                style={{ flex: 1 }}
              />
            </View>
          </PopIn>
        </View>
      </Modal>

      {/* ---------- It's a match ---------- */}
      <Modal visible={!!matched} transparent animationType="fade" onRequestClose={() => setMatched(null)}>
        <View style={styles.centerOverlay}>
          <PopIn style={styles.matchCard}>
            {matched && <MatchTick />}
            <Text style={[styles.matchTitle, { marginTop: 16 }]}>It's a match!</Text>
            <Text style={styles.matchDesc}>
              You accepted {matched?.name}'s request. You can now chat and plan a safe meetup together.
            </Text>
            <View style={styles.matchBtns}>
              <Pressable
                style={({ pressed }) => [styles.matchBtn, styles.matchBtnLight, pressed && { opacity: 0.8 }]}
                onPress={() => setMatched(null)}
              >
                <Text style={[styles.matchBtnText, { color: COLORS.text }]} numberOfLines={1}>
                  Not now
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.matchBtn, styles.matchBtnDark, pressed && { opacity: 0.85 }]}
                onPress={() => {
                  setMatched(null);
                  onNavigate('accepted');
                }}
              >
                <Text style={[styles.matchBtnText, { color: '#FFFFFF' }]} numberOfLines={1}>
                  View Match
                </Text>
              </Pressable>
            </View>
          </PopIn>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Green header
  header: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.text },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3, alignSelf: 'flex-start' },
  subtitle: { fontSize: 13, color: COLORS.muted, flexShrink: 1, fontWeight: '600' },
  gpsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFFCC',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  gpsDot: { width: 8, height: 8, borderRadius: 4 },
  gpsText: { fontSize: 12, fontWeight: '700', color: COLORS.text },

  // Tabs
  segment: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFFCC',
    borderRadius: 999,
    padding: SEG_PAD,
    marginTop: 16,
  },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 999,
  },
  segPill: {
    position: 'absolute',
    top: SEG_PAD,
    bottom: SEG_PAD,
    left: SEG_PAD,
    borderRadius: 999,
    backgroundColor: '#EFE9F7',
    borderWidth: 1,
    borderColor: '#E2D8F1',
  },
  segmentSmall: { marginTop: 0, backgroundColor: '#FFFFFF', borderWidth: 1.5, borderColor: C.border },
  segmentText: { color: COLORS.muted, fontWeight: '600', fontSize: 13 },
  segmentTextActive: { color: COLORS.primary, fontWeight: '800' },
  countBadge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: C.faint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },

  // Filters + Sort
  toolsRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  filterBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFFCC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterCount: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#F59E0B',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterCountText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  sortBar: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#FFFFFFB3',
    borderRadius: 999,
    padding: 3,
  },
  sortItem: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  sortItemActive: { backgroundColor: '#FFFFFFCC' },
  sortRow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  sortText: { fontSize: 13, fontWeight: '700', color: C.faint },
  sortTextActive: { color: COLORS.primary },

  // Preview mode bar
  previewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#FEF3C7',
    marginHorizontal: 16,
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  previewText: { flex: 1, fontSize: 12, fontWeight: '600', color: '#92400E', lineHeight: 17 },

  // Card
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 22,
    padding: 14,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { fontSize: 16, fontWeight: '700', color: COLORS.text, flexShrink: 1 },
  newTag: {
    fontSize: 9,
    fontWeight: '800',
    color: COLORS.warning,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    overflow: 'hidden',
  },
  meta: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  statsRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 4, flexWrap: 'wrap' },
  stat: { fontSize: 12, color: COLORS.muted, fontWeight: '600' },
  matchText: { color: C.accent, fontWeight: '800' },
  note: { fontSize: 12, fontWeight: '600', color: COLORS.muted, marginTop: 4 },
  // Card text buttons
  pillCol: { gap: 6 },
  pill: {
    minWidth: 80,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
  },
  pillPrimary: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  pillSuccess: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  pillDanger: { borderColor: '#FECACA', backgroundColor: C.dangerSoft },
  pillText: { fontSize: 12, fontWeight: '700' },
  declinedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: C.dangerSoft,
  },

  // "X declined your request" banner
  declineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: '#FECACA',
  },
  declineIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: C.dangerSoft, alignItems: 'center', justifyContent: 'center' },
  declineText: { flex: 1, fontSize: 13, fontWeight: '700', color: COLORS.text, lineHeight: 18 },
  declineView: { fontSize: 13, fontWeight: '800', color: C.accent },

  endText: { textAlign: 'center', color: COLORS.muted, fontSize: 12, marginVertical: 16 },
  actionText: { fontSize: 15, fontWeight: '700' },

  // Messages
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  messageIcon: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  messageTitle: { fontSize: 19, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  messageDesc: { fontSize: 14, color: COLORS.muted, textAlign: 'center', marginTop: 6, lineHeight: 21 },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 13,
    paddingHorizontal: 26,
    marginTop: 18,
  },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },

  // Toast
  toast: {
    position: 'absolute',
    bottom: 16,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 999,
    shadowColor: COLORS.primary,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  toastText: { color: '#FFFFFF', fontWeight: '600', fontSize: 13 },

  // Bottom sheets
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 32,
    borderTopRightRadius: 32,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 10,
  },
  sheetTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  sheetClose: { width: 30, height: 30, borderRadius: 15, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14, marginBottom: 8 },
  sheetLabel: { fontSize: 13, fontWeight: '700', color: COLORS.muted },
  optionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  optionActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primary },
  optionText: { fontSize: 14, color: COLORS.text, fontWeight: '500' },
  optionTextActive: { color: '#FFFFFF', fontWeight: '700' },

  // Age slider
  agePill: { backgroundColor: '#EFE9F7', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  ageValue: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  sliderWrap: { height: 32, justifyContent: 'center', marginHorizontal: THUMB / 2 },
  sliderTrack: { position: 'absolute', left: 0, right: 0, height: 4, borderRadius: 2, backgroundColor: COLORS.border },
  sliderFill: { position: 'absolute', height: 4, borderRadius: 2, backgroundColor: C.accent },
  sliderThumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    borderWidth: 2.5,
    borderColor: C.accent,
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  ageEnds: { flexDirection: 'row', justifyContent: 'space-between' },
  ageEndText: { fontSize: 11, color: C.faint },

  sheetButtons: { flexDirection: 'row', gap: 10, marginTop: 20 },
  sheetSecondary: {
    flex: 1,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  sheetSecondaryText: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  sheetPrimary: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
  },
  sheetPrimaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },

  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: '#FECACA',
    borderRadius: 14,
    paddingVertical: 14,
  },
  acceptBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.success,
    borderRadius: 14,
    paddingVertical: 14,
  },

  // Match popup
  centerOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'center', padding: 24 },
  matchCard: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 24, alignItems: 'center' },
  matchIcon: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  matchTitle: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  matchDesc: { fontSize: 14, color: COLORS.muted, textAlign: 'center', marginTop: 6, lineHeight: 21 },
  tickRing: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#DCFCE7', alignItems: 'center', justifyContent: 'center' },
  tickCircle: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center' },
  matchBtns: { flexDirection: 'row', gap: 10, marginTop: 22, alignSelf: 'stretch' },
  matchBtn: { flex: 1, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  matchBtnLight: { backgroundColor: C.field },
  matchBtnDark: { backgroundColor: COLORS.primary },
  matchBtnText: { fontSize: 15, fontWeight: '700' },

  profileActions: { flexDirection: 'row', gap: 10 },
});