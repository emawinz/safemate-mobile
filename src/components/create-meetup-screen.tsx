import { getCurrentArea } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { C, Cloud, Dots, Sky, shadow } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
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
  danger: C.danger,
  safe: '#166534',
  safeBg: '#DCFCE7',
  warn: '#B45309',
  warnBg: '#FEF3C7',
};

type IconName = keyof typeof Ionicons.glyphMap;
type Activity = { activity_id: number; name: string; icon: string };
type Member = {
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  last_active_at: string | null;
  online: boolean;
  busy: boolean;
  busy_title: string | null;
  busy_at: string | null;
};
export type Place = { id: string; name: string; address: string; lat: number; lng: number; safe: boolean; km?: number | null };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MAX_DAYS_AHEAD = 90; // meetups can be planned up to 3 months ahead
const ACTIVITY_MAX = 40;

// "Active 5m ago" / "Active 2h ago" / "Active 3d ago"
const lastSeen = (iso: string | null) => {
  if (!iso) return 'Offline';
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

// ---------- Scroll wheel (hour / minute / AM-PM), no extra library ----------
const ITEM_H = 32; // height of one row
const VISIBLE = 5; // rows shown (selected one in the middle)
const pad2 = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 12 }, (_, i) => pad2(i + 1)); // 01..12
const MINUTES = Array.from({ length: 60 }, (_, i) => pad2(i)); // 00 ... 59
const AMPM = ['AM', 'PM'];

function Wheel({
  items,
  index,
  onChange,
  width,
  parse,
}: {
  items: string[];
  index: number;
  onChange: (i: number) => void;
  width: number;
  parse?: (typed: number) => number | null; // typed number -> row index (null = not allowed)
}) {
  const ref = useRef<ScrollView>(null);
  const [live, setLive] = useState(index); // row under the highlight while scrolling
  const [editing, setEditing] = useState(false); // typing a number in the middle row
  const [typed, setTyped] = useState('');
  const internal = useRef(index); // last value chosen by scrolling (so we don't jump back)
  const clamp = (i: number) => Math.min(items.length - 1, Math.max(0, i));

  // Value changed from outside (e.g. popup opened): move the wheel there
  useEffect(() => {
    setLive(index);
    if (index !== internal.current) {
      internal.current = index;
      ref.current?.scrollTo({ y: index * ITEM_H, animated: false });
    }
  }, [index]);

  // Save the typed number and move the wheel to it
  const commit = () => {
    setEditing(false);
    const n = parseInt(typed, 10);
    const i = Number.isNaN(n) || !parse ? null : parse(n);
    if (i === null) return; // not a valid number: keep the old value
    ref.current?.scrollTo({ y: i * ITEM_H, animated: true });
    setLive(i);
    internal.current = i;
    onChange(i);
  };

  const settle = (y: number) => {
    const i = clamp(Math.round(y / ITEM_H));
    setLive(i);
    internal.current = i;
    if (i !== index) onChange(i);
  };

  return (
    <View style={{ height: ITEM_H * VISIBLE, width }}>
      <ScrollView
        ref={ref}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        snapToInterval={ITEM_H}
        decelerationRate="fast"
        contentContainerStyle={{ paddingVertical: ITEM_H * Math.floor(VISIBLE / 2) }}
        onLayout={() => ref.current?.scrollTo({ y: index * ITEM_H, animated: false })}
        onScroll={(e) => {
          const i = clamp(Math.round(e.nativeEvent.contentOffset.y / ITEM_H));
          if (i !== live) setLive(i);
        }}
        scrollEventThrottle={16}
        onScrollEndDrag={(e) => settle(e.nativeEvent.contentOffset.y)}
        onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.y)}
      >
        {items.map((t, i) => {
          const away = Math.abs(i - live);
          return (
            <Pressable
              key={t}
              style={{ height: ITEM_H, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => {
                // Tap the middle (chosen) number to type it
                if (i === live && parse) {
                  setTyped(t);
                  setEditing(true);
                  return;
                }
                ref.current?.scrollTo({ y: i * ITEM_H, animated: true });
                setLive(i);
                internal.current = i;
                onChange(i);
              }}
            >
              <Text
                style={[
                  styles.wheelText,
                  away === 0 && styles.wheelTextActive,
                  away === 1 && { opacity: 0.55 },
                  away >= 2 && { opacity: 0.25 },
                ]}
              >
                {t}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Typing box, shown on top of the middle row */}
      {editing && (
        <TextInput
          style={[styles.wheelInput, { top: ITEM_H * Math.floor(VISIBLE / 2) }]}
          value={typed}
          onChangeText={(v) => setTyped(v.replace(/[^0-9]/g, '').slice(0, 2))}
          keyboardType="number-pad"
          maxLength={2}
          autoFocus
          selectTextOnFocus
          onSubmitEditing={commit}
          onBlur={commit}
        />
      )}
    </View>
  );
}

const formatDate = (d: Date) => `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
const formatTime = (d: Date) => {
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${String(h % 12 || 12).padStart(2, '0')}:${m} ${h < 12 ? 'AM' : 'PM'}`;
};

export default function CreateMeetupScreen({
  onClose,
  onCreated,
  initialPlace = null,
}: {
  onClose: () => void;
  onCreated?: () => void;
  initialPlace?: Place | null; // e.g. opened from Explore Places
}) {
  const insets = useSafeAreaInsets();

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return d;
  });
  const [picker, setPicker] = useState<'date' | 'time' | null>(null);

  const [activities, setActivities] = useState<Activity[]>([]);
  const [activity, setActivity] = useState(''); // typed by the user, with suggestions
  const [activityFocus, setActivityFocus] = useState(false);
  // Scroll wheel values while the time popup is open (index of each column)
  const [wHour, setWHour] = useState(8); // 0 = 01 ... 11 = 12
  const [wMin, setWMin] = useState(0); // 0 = 00 ... 59 = 59
  const [wPm, setWPm] = useState(0); // 0 = AM, 1 = PM
  const [kb, setKb] = useState(0); // keyboard height, so the time sheet stays above it
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, (e) => setKb(e.endCoordinates.height));
    const s2 = Keyboard.addListener(hideEvt, () => setKb(0));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);
  const [calMonth, setCalMonth] = useState(() => new Date(date.getFullYear(), date.getMonth(), 1));
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);

  const [query, setQuery] = useState(initialPlace?.name ?? '');
  const [results, setResults] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [place, setPlace] = useState<Place | null>(initialPlace);

  const [members, setMembers] = useState<Member[]>([]);
  const [invited, setInvited] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);

  const [summary, setSummary] = useState('');
  const [closeMins, setCloseMins] = useState(30); // joining closes this many minutes before
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // ---------- Load activity types ----------
  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from('activity_types')
        .select('activity_id, name, icon')
        .eq('is_active', true)
        .order('activity_id');
      if (error) console.log('Activity types error:', error);
      setActivities((data ?? []) as Activity[]);
      setLoading(false);
    })();
  }, []);

  // ---------- My location (to search places near me) ----------
  useEffect(() => {
    (async () => {
      try {
        const loc = await getCurrentArea();
        setHere({ lat: loc.latitude, lng: loc.longitude });
      } catch {
        // no location: Google still searches all of Malaysia
      }
    })();
  }, []);

  // ---------- Travel matches + who is free at the chosen time ----------
  // Runs again every time the date/time changes
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      setChecking(true);
      const { data, error } = await supabase.rpc('get_meetup_availability', { p_meetup_at: date.toISOString() });
      if (cancelled) return;
      setChecking(false);
      if (error) {
        console.log('Availability error:', error);
        return;
      }
      const list = (data ?? []) as Member[];
      setMembers(list);
      // Remove anyone who is busy at the new time
      const busyIds = new Set(list.filter((m) => m.busy).map((m) => m.user_id));
      setInvited((prev) => prev.filter((id) => !busyIds.has(id)));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [date.getTime()]);

  // ---------- Search places (Google, through our Edge Function), waits until user stops typing ----------
  useEffect(() => {
    if (place || query.trim().length < 3) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      const { data, error } = await supabase.functions.invoke('places', {
        body: { query: query.trim(), lat: here?.lat ?? null, lng: here?.lng ?? null },
      });
      if (cancelled) return;
      if (error || data?.error) {
        console.log('Place search error:', error ?? data?.error);
        setResults([]);
      } else {
        setResults(((data?.places ?? []) as any[]).map((p) => ({
          id: `g:${p.id}`,
          name: p.name,
          address: p.address,
          lat: p.lat,
          lng: p.lng,
          safe: !!p.safe,
          km: typeof p.km === 'number' ? p.km : null,
        })));
      }
      setSearching(false);
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, place, here]);

  // ---------- Date / time (no extra library) ----------
  // Calendar: one month at a time (no scrolling)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const lastDay = new Date(today);
  lastDay.setDate(lastDay.getDate() + MAX_DAYS_AHEAD);

  const calDays: (Date | null)[] = (() => {
    const first = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
    const count = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
    const cells: (Date | null)[] = Array(first.getDay()).fill(null);
    for (let i = 1; i <= count; i++) cells.push(new Date(calMonth.getFullYear(), calMonth.getMonth(), i));
    while (cells.length % 7) cells.push(null);
    return cells;
  })();

  const canPrev = calMonth > new Date(today.getFullYear(), today.getMonth(), 1);
  const canNext = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 1) <= lastDay;
  const moveMonth = (n: number) => setCalMonth(new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1));

  const pickDay = (day: Date) => {
    const d = new Date(date);
    d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    setDate(d);
  };

  const isPM = date.getHours() >= 12;
  const hour12 = date.getHours() % 12 || 12;

  const setTime = (h12: number, minute: number, pm: boolean) => {
    const d = new Date(date);
    d.setHours((h12 % 12) + (pm ? 12 : 0), minute, 0, 0);
    setDate(d);
  };

  // Open the time popup with the wheels on the current time
  const openTime = () => {
    setWHour(hour12 - 1);
    setWMin(date.getMinutes());
    setWPm(isPM ? 1 : 0);
    setPicker('time');
  };

  // Save the time chosen on the wheels
  const applyTime = () => {
    setTime(wHour + 1, wMin, wPm === 1);
    setPicker(null);
  };

  const wheelPreview = `${HOURS[wHour]}:${MINUTES[wMin]} ${AMPM[wPm]}`;

  // ---------- Activity suggestions (from activity_types) ----------
  const typed = activity.trim().toLowerCase();
  const suggestions =
    typed.length === 0
      ? activities.slice(0, 6)
      : activities
          .filter((a) => a.name.toLowerCase().includes(typed) || a.name.toLowerCase().split(' ').some((w) => w.startsWith(typed)))
          .sort((a, b) => Number(b.name.toLowerCase().startsWith(typed)) - Number(a.name.toLowerCase().startsWith(typed)))
          .slice(0, 5);
  const exactMatch = activities.some((a) => a.name.toLowerCase() === typed);

  // ---------- Members ----------
  const available = members.filter((m) => !m.busy);
  const busyCount = members.length - available.length;
  const onlineCount = available.filter((m) => m.online).length;

  const toggleMember = (m: Member) => {
    if (m.busy) {
      const at = m.busy_at ? new Date(m.busy_at) : null;
      Alert.alert(
        `${m.username ?? 'This traveller'} is busy`,
        `Already going to "${m.busy_title ?? 'another meetup'}"${at ? ` on ${formatDate(at)} at ${formatTime(at)}` : ''}. Try a different time.`,
      );
      return;
    }
    setInvited((prev) => (prev.includes(m.user_id) ? prev.filter((x) => x !== m.user_id) : [...prev, m.user_id]));
  };

  const allSelected = available.length > 0 && invited.length === available.length;
  const toggleAll = () => setInvited(allSelected ? [] : available.map((m) => m.user_id));

  // ---------- Create ----------
  const create = async () => {
    setError('');
    if (title.trim().length < 3) return setError('Please enter a meetup title.');
    const act = activity.trim();
    if (act.length < 3) return setError('Please type an activity (e.g. Hiking, Cafe Hunting).');
    if (date <= new Date()) return setError('Meetup time must be in the future.');
    const closesAt = new Date(date.getTime() - closeMins * 60000);
    if (closesAt.getTime() <= Date.now() + 5 * 60000)
      return setError('Meetup is too soon. Joining would close in less than 5 minutes. Pick a later time or a shorter cut-off.');
    if (!checking && members.length === 0)
      return setError('You need at least one travel buddy first. Find a match, then create a meetup.');
    if (!place) return setError('Please choose a location.');
    if (!place.safe) return setError('Please choose a public place like a park, mall, cafe or museum.');

    setSaving(true);
    const { error } = await supabase.rpc('create_group_meetup', {
      p_title: title.trim(),
      p_activity: act,
      p_meetup_at: date.toISOString(),
      p_place_name: place.name,
      p_place_address: place.address,
      p_latitude: place.lat,
      p_longitude: place.lng,
      p_summary: summary.trim(),
      p_members: invited,
      p_join_close_minutes: closeMins,
    });
    setSaving(false);

    if (error) {
      console.log('Create meetup error:', error);
      setError(error.message);
      return;
    }

    Alert.alert(
      'Meetup created',
      invited.length > 0
        ? 'Your travel matches have been invited. Your other travel buddies can also find it in Open Meetups.'
        : 'Your travel buddies can now find and join it in Open Meetups.',
      [
      {
        text: 'OK',
        onPress: () => {
          onCreated?.();
          onClose();
        },
      },
      ],
    );
  };

  // ---------- Small pieces ----------
  const Label = ({ text, right }: { text: string; right?: React.ReactNode }) => (
    <View style={styles.labelRow}>
      <Text style={styles.label}>{text}</Text>
      {right}
    </View>
  );

  const Avatar = ({ m, active }: { m: Member; active: boolean }) => (
    <View style={[styles.avatarRing, active && { borderColor: COLORS.primary }, m.busy && { opacity: 0.4 }]}>
      {m.profile_photo ? (
        <Image source={{ uri: m.profile_photo }} style={styles.avatar} />
      ) : (
        <View
          style={[styles.avatar, { backgroundColor: COLORS.border, alignItems: 'center', justifyContent: 'center' }]}
        >
          <Ionicons name="person" size={22} color={COLORS.muted} />
        </View>
      )}
      {active ? (
        <View style={styles.avatarCheck}>
          <Ionicons name="checkmark" size={11} color="#FFFFFF" />
        </View>
      ) : m.online && !m.busy ? (
        <View style={styles.onlineDot} />
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* ---------- Header ---------- */}
      <Sky style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Cloud top={insets.top + 4} size={40} />
        <Pressable onPress={onClose} hitSlop={10} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Create Group Meetup</Text>
          <Text style={styles.headerSub}>Plan a safe trip with your travel buddies</Text>
        </View>
      </Sky>

      {loading ? (
        <View style={styles.center}>
          <Dots />
        </View>
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
            {/* Title */}
            <Label text="Meetup Title" />
            <TextInput
              style={styles.input}
              placeholder="Weekend Hiking Trip"
              placeholderTextColor={COLORS.muted}
              value={title}
              onChangeText={setTitle}
              maxLength={60}
            />

            {/* Date + Time */}
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Label text="Date" />
                <Pressable style={styles.pickerBox} onPress={() => {
                    setCalMonth(new Date(date.getFullYear(), date.getMonth(), 1));
                    setPicker('date');
                  }}>
                  <Text style={styles.pickerText}>{formatDate(date)}</Text>
                  <Ionicons name="calendar-outline" size={18} color={COLORS.muted} />
                </Pressable>
              </View>
              <View style={{ flex: 1 }}>
                <Label text="Time" />
                <Pressable style={styles.pickerBox} onPress={openTime}>
                  <Text style={styles.pickerText}>{formatTime(date)}</Text>
                  <Ionicons name="time-outline" size={18} color={COLORS.muted} />
                </Pressable>
              </View>
            </View>

            {/* Join cut-off */}
            <Label text="Joining Closes" />
            <View style={styles.chipRow}>
              {[15, 30, 60].map((m) => {
                const active = closeMins === m;
                return (
                  <Pressable
                    key={m}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setCloseMins(m)}
                  >
                    <Ionicons name="hourglass-outline" size={15} color={active ? COLORS.primary : COLORS.muted} />
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {m === 60 ? '1 hour' : `${m} min`} before
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.cutoffHint}>
              People can join until {formatTime(new Date(date.getTime() - closeMins * 60000))}. If nobody joins by
              then, the meetup is cancelled automatically.
            </Text>

            {/* Activity: type it, with suggestions */}
            <Label text="Activity" />
            <View style={styles.searchBox}>
              <Ionicons name="sparkles-outline" size={18} color={COLORS.muted} />
              <TextInput
                style={styles.searchInput}
                placeholder="e.g. Hiking, Concert, Cafe Hunting"
                placeholderTextColor={COLORS.muted}
                value={activity}
                onChangeText={(t) => setActivity(t.slice(0, ACTIVITY_MAX))}
                onFocus={() => setActivityFocus(true)}
                onBlur={() => setTimeout(() => setActivityFocus(false), 150)}
              />
              {activity ? (
                <Pressable onPress={() => setActivity('')} hitSlop={8}>
                  <Ionicons name="close-circle" size={18} color={COLORS.muted} />
                </Pressable>
              ) : null}
            </View>
            {activityFocus && !exactMatch && (suggestions.length > 0 || typed.length >= 3) && (
              <View style={styles.suggestBox}>
                {suggestions.map((a) => (
                  <Pressable
                    key={a.activity_id}
                    style={({ pressed }) => [styles.suggestRow, pressed && { backgroundColor: '#F6F3FF' }]}
                    onPress={() => {
                      setActivity(a.name);
                      setActivityFocus(false);
                    }}
                  >
                    <Ionicons
                      name={(a.icon in Ionicons.glyphMap ? a.icon : 'compass-outline') as IconName}
                      size={16}
                      color={COLORS.primary}
                    />
                    <Text style={styles.suggestText}>{a.name}</Text>
                  </Pressable>
                ))}
                {typed.length >= 3 && (
                  <Pressable
                    style={({ pressed }) => [styles.suggestRow, pressed && { backgroundColor: '#F6F3FF' }]}
                    onPress={() => setActivityFocus(false)}
                  >
                    <Ionicons name="add-circle-outline" size={16} color={COLORS.muted} />
                    <Text style={[styles.suggestText, { color: COLORS.muted }]}>Use "{activity.trim()}"</Text>
                  </Pressable>
                )}
              </View>
            )}

            {/* Safe location */}
            <Label text="Safe Location" />
            <View style={styles.box}>
              <View style={styles.searchRow}>
                <Ionicons name="search" size={18} color={COLORS.muted} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search places (Google)..."
                  placeholderTextColor={COLORS.muted}
                  value={query}
                  onChangeText={(v) => {
                    setQuery(v);
                    setPlace(null);
                  }}
                />
                {searching && <ActivityIndicator size="small" color={COLORS.primary} />}
              </View>

              {!place &&
                results.map((r) => (
                  <Pressable
                    key={r.id}
                    style={({ pressed }) => [styles.resultRow, pressed && { backgroundColor: '#F6F3FF' }]}
                    onPress={() => {
                      setPlace(r);
                      setQuery(r.name);
                      setResults([]);
                    }}
                  >
                    <Ionicons name="location-outline" size={18} color={COLORS.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.resultName} numberOfLines={1}>
                        {r.name}
                      </Text>
                      <Text style={styles.resultAddr} numberOfLines={1}>
                        {r.address}
                      </Text>
                    </View>
                    {typeof r.km === 'number' && (
                      <Text style={styles.resultKm}>{r.km < 1 ? `${Math.round(r.km * 1000)} m` : `${r.km} km`}</Text>
                    )}
                  </Pressable>
                ))}

              {place && (
                <View style={styles.placeCard}>
                  <View style={styles.placeIcon}>
                    <Ionicons name="location" size={26} color={COLORS.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.placeName} numberOfLines={1}>
                      {place.name}
                    </Text>
                    <View style={styles.addrRow}>
                      <Ionicons name="location-outline" size={12} color={COLORS.muted} />
                      <Text style={styles.resultAddr} numberOfLines={1}>
                        {place.address}
                      </Text>
                    </View>
                    <View style={[styles.safePill, { backgroundColor: place.safe ? COLORS.safeBg : COLORS.warnBg }]}>
                      <Ionicons
                        name={place.safe ? 'shield-checkmark' : 'warning'}
                        size={12}
                        color={place.safe ? COLORS.safe : COLORS.warn}
                      />
                      <Text style={[styles.safeText, { color: place.safe ? COLORS.safe : COLORS.warn }]}>
                        {place.safe ? 'Safe Public Place' : 'Not a public place'}
                      </Text>
                    </View>
                  </View>
                </View>
              )}
            </View>

            {/* Invite members */}
            <Label
              text="Invite Members (optional)"
              right={
                available.length > 0 ? (
                  <Pressable onPress={toggleAll} hitSlop={8}>
                    <Text style={styles.addAll}>{allSelected ? 'Clear' : 'Add All'}</Text>
                  </Pressable>
                ) : null
              }
            />
            <Text style={styles.inviteHint}>
              Invited buddies get a notification. Your other travel buddies can still find it in Open Meetups.
            </Text>
            <View style={styles.box}>
              {members.length === 0 ? (
                <Text style={[styles.resultAddr, { padding: 14 }]}>
                  {checking
                    ? 'Checking who is free...'
                    : "You don't have any travel buddies yet. Find a match first, then create a meetup."}
                </Text>
              ) : (
                <>
                  {/* Availability summary for the chosen time */}
                  <View style={styles.availRow}>
                    <Ionicons name="time-outline" size={14} color={COLORS.muted} />
                    <Text style={styles.availText} numberOfLines={1}>
                      {formatDate(date)}, {formatTime(date)}
                    </Text>
                    {checking ? (
                      <ActivityIndicator size="small" color={COLORS.primary} />
                    ) : (
                      <View style={styles.availPills}>
                        <Text style={[styles.availPill, { color: COLORS.safe, backgroundColor: COLORS.safeBg }]}>
                          {available.length} free
                        </Text>
                        {busyCount > 0 && (
                          <Text style={[styles.availPill, { color: COLORS.muted, backgroundColor: COLORS.bg }]}>
                            {busyCount} busy
                          </Text>
                        )}
                      </View>
                    )}
                  </View>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ padding: 12, gap: 14 }}
                  >
                    {members.map((m) => {
                      const active = invited.includes(m.user_id);
                      return (
                        <Pressable
                          key={m.user_id}
                          style={{ alignItems: 'center', width: 64 }}
                          onPress={() => toggleMember(m)}
                        >
                          <Avatar m={m} active={active} />
                          <Text
                            style={[
                              styles.memberName,
                              active && { color: COLORS.text, fontWeight: '700' },
                              m.busy && { color: COLORS.border },
                            ]}
                            numberOfLines={1}
                          >
                            {m.username ?? 'Traveller'}
                          </Text>
                          <Text
                            style={[
                              styles.memberStatus,
                              m.busy ? { color: COLORS.warn } : m.online ? { color: COLORS.safe } : null,
                            ]}
                            numberOfLines={1}
                          >
                            {m.busy ? 'Busy' : m.online ? 'Online' : lastSeen(m.last_active_at)}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>

                  {onlineCount > 0 && (
                    <Text style={styles.availHint}>
                      {onlineCount} {onlineCount === 1 ? 'match is' : 'matches are'} online now
                    </Text>
                  )}
                </>
              )}
            </View>

            {/* Summary */}
            <Label text="Meetup Summary" />
            <TextInput
              style={[styles.input, { height: 100, textAlignVertical: 'top', paddingTop: 12 }]}
              placeholder="Join us for a morning hike. We will meet at the main entrance."
              placeholderTextColor={COLORS.muted}
              value={summary}
              onChangeText={setSummary}
              multiline
              maxLength={300}
            />

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={18} color={COLORS.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          {/* ---------- Bottom button ---------- */}
          <View style={styles.bottomBar}>
            <Pressable
              style={({ pressed }) => [styles.createBtn, (pressed || saving) && { opacity: 0.85 }]}
              onPress={create}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.createText}>Create Group Meetup</Text>
              )}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      )}

      {/* ---------- Date / time picker ---------- */}
      <Modal visible={!!picker} transparent animationType="fade" onRequestClose={() => setPicker(null)}>
        <Pressable style={[styles.dialogOverlay, { paddingBottom: kb > 0 ? kb + 16 : 0 }]} onPress={() => setPicker(null)}>
          <Pressable style={styles.dialog} onPress={() => {}}>

            {/* Title row: icon + title + what is chosen now + close */}
            <View style={styles.sheetTop}>
              <View style={styles.sheetIcon}>
                <Ionicons name={picker === 'date' ? 'calendar' : 'time'} size={18} color={C.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetTitle}>{picker === 'date' ? 'Choose date' : 'Choose time'}</Text>
                <Text style={styles.sheetSub}>
                  {picker === 'date' ? formatDate(date) : `${formatDate(date)} · ${wheelPreview}`}
                </Text>
              </View>
              <Pressable onPress={() => setPicker(null)} hitSlop={10} style={styles.sheetClose}>
                <Ionicons name="close" size={18} color={COLORS.text} />
              </Pressable>
            </View>

            {picker === 'date' && (
              <>
                <View style={styles.calCard}>
                  <View style={styles.calHead}>
                    <Pressable
                      onPress={() => canPrev && moveMonth(-1)}
                      hitSlop={10}
                      style={[styles.calNav, { opacity: canPrev ? 1 : 0.3 }]}
                    >
                      <Ionicons name="chevron-back" size={18} color={COLORS.text} />
                    </Pressable>
                    <Text style={styles.calMonth}>
                      {MONTHS[calMonth.getMonth()]} {calMonth.getFullYear()}
                    </Text>
                    <Pressable
                      onPress={() => canNext && moveMonth(1)}
                      hitSlop={10}
                      style={[styles.calNav, { opacity: canNext ? 1 : 0.3 }]}
                    >
                      <Ionicons name="chevron-forward" size={18} color={COLORS.text} />
                    </Pressable>
                  </View>
                  <View style={styles.calGrid}>
                    {WEEK.map((w, i) => (
                      <Text key={`w${i}`} style={styles.calWeek}>
                        {w}
                      </Text>
                    ))}
                    {calDays.map((d, i) => {
                      if (!d) return <View key={`e${i}`} style={styles.calCell} />;
                      const disabled = d < today || d > lastDay;
                      const active = d.toDateString() === date.toDateString();
                      const isToday = d.toDateString() === today.toDateString();
                      return (
                        <Pressable key={d.toDateString()} style={styles.calCell} disabled={disabled} onPress={() => pickDay(d)}>
                          <View style={[styles.calDay, isToday && styles.calToday, active && styles.calActive]}>
                            <Text style={[styles.calNum, disabled && { color: C.faint }, active && { color: '#FFFFFF' }]}>
                              {d.getDate()}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
                <Pressable style={styles.timeSave} onPress={() => setPicker(null)}>
                  <Text style={styles.timeSaveText}>Done</Text>
                </Pressable>
              </>
            )}

            {picker === 'time' && (
              <>
                {/* Big preview of the chosen time */}
                <Text style={styles.wheelPreview}>{wheelPreview}</Text>

                {/* Scroll wheels: hour : minute  AM/PM */}
                <View style={styles.wheelCard}>
                  <View pointerEvents="none" style={styles.wheelBand} />
                  <Wheel items={HOURS} index={wHour} onChange={setWHour} width={52} parse={(n) => (n >= 1 && n <= 12 ? n - 1 : null)} />
                  <Text style={styles.wheelColon}>:</Text>
                  <Wheel items={MINUTES} index={wMin} onChange={setWMin} width={52} parse={(n) => (n >= 0 && n <= 59 ? n : null)} />
                  <View style={{ width: 6 }} />
                  <Wheel items={AMPM} index={wPm} onChange={setWPm} width={52} />
                </View>
                <Text style={styles.wheelHint}>Scroll, or tap the middle number to type it</Text>

                <Pressable style={styles.timeSave} onPress={applyTime}>
                  <Text style={styles.timeSaveText}>Set time</Text>
                </Pressable>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 20,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFFCC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 12, color: COLORS.muted, fontWeight: '600', marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    marginBottom: 8,
  },
  label: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  input: {
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: COLORS.text,
  },
  pickerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  pickerText: { fontSize: 15, color: COLORS.text },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cutoffHint: { fontSize: 12, color: COLORS.muted, marginTop: 8, lineHeight: 17 },
  inviteHint: { fontSize: 12, color: COLORS.muted, marginTop: -2, marginBottom: 8, lineHeight: 17 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipActive: { backgroundColor: COLORS.primaryLight, borderColor: COLORS.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  chipTextActive: { color: COLORS.primary, fontWeight: '700' },

  box: {
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 20,
    overflow: 'hidden',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    backgroundColor: '#F6F3FF',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  searchInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: COLORS.text },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  resultName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  resultAddr: { fontSize: 12, color: COLORS.muted, flexShrink: 1 },
  resultKm: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  placeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  placeIcon: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
  safePill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginTop: 6,
  },
  safeText: { fontSize: 11, fontWeight: '700' },

  addAll: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  avatarRing: { width: 54, height: 54, borderRadius: 27, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  avatarCheck: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: COLORS.primary,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberName: { fontSize: 12, color: COLORS.muted, marginTop: 4 },
  memberStatus: { fontSize: 10, color: COLORS.muted, fontWeight: '600', marginTop: 1 },
  onlineDot: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#22C55E',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  availRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  availText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.muted },
  availPills: { flexDirection: 'row', gap: 6 },
  availPill: {
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: 'hidden',
  },
  availHint: { fontSize: 12, color: COLORS.safe, fontWeight: '600', paddingHorizontal: 12, paddingBottom: 10 },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEF2F2',
    borderRadius: 14,
    padding: 12,
    marginTop: 16,
  },
  errorText: { flex: 1, fontSize: 13, color: COLORS.danger, fontWeight: '600' },

  bottomBar: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    ...shadow,
  },
  createBtn: { backgroundColor: COLORS.primary, borderRadius: 999, paddingVertical: 17, alignItems: 'center' },
  createText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  // Centered popup (date / time)
  dialogOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'center', paddingHorizontal: 20 },
  dialog: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 18, ...shadow },
  sheetTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  sheetSub: { fontSize: 12, fontWeight: '600', color: COLORS.muted, marginTop: 1 },
  sheetClose: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },

  // ---------- Calendar ----------
  calCard: { marginTop: 16, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 22, padding: 12 },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  calNav: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  calMonth: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWeek: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 11, fontWeight: '700', color: C.faint, paddingBottom: 4 },
  calCell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  calDay: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  calToday: { borderWidth: 1.5, borderColor: C.accent },
  calActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  calNum: { fontSize: 14, fontWeight: '700', color: COLORS.text },

  // ---------- Time ----------
  timeCard: { marginTop: 16, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 22, paddingVertical: 16, alignItems: 'center' },
  clockRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 10 },
  clockCol: { alignItems: 'center' },
  clockBox: {
    width: 64,
    height: 54,
    borderRadius: 16,
    backgroundColor: C.field,
    textAlign: 'center',
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.text,
  },
  clockLabel: { fontSize: 11, color: COLORS.muted, fontWeight: '600', marginTop: 4 },
  clockColon: { fontSize: 26, fontWeight: '800', color: COLORS.text, marginTop: 8 },
  ampm: { flexDirection: 'row', backgroundColor: C.field, borderRadius: 999, padding: 3, marginTop: 14 },
  ampmBtn: { width: 64, height: 30, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  ampmActive: { backgroundColor: COLORS.primary },
  ampmText: { fontSize: 13, fontWeight: '800', color: COLORS.muted },
  timeError: { color: COLORS.danger, fontSize: 13, fontWeight: '600', textAlign: 'center', marginTop: 12 },
  wheelPreview: { textAlign: 'center', fontSize: 21, fontWeight: '800', color: COLORS.primary, marginTop: 8, letterSpacing: 1 },
  wheelCard: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 20,
    overflow: 'hidden',
  },
  wheelBand: {
    position: 'absolute',
    left: 8,
    right: 8,
    top: ITEM_H * Math.floor(VISIBLE / 2),
    height: ITEM_H,
    borderRadius: 12,
    backgroundColor: '#EFE9F7',
  },
  wheelText: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  wheelTextActive: { fontSize: 17, fontWeight: '800', color: COLORS.primary },
  wheelColon: { fontSize: 17, fontWeight: '800', color: COLORS.primary },
  wheelInput: {
    position: 'absolute',
    left: 4,
    right: 4,
    height: ITEM_H,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: C.accent,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.primary,
    paddingVertical: 0,
  },
  wheelHint: { textAlign: 'center', fontSize: 11, color: COLORS.muted, marginTop: 6 },
  timeSave: { marginTop: 14, height: 48, borderRadius: 999, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  timeSaveText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },

  // ---------- Activity ----------
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 16,
  },
  suggestBox: {
    marginTop: 6,
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 16,
    ...shadow,
    overflow: 'hidden',
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  suggestText: { fontSize: 14, fontWeight: '600', color: COLORS.text },

  timeLabel: { fontSize: 13, fontWeight: '700', color: COLORS.muted, marginTop: 10, marginBottom: 8 },
  timeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timeChip: {
    width: 46,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    backgroundColor: COLORS.card,
  },
  timeChipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  timeText: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  timePreview: { textAlign: 'center', marginTop: 16, fontSize: 14, fontWeight: '700', color: COLORS.primary },
});