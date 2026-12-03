import ReportSheet from '@/components/report-sheet';
import TravellerProfile from '@/components/traveller-profile';
import { getCurrentArea } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { C, Dots, PopIn, Sky, shadow } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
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
  warn: '#B45309',
  warnBg: '#FEF3C7',
};

export type ChatUser = { user_id: string; username: string | null; profile_photo: string | null };

type Message = {
  message_id: string;
  sender_id: string;
  receiver_id: string;
  body: string;
  is_read: boolean;
  created_at: string;
  kind?: 'text' | 'location';
  place_name?: string | null;
  place_address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  meetup_id?: string | null; // filled = this message is a meetup request card
};

type PlaceHit = { id: string; name: string; address: string; lat: number; lng: number; km: number | null };

// Open the place in Google Maps (app if installed, otherwise browser)
const openInMaps = (m: Message) => {
  if (m.latitude == null || m.longitude == null) return;
  const q = encodeURIComponent(`${m.latitude},${m.longitude}`);
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() =>
    Alert.alert('Could not open maps'),
  );
};

const formatTime = (iso: string) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

// ---------- Personal meetup (planned inside this 1-to-1 chat) ----------
// One personal meetup between me and this travel match (from get_personal_meetups)
type PMeetup = {
  meetup_id: string;
  meetup_at: string;
  place_name: string;
  place_address: string | null;
  latitude: number;
  longitude: number;
  status: string; // upcoming / cancelled
  creator_id: string;
  my_status: string; // joined / invited / declined
  their_status: string;
};

type EtaRow = {
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  role: string;
  sharing: boolean;
  eta_minutes: number | null;
  distance_km: number | null;
  arrived: boolean;
  method: 'google' | 'estimate' | null;
  updated_at: string | null;
  not_left: boolean; // pressed Share but has not moved closer yet
};

type PlanPlace = { id: string; name: string; address: string; lat: number; lng: number; safe: boolean; km: number | null };

// Same rules as the SQL
const ETA_OPEN_MIN = 120; // ETA sharing opens 2 hours before
const ETA_CLOSE_MIN = 60; // and closes 1 hour after
const ETA_PUSH_MS = 3 * 60 * 1000; // send my ETA every 3 minutes
const ETA_POLL_MS = 60 * 1000; // refresh both ETAs every minute
const JOIN_CLOSE_MIN = 15; // the match must reply 15 min before (propose_personal_meetup)

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEK = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MAX_DAYS_AHEAD = 90; // same as the SQL (3 months)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatWhen = (iso: string) => {
  const d = new Date(iso);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]} · ${formatTime(iso)}`;
};

const timeAgo = (iso: string | null, now: number) => {
  if (!iso) return '';
  const mins = Math.floor((now - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.floor(mins / 60)} h ago`;
};

export default function ChatRoom({ other, onBack }: { other: ChatUser; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false); // ⋯ options
  const [showProfile, setShowProfile] = useState(false);
  const [reporting, setReporting] = useState(false);

  // ---------- Select messages to delete (hold a message) ----------
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deletingMsgs, setDeletingMsgs] = useState(false);
  const picking = picked.size > 0;

  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const removePicked = async (forEveryone: boolean) => {
    const ids = [...picked];
    setDeletingMsgs(true);
    const { error } = await supabase.rpc(forEveryone ? 'unsend_messages' : 'hide_messages', { p_ids: ids });
    setDeletingMsgs(false);
    if (error) {
      Alert.alert('Could not delete', error.message);
      return;
    }
    setMessages((prev) => prev.filter((m) => !picked.has(m.message_id)));
    setPicked(new Set());
  };

  const askDelete = () => {
    const n = picked.size;
    const allMine = messages.filter((m) => picked.has(m.message_id)).every((m) => m.sender_id === me);
    const title = `Delete ${n} ${n === 1 ? 'message' : 'messages'}?`;
    if (allMine) {
      Alert.alert(title, 'Delete for everyone removes it for both of you.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete for me', onPress: () => removePicked(false) },
        { text: 'Delete for everyone', style: 'destructive', onPress: () => removePicked(true) },
      ]);
    } else {
      Alert.alert(title, `It will be removed for you only. ${other.username ?? 'They'} will still see it.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete for me', style: 'destructive', onPress: () => removePicked(false) },
      ]);
    }
  };

  // ---------- Share location ----------
  const [locOpen, setLocOpen] = useState(false);
  const [locQuery, setLocQuery] = useState('');
  const [locResults, setLocResults] = useState<PlaceHit[]>([]);
  const [locSearching, setLocSearching] = useState(false);
  const [locBusy, setLocBusy] = useState(false); // sending or getting GPS
  const [here, setHere] = useState<{ lat: number; lng: number; area: string } | null>(null);
  const [kb, setKb] = useState(0);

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

  // Search Google places (same Edge Function as Create Meetup), waits until typing stops
  useEffect(() => {
    if (!locOpen || locQuery.trim().length < 3) {
      setLocResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLocSearching(true);
      const { data, error } = await supabase.functions.invoke('places', {
        body: { query: locQuery.trim(), lat: here?.lat ?? null, lng: here?.lng ?? null },
      });
      if (cancelled) return;
      setLocSearching(false);
      if (error || data?.error) {
        console.log('Location search error:', error ?? data?.error);
        setLocResults([]);
        return;
      }
      setLocResults(
        ((data?.places ?? []) as any[]).map((p) => ({
          id: String(p.id),
          name: p.name,
          address: p.address,
          lat: p.lat,
          lng: p.lng,
          km: typeof p.km === 'number' ? p.km : null,
        })),
      );
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [locQuery, locOpen, here]);

  const openLocation = async () => {
    setLocQuery('');
    setLocResults([]);
    setLocOpen(true);
    if (!here) {
      try {
        const loc = await getCurrentArea();
        if (loc) setHere({ lat: loc.latitude, lng: loc.longitude, area: loc.area ?? '' });
      } catch {
        // no GPS: search still works, just not sorted by distance
      }
    }
  };

  const sendLocation = async (name: string, address: string, lat: number, lng: number) => {
    setLocBusy(true);
    const { data, error } = await supabase.rpc('send_location', {
      p_to: other.user_id,
      p_name: name,
      p_address: address,
      p_lat: lat,
      p_lng: lng,
    });
    setLocBusy(false);
    if (error) {
      Alert.alert('Location not sent', error.message);
      return;
    }
    setLocOpen(false);
    setMessages((prev) => [data as Message, ...prev]);
  };

  const sendMyLocation = async () => {
    setLocBusy(true);
    try {
      let lat = here?.lat;
      let lng = here?.lng;
      let area = here?.area ?? '';
      if (lat == null || lng == null) {
        const loc = await getCurrentArea();
        if (!loc) throw new Error('No location');
        lat = loc.latitude;
        lng = loc.longitude;
        area = loc.area ?? '';
        setHere({ lat, lng, area });
      }
      await sendLocation('My location', area, lat, lng);
    } catch {
      setLocBusy(false);
      Alert.alert('Location is off', 'Please turn on location to send where you are.');
    }
  };


  // =====================================================================
  // ---------- Personal meetup: plan, accept / decline, ETA, rating ----------
  // =====================================================================
  const [pmeetups, setPmeetups] = useState<Record<string, PMeetup>>({});
  const [pmLoaded, setPmLoaded] = useState(false);
  const [toRate, setToRate] = useState<Set<string>>(new Set());
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  // All personal meetups between me and this match (to draw each card)
  const loadPMeetups = async () => {
    const { data, error } = await supabase.rpc('get_personal_meetups', { p_other: other.user_id });
    if (error) {
      console.log('Personal meetups error:', error);
      return;
    }
    const map: Record<string, PMeetup> = {};
    ((data ?? []) as PMeetup[]).forEach((p) => (map[p.meetup_id] = p));
    setPmeetups(map);
    setPmLoaded(true);
  };

  // Meetups with this match that I can still rate
  const loadToRate = async () => {
    const { data, error } = await supabase.rpc('get_meetups_to_rate');
    if (error) {
      console.log('Meetups to rate error:', error);
      return;
    }
    const rows = (data ?? []) as { meetup_id: string; user_id: string }[];
    setToRate(new Set(rows.filter((r) => r.user_id === other.user_id).map((r) => r.meetup_id)));
  };

  // Every 30 seconds: update the clock and the cards (to see the other person accept / decline)
  useEffect(() => {
    const t = setInterval(() => {
      setNow(Date.now());
      loadPMeetups();
      loadToRate();
    }, 30000);
    return () => clearInterval(t);
  }, [other.user_id]);

  // Accept / decline: reuses the group meetup invite function
  const respondMeetup = async (id: string, join: boolean) => {
    setCardBusy(id);
    const { error } = await supabase.rpc('respond_group_invite', { p_meetup: id, p_join: join });
    setCardBusy(null);
    if (error) {
      Alert.alert('Something went wrong', error.message);
      return;
    }
    loadPMeetups();
  };

  const askDecline = (id: string) =>
    Alert.alert('Decline this meetup?', `${other.username ?? 'Your match'} will see that you declined.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => respondMeetup(id, false) },
    ]);

  // Host cancels / match can't make it anymore
  const cancelPMeetup = (id: string, iAmHost: boolean) =>
    Alert.alert(
      iAmHost ? 'Cancel this meetup?' : "Can't make it?",
      `${other.username ?? 'Your match'} will be told.`,
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: iAmHost ? 'Cancel meetup' : 'Leave meetup',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.rpc(iAmHost ? 'cancel_group_meetup' : 'leave_group_meetup', {
              p_meetup: id,
            });
            if (error) {
              Alert.alert('Something went wrong', error.message);
              return;
            }
            loadPMeetups();
          },
        },
      ],
    );

  // ---------- Plan a meetup popup ----------
  const [planOpen, setPlanOpen] = useState(false);
  const [planAt, setPlanAt] = useState(() => new Date());
  const [planPicker, setPlanPicker] = useState<'date' | 'time' | null>(null); // which picker is showing
  const [calMonth, setCalMonth] = useState(() => new Date());
  const [hourText, setHourText] = useState('');
  const [minText, setMinText] = useState('');
  const [timePm, setTimePm] = useState(false);
  const [timeError, setTimeError] = useState('');
  const [planQuery, setPlanQuery] = useState('');
  const [planResults, setPlanResults] = useState<PlanPlace[]>([]);
  const [planSearching, setPlanSearching] = useState(false);
  const [planPlace, setPlanPlace] = useState<PlanPlace | null>(null);
  const [planError, setPlanError] = useState('');
  const [planBusy, setPlanBusy] = useState(false);

  const openPlan = async () => {
    // Default time: 2 hours from now, on the hour
    const d = new Date(Date.now() + 2 * 3600000);
    d.setMinutes(0, 0, 0);
    setPlanAt(d);
    setCalMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    setPlanPicker(null);
    setPlanQuery('');
    setPlanResults([]);
    setPlanPlace(null);
    setPlanError('');
    setPlanOpen(true);
    if (!here) {
      try {
        const loc = await getCurrentArea();
        if (loc) setHere({ lat: loc.latitude, lng: loc.longitude, area: loc.area ?? '' });
      } catch {
        // no GPS: search still works
      }
    }
  };

  // ----- Calendar (one month at a time, same as Create Meetup) -----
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
    const d = new Date(planAt);
    d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
    setPlanAt(d);
  };

  // ----- Typed time -----
  const openTime = () => {
    setHourText(String(planAt.getHours() % 12 || 12).padStart(2, '0'));
    setMinText(String(planAt.getMinutes()).padStart(2, '0'));
    setTimePm(planAt.getHours() >= 12);
    setTimeError('');
    setPlanPicker('time');
  };

  const applyTime = () => {
    const h = Number(hourText);
    const m = Number(minText);
    if (!hourText || !Number.isInteger(h) || h < 1 || h > 12) return setTimeError('Hour must be 1 to 12.');
    if (minText === '' || !Number.isInteger(m) || m < 0 || m > 59) return setTimeError('Minute must be 00 to 59.');
    const d = new Date(planAt);
    d.setHours((h % 12) + (timePm ? 12 : 0), m, 0, 0);
    setPlanAt(d);
    setPlanPicker(null);
  };

  const formatDay = (d: Date) => `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;

  // Search Google places for the meetup (same Edge Function), waits until typing stops
  useEffect(() => {
    if (!planOpen || planPlace || planQuery.trim().length < 3) {
      setPlanResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setPlanSearching(true);
      const { data, error } = await supabase.functions.invoke('places', {
        body: { query: planQuery.trim(), lat: here?.lat ?? null, lng: here?.lng ?? null },
      });
      if (cancelled) return;
      setPlanSearching(false);
      if (error || data?.error) {
        console.log('Plan place search error:', error ?? data?.error);
        setPlanResults([]);
        return;
      }
      setPlanResults(
        ((data?.places ?? []) as any[]).map((p) => ({
          id: String(p.id),
          name: p.name,
          address: p.address,
          lat: p.lat,
          lng: p.lng,
          safe: !!p.safe,
          km: typeof p.km === 'number' ? p.km : null,
        })),
      );
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [planQuery, planOpen, planPlace, here]);

  const sendPlan = async () => {
    setPlanError('');
    const at = planAt;
    if (at.getTime() < Date.now() + 30 * 60000) return setPlanError('Pick a time at least 30 minutes from now.');
    if (!planPlace) return setPlanError('Please choose a place.');
    if (!planPlace.safe) return setPlanError('Please choose a public place like a mall, cafe, park or museum.');

    setPlanBusy(true);
    const { data, error } = await supabase.rpc('propose_personal_meetup', {
      p_other: other.user_id,
      p_meetup_at: at.toISOString(),
      p_place_name: planPlace.name,
      p_place_address: planPlace.address,
      p_latitude: planPlace.lat,
      p_longitude: planPlace.lng,
    });
    setPlanBusy(false);
    if (error) return setPlanError(error.message);
    setPlanOpen(false);
    setMessages((prev) => [data as Message, ...prev]);
    loadPMeetups();
  };

  // ---------- ETA for the next confirmed meetup ----------
  // Confirmed = both joined, not cancelled, not finished. Pick the soonest one.
  const active =
    Object.values(pmeetups)
      .filter(
        (p) =>
          p.status !== 'cancelled' &&
          p.my_status === 'joined' &&
          p.their_status === 'joined' &&
          now <= new Date(p.meetup_at).getTime() + ETA_CLOSE_MIN * 60000,
      )
      .sort((a, b) => new Date(a.meetup_at).getTime() - new Date(b.meetup_at).getTime())[0] ?? null;
  const activeId = active?.meetup_id ?? null;
  const meetupAt = active ? new Date(active.meetup_at).getTime() : 0;
  const etaOpensAt = meetupAt - ETA_OPEN_MIN * 60000;
  const etaWindow = !!active && now >= etaOpensAt && now <= meetupAt + ETA_CLOSE_MIN * 60000;

  const [etas, setEtas] = useState<EtaRow[]>([]);
  const [etaOpen, setEtaOpen] = useState(true);
  const [etaBusy, setEtaBusy] = useState(false);
  const lastPush = useRef(0);
  const myEta = etas.find((e) => e.user_id === me);
  const mySharing = !!myEta?.sharing;

  const loadEtas = async () => {
    if (!activeId) return;
    const { data, error } = await supabase.rpc('get_meetup_etas', { p_meetup: activeId });
    if (error) {
      console.log('ETA list error:', error);
      return;
    }
    setEtas((data ?? []) as EtaRow[]);
  };

  // refresh both ETAs every minute while sharing is open
  useEffect(() => {
    setEtas([]);
    if (!activeId || !etaWindow) return;
    loadEtas();
    const t = setInterval(loadEtas, ETA_POLL_MS);
    return () => clearInterval(t);
  }, [activeId, etaWindow]);

  // Get my GPS point (asks permission the first time)
  const getMyPoint = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  };

  // Send my ETA: Google travel time through the Edge Function, or a simple estimate
  const pushEta = async (showErrors: boolean) => {
    if (!activeId) return false;
    try {
      const p = await getMyPoint();
      if (!p) {
        if (showErrors) Alert.alert('Location is off', 'Please allow location so your match can see your ETA.');
        return false;
      }
      lastPush.current = Date.now();
      const { data, error } = await supabase.functions.invoke('meetup-eta', {
        body: { meetup_id: activeId, lat: p.lat, lng: p.lng },
      });
      if (!error && data?.error) {
        if (showErrors) Alert.alert('Could not share ETA', data.error);
        return false;
      }
      if (error) {
        const r = await supabase.rpc('share_meetup_eta', { p_meetup: activeId, p_lat: p.lat, p_lng: p.lng });
        if (r.error) {
          if (showErrors) Alert.alert('Could not share ETA', r.error.message);
          return false;
        }
      }
      await loadEtas();
      return true;
    } catch (e) {
      console.log('ETA error:', e);
      if (showErrors) Alert.alert('Could not share ETA', 'Please check your location and internet.');
      return false;
    }
  };

  // keep my ETA fresh every 3 minutes (stops once I arrive)
  useEffect(() => {
    if (!mySharing || !etaWindow || myEta?.arrived) return;
    if (Date.now() - lastPush.current > 60000) pushEta(false);
    const t = setInterval(() => pushEta(false), ETA_PUSH_MS);
    return () => clearInterval(t);
  }, [mySharing, etaWindow, myEta?.arrived, activeId]);

  const startSharing = async () => {
    setEtaBusy(true);
    const ok = await pushEta(true);
    setEtaBusy(false);
    if (ok) setEtaOpen(true);
  };

  const stopSharing = () =>
    Alert.alert('Stop sharing your ETA?', `${other.username ?? 'Your match'} will see "Not sharing" for you.`, [
      { text: 'Keep sharing', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: async () => {
          if (!activeId) return;
          setEtaBusy(true);
          const { error } = await supabase.rpc('stop_meetup_eta', { p_meetup: activeId });
          setEtaBusy(false);
          if (error) {
            Alert.alert('Something went wrong', error.message);
            return;
          }
          loadEtas();
        },
      },
    ]);

  // Same 7 statuses as the group chat
  const etaBadge = (e: EtaRow) => {
    if (!e.sharing) return { text: 'Not sharing', color: COLORS.muted, bg: C.field };
    if (e.arrived) return { text: 'Arrived', color: '#166534', bg: '#DCFCE7' };
    const mins = e.eta_minutes ?? 0;
    const left = Math.round((meetupAt - now) / 60000);
    if (left <= 0) return { text: `Late · ${mins} min`, color: C.danger, bg: C.dangerSoft };
    if (e.not_left) {
      if (mins > left) return { text: 'Not left yet · might be late', color: COLORS.warn, bg: COLORS.warnBg };
      return { text: `Not left yet · ${mins} min`, color: C.skyText, bg: C.skySoft };
    }
    if (mins > left) return { text: `${mins} min · might be late`, color: COLORS.warn, bg: COLORS.warnBg };
    return { text: `${mins} min away`, color: C.accent, bg: C.accentSoft };
  };

  const arrivedCount = etas.filter((e) => e.arrived).length;
  const sharingCount = etas.filter((e) => e.sharing).length;

  // ---------- Rate my match after the meetup ----------
  const [rateFor, setRateFor] = useState<string | null>(null); // meetup_id
  const [stars, setStars] = useState(0);
  const [rateComment, setRateComment] = useState('');
  const [rateBusy, setRateBusy] = useState(false);

  const openRate = (id: string) => {
    setStars(0);
    setRateComment('');
    setRateFor(id);
  };

  const submitRate = async () => {
    if (!rateFor) return;
    if (stars < 1) {
      Alert.alert('Choose stars', 'Tap 1 to 5 stars.');
      return;
    }
    setRateBusy(true);
    const { error } = await supabase.rpc('rate_member', {
      p_meetup: rateFor,
      p_user: other.user_id,
      p_stars: stars,
      p_comment: rateComment.trim() || null,
    });
    setRateBusy(false);
    if (error) {
      Alert.alert('Could not rate', error.message);
      return;
    }
    setRateFor(null);
    loadToRate();
    Alert.alert('Thank you!', 'Your rating helps keep SafeMate safe.');
  };

  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || !active) return;
      setMe(user.id);

      // Load old messages (newest first). Hides messages from before I cleared this chat.
      const { data, error } = await supabase.rpc('get_direct_messages', { p_other: other.user_id });
      if (error) console.log('Load messages error:', error);
      if (!active) return;
      setMessages((data ?? []) as Message[]);
      setLoading(false);
      loadPMeetups();
      loadToRate();

      supabase.rpc('mark_chat_read', { p_other: other.user_id }).then(() => {});

      // Live: new messages sent to me
      channel = supabase
        .channel(`chat-${user.id}-${other.user_id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` },
          (payload) => {
            const msg = payload.new as Message;
            if (msg.sender_id !== other.user_id) return;
            setMessages((prev) => (prev.some((m) => m.message_id === msg.message_id) ? prev : [msg, ...prev]));
            if (msg.meetup_id) loadPMeetups(); // a new meetup request arrived
            supabase.rpc('mark_chat_read', { p_other: other.user_id }).then(() => {});
          }
        )
        .subscribe();
    })();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, [other.user_id]);

  // Android back button: go back to the chat list
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (picked.size > 0) setPicked(new Set());
      else if (showProfile) setShowProfile(false);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, showProfile, picked]);

  // ---------- ⋯ options ----------
  const closeMenuThen = (fn: () => void) => {
    setMenuOpen(false);
    setTimeout(fn, 250);
  };

  // Clear chat: hides the messages for me only (the other person still sees them)
  const clearChat = () =>
    Alert.alert('Clear this chat?', `Messages will be removed for you only. ${other.username ?? 'They'} will still see them.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('clear_chat', { p_key: `dm:${other.user_id}` });
          if (error) {
            Alert.alert('Could not clear chat', error.message);
            return;
          }
          setMessages([]);
        },
      },
    ]);

  const unmatch = () =>
    Alert.alert(
      `Unmatch ${other.username ?? 'this traveller'}?`,
      'They will be removed from your travel matches and you will not be able to chat anymore.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unmatch',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.rpc('unmatch', { p_other: other.user_id });
            if (error) {
              Alert.alert('Something went wrong', error.message);
              return;
            }
            onBack();
          },
        },
      ],
    );

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const { data, error } = await supabase.rpc('send_message', { p_to: other.user_id, p_body: body });
    setSending(false);
    if (error) {
      Alert.alert('Message not sent', error.message);
      return;
    }
    setText('');
    setMessages((prev) => [data as Message, ...prev]);
  };

  const Avatar = ({ size }: { size: number }) =>
    other.profile_photo ? (
      <Image source={{ uri: other.profile_photo }} style={{ width: size, height: size, borderRadius: size / 2 }} />
    ) : (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: COLORS.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="person" size={size * 0.45} color={COLORS.muted} />
      </View>
    );

  if (showProfile) {
    return <TravellerProfile userId={other.user_id} onBack={() => setShowProfile(false)} />;
  }

  // ---------- Meetup request card (inside a chat bubble) ----------
  const renderMeetupCard = (m: Message) => {
    const pm = m.meetup_id ? pmeetups[m.meetup_id] : undefined;
    const name = other.username ?? 'Your match';

    if (!pm) {
      return (
        <View style={styles.mcCard}>
          <View style={styles.mcHead}>
            <Ionicons name="calendar" size={16} color={C.accent} />
            <Text style={styles.mcTitle}>Meetup request</Text>
          </View>
          <Text style={styles.mcPlace}>{m.body.replace('Meetup request: ', '')}</Text>
          <Text style={styles.mcMuted}>{pmLoaded ? 'No longer available' : 'Loading...'}</Text>
        </View>
      );
    }

    const iAmHost = pm.creator_id === me;
    const invitee = iAmHost ? pm.their_status : pm.my_status; // the person who must accept
    const at = new Date(pm.meetup_at).getTime();
    const closesAt = at - JOIN_CLOSE_MIN * 60000;

    // Status of this meetup
    let label = 'Confirmed';
    let tone = { color: '#166534', bg: '#DCFCE7' };
    if (pm.status === 'cancelled') {
      label = 'Cancelled';
      tone = { color: COLORS.muted, bg: C.field };
    } else if (invitee === 'declined') {
      label = iAmHost ? `${name} declined` : 'You declined';
      tone = { color: COLORS.muted, bg: C.field };
    } else if (invitee === 'invited' && now >= closesAt) {
      label = 'Expired · no reply';
      tone = { color: COLORS.muted, bg: C.field };
    } else if (invitee === 'invited') {
      label = iAmHost ? `Waiting for ${name}` : 'Waiting for your reply';
      tone = { color: COLORS.warn, bg: COLORS.warnBg };
    } else if (invitee !== 'joined') {
      label = 'Cancelled';
      tone = { color: COLORS.muted, bg: C.field };
    } else if (now > at + ETA_CLOSE_MIN * 60000) {
      label = 'Done';
      tone = { color: C.accent, bg: C.accentSoft };
    }

    const canAnswer = !iAmHost && invitee === 'invited' && pm.status !== 'cancelled' && now < closesAt;
    const canCancel = pm.status !== 'cancelled' && now < at && (iAmHost ? invitee !== 'declined' : invitee === 'joined');
    const canRate = toRate.has(pm.meetup_id);
    const busy = cardBusy === pm.meetup_id;

    return (
      <View style={styles.mcCard}>
        <View style={styles.mcHead}>
          <Ionicons name="calendar" size={16} color={C.accent} />
          <Text style={styles.mcTitle}>{iAmHost ? 'You planned a meetup' : `${name} planned a meetup`}</Text>
        </View>

        <Pressable style={styles.mcRow} onPress={() => openInMaps({ ...m, latitude: pm.latitude, longitude: pm.longitude })}>
          <Ionicons name="location-outline" size={15} color={COLORS.muted} />
          <Text style={styles.mcPlace} numberOfLines={2}>
            {pm.place_name}
          </Text>
        </Pressable>
        <View style={styles.mcRow}>
          <Ionicons name="time-outline" size={15} color={COLORS.muted} />
          <Text style={styles.mcWhen}>{formatWhen(pm.meetup_at)}</Text>
        </View>

        <View style={[styles.mcPill, { backgroundColor: tone.bg }]}>
          <Text style={[styles.mcPillText, { color: tone.color }]}>{label}</Text>
        </View>

        {canAnswer && (
          <View style={styles.mcBtnRow}>
            <Pressable style={[styles.mcBtn, styles.mcDecline]} onPress={() => askDecline(pm.meetup_id)} disabled={busy}>
              <Text style={[styles.mcBtnText, { color: C.danger }]}>Decline</Text>
            </Pressable>
            <Pressable style={[styles.mcBtn, styles.mcAccept]} onPress={() => respondMeetup(pm.meetup_id, true)} disabled={busy}>
              {busy ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={[styles.mcBtnText, { color: '#FFFFFF' }]}>Accept</Text>
              )}
            </Pressable>
          </View>
        )}

        {canRate && (
          <Pressable style={styles.mcRateBtn} onPress={() => openRate(pm.meetup_id)}>
            <Ionicons name="star" size={14} color="#FFFFFF" />
            <Text style={styles.mcRateText}>Rate {name}</Text>
          </Pressable>
        )}

        {canCancel && !canAnswer && (
          <Pressable onPress={() => cancelPMeetup(pm.meetup_id, iAmHost)} hitSlop={6}>
            <Text style={styles.mcLink}>{iAmHost ? 'Cancel meetup' : "Can't make it"}</Text>
          </Pressable>
        )}
      </View>
    );
  };

  const PhotoAvatar = ({ photo, size }: { photo: string | null; size: number }) =>
    photo ? (
      <Image source={{ uri: photo }} style={{ width: size, height: size, borderRadius: size / 2 }} />
    ) : (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: COLORS.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="person" size={size * 0.45} color={COLORS.muted} />
      </View>
    );

  const Bubble = ({ m }: { m: Message }) => {
    const mine = m.sender_id === me;
    const isPicked = picked.has(m.message_id);
    return (
      <Pressable
        style={[styles.bubbleRow, { justifyContent: mine ? 'flex-end' : 'flex-start' }, isPicked && styles.bubblePicked]}
        onLongPress={() => togglePick(m.message_id)}
        onPress={() => picking && togglePick(m.message_id)}
        delayLongPress={300}
      >
        {picking && (
          <View style={[styles.pickDot, isPicked && styles.pickDotOn, mine && { marginRight: 'auto' }]}>
            {isPicked && <Ionicons name="checkmark" size={13} color="#FFFFFF" />}
          </View>
        )}
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
          {m.meetup_id ? (
            renderMeetupCard(m)
          ) : m.kind === 'location' ? (
            <Pressable
              onPress={() => (picking ? togglePick(m.message_id) : openInMaps(m))}
              onLongPress={() => togglePick(m.message_id)}
              style={styles.locCard}
            >
              <View style={[styles.locPin, mine && { backgroundColor: '#FFFFFF' }]}>
                <Ionicons name="location" size={22} color={C.danger} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.locName} numberOfLines={2}>
                  {m.place_name ?? 'Shared location'}
                </Text>
                {m.place_address ? (
                  <Text style={styles.locAddr} numberOfLines={2}>
                    {m.place_address}
                  </Text>
                ) : null}
                <View style={styles.locBtn}>
                  <Ionicons name="navigate" size={13} color="#FFFFFF" />
                  <Text style={styles.locBtnText}>Open in Maps</Text>
                </View>
              </View>
            </Pressable>
          ) : (
            <Text style={styles.bubbleText}>{m.body}</Text>
          )}
          <View style={styles.metaRow}>
            <Text style={[styles.time, mine && { color: '#7A72C9' }]}>{formatTime(m.created_at)}</Text>
            {mine && (
              <Ionicons name={m.is_read ? 'checkmark-done' : 'checkmark'} size={13} color={C.accent} />
            )}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* ---------- Header ---------- */}
      <Sky style={[styles.header, { paddingTop: insets.top + 10 }]}>
        {picking ? (
          <>
            <Pressable onPress={() => setPicked(new Set())} hitSlop={10} style={styles.backBtn}>
              <Ionicons name="close" size={22} color={COLORS.text} />
            </Pressable>
            <Text style={[styles.headerName, { flex: 1, fontSize: 18 }]}>{picked.size} selected</Text>
            <Pressable onPress={askDelete} hitSlop={10} disabled={deletingMsgs} style={styles.trashBtn}>
              {deletingMsgs ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="trash-outline" size={20} color="#FFFFFF" />}
            </Pressable>
          </>
        ) : (
          <>
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <Avatar size={40} />
        <View style={{ flex: 1 }}>
          <Text style={styles.headerName} numberOfLines={1}>
            {other.username ?? 'Traveller'}
          </Text>
          <Text style={styles.headerSub}>Travel match</Text>
        </View>
        <Pressable onPress={() => setMenuOpen(true)} hitSlop={10} style={styles.moreBtn}>
          <Ionicons name="ellipsis-vertical" size={20} color={COLORS.text} />
        </Pressable>
          </>
        )}
      </Sky>

      {/* ---------- Safety tip ---------- */}
      <View style={styles.safety}>
        <Ionicons name="shield-checkmark-outline" size={15} color={COLORS.warn} />
        <Text style={styles.safetyText}>Meet in public places. Never share your IC or bank details.</Text>
      </View>

      {/* ---------- Confirmed meetup: waiting for ETA to open ---------- */}
      {active && !etaWindow && (
        <View style={styles.etaCard}>
          <View style={styles.etaTop}>
            <View style={styles.etaIcon}>
              <Ionicons name="calendar-outline" size={17} color={C.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.etaTitle}>Meetup confirmed</Text>
              <Text style={styles.etaSub} numberOfLines={1}>
                {active.place_name} · {formatWhen(active.meetup_at)}
              </Text>
              <Text style={styles.etaSub}>ETA sharing opens at {formatTime(new Date(etaOpensAt).toISOString())}</Text>
            </View>
          </View>
        </View>
      )}

      {/* ---------- On the way (ETA) ---------- */}
      {active && etaWindow && (
        <View style={styles.etaCard}>
          <Pressable style={styles.etaTop} onPress={() => setEtaOpen((o) => !o)}>
            <View style={styles.etaIcon}>
              <Ionicons name="car-outline" size={17} color={C.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.etaTitle}>On the way</Text>
              <Text style={styles.etaSub} numberOfLines={1}>
                {active.place_name} · {formatTime(active.meetup_at)}
                {sharingCount > 0 ? ` · ${arrivedCount} arrived` : ''}
              </Text>
            </View>
            {mySharing ? (
              <Pressable style={styles.sharingPill} onPress={stopSharing} disabled={etaBusy} hitSlop={6}>
                <View style={styles.liveDot} />
                <Text style={styles.sharingText}>Sharing</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.sharePill} onPress={startSharing} disabled={etaBusy} hitSlop={6}>
                {etaBusy ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Text style={styles.shareText}>Share my ETA</Text>
                )}
              </Pressable>
            )}
            <Ionicons name={etaOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.muted} />
          </Pressable>

          {etaOpen && (
            <View style={styles.etaList}>
              {etas.map((e) => {
                const b = etaBadge(e);
                return (
                  <View key={e.user_id} style={styles.etaRow}>
                    <PhotoAvatar photo={e.profile_photo} size={30} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.etaName} numberOfLines={1}>
                        {e.user_id === me ? 'You' : e.username ?? 'Traveller'}
                      </Text>
                      {e.sharing && (
                        <Text style={styles.etaMeta} numberOfLines={1}>
                          {e.arrived ? 'At the place' : `${Number(e.distance_km ?? 0).toFixed(1)} km`} ·{' '}
                          {timeAgo(e.updated_at, now)}
                          {e.method === 'estimate' && !e.arrived ? ' · estimate' : ''}
                        </Text>
                      )}
                    </View>
                    <View style={[styles.etaBadge, { backgroundColor: b.bg }]}>
                      <Text style={[styles.etaBadgeText, { color: b.color }]}>{b.text}</Text>
                    </View>
                  </View>
                );
              })}
              <View style={styles.etaNote}>
                <Ionicons name="lock-closed-outline" size={12} color={COLORS.muted} />
                <Text style={styles.etaNoteText}>Only minutes away are shared, never your exact location.</Text>
              </View>
            </View>
          )}
        </View>
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? (
          <View style={styles.center}>
            <Dots />
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.center}>
            <PopIn><Avatar size={72} /></PopIn>
            <Text style={styles.emptyTitle}>Say hello to {other.username ?? 'your match'}</Text>
            <Text style={styles.emptyDesc}>Start planning your trip together.</Text>
          </View>
        ) : (
          <FlatList
            inverted
            data={messages}
            keyExtractor={(m) => m.message_id}
            renderItem={({ item }) => <Bubble m={item} />}
            contentContainerStyle={{ padding: 16, gap: 6 }}
            keyboardShouldPersistTaps="handled"
          />
        )}

        {/* ---------- Input bar ---------- */}
        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Pressable style={styles.attachBtn} onPress={openPlan} hitSlop={6}>
            <Ionicons name="calendar-outline" size={21} color={C.accent} />
          </Pressable>
          <Pressable style={styles.attachBtn} onPress={openLocation} hitSlop={6}>
            <Ionicons name="location-outline" size={22} color={C.accent} />
          </Pressable>
          <TextInput
            style={styles.input}
            placeholder="Type a message..."
            placeholderTextColor={COLORS.muted}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={1000}
          />
          <Pressable
            style={[styles.sendBtn, (!text.trim() || sending) && { opacity: 0.5 }]}
            onPress={send}
            disabled={!text.trim() || sending}
          >
            {sending ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="send" size={18} color="#FFFFFF" />}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* ---------- Share location (center popup) ---------- */}
      <Modal visible={locOpen} transparent animationType="fade" onRequestClose={() => setLocOpen(false)}>
        <Pressable style={[styles.dialogOverlay, { paddingBottom: kb > 0 ? kb + 12 : 0 }]} onPress={() => setLocOpen(false)}>
          <Pressable style={styles.dialog} onPress={() => {}}>
            <View style={styles.dialogTop}>
              <View style={styles.dialogIcon}>
                <Ionicons name="location" size={18} color={C.accent} />
              </View>
              <Text style={styles.dialogTitle}>Share a location</Text>
              <Pressable onPress={() => setLocOpen(false)} hitSlop={10} style={styles.dialogClose}>
                <Ionicons name="close" size={18} color={COLORS.text} />
              </Pressable>
            </View>

            <Pressable
              style={({ pressed }) => [styles.myLocRow, pressed && { opacity: 0.85 }]}
              onPress={sendMyLocation}
              disabled={locBusy}
            >
              <View style={styles.myLocIcon}>
                {locBusy ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Ionicons name="navigate" size={18} color="#FFFFFF" />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.myLocTitle}>Send my current location</Text>
                <Text style={styles.myLocSub} numberOfLines={1}>
                  {here ? `Near ${here.area}` : 'Uses your GPS'}
                </Text>
              </View>
            </Pressable>

            <Text style={styles.orText}>or search a meetup place</Text>
            <View style={styles.locSearch}>
              <Ionicons name="search" size={17} color={COLORS.muted} />
              <TextInput
                style={styles.locInput}
                placeholder="e.g. Mid Valley Megamall"
                placeholderTextColor={C.faint}
                value={locQuery}
                onChangeText={setLocQuery}
                returnKeyType="search"
              />
              {locSearching ? <ActivityIndicator size="small" color={C.accent} /> : null}
            </View>

            <ScrollView style={{ maxHeight: kb > 0 ? 170 : 260 }} keyboardShouldPersistTaps="handled">
              {locResults.map((r) => (
                <Pressable
                  key={r.id}
                  style={({ pressed }) => [styles.resultRow, pressed && { backgroundColor: '#F6F3FF' }]}
                  onPress={() => sendLocation(r.name, r.address, r.lat, r.lng)}
                  disabled={locBusy}
                >
                  <Ionicons name="location-outline" size={18} color={C.accent} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resultName} numberOfLines={1}>{r.name}</Text>
                    <Text style={styles.resultAddr} numberOfLines={1}>{r.address}</Text>
                  </View>
                  {r.km !== null ? (
                    <Text style={styles.resultKm}>{r.km < 1 ? `${Math.round(r.km * 1000)} m` : `${r.km.toFixed(1)} km`}</Text>
                  ) : null}
                  <Ionicons name="send" size={15} color={C.primary} />
                </Pressable>
              ))}
              {!locSearching && locQuery.trim().length >= 3 && locResults.length === 0 ? (
                <Text style={styles.noResult}>No places found. Try another name.</Text>
              ) : null}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Plan a meetup (center popup) ---------- */}
      <Modal visible={planOpen} transparent animationType="fade" onRequestClose={() => (planPicker ? setPlanPicker(null) : setPlanOpen(false))}>
        <Pressable style={[styles.dialogOverlay, { paddingBottom: kb > 0 ? kb + 12 : 0 }]} onPress={() => setPlanOpen(false)}>
          <Pressable style={[styles.dialog, { maxHeight: '88%' }]} onPress={() => {}}>
            {/* Header */}
            <View style={styles.dialogTop}>
              {planPicker ? (
                <Pressable onPress={() => setPlanPicker(null)} hitSlop={10} style={styles.dialogClose}>
                  <Ionicons name="arrow-back" size={18} color={COLORS.text} />
                </Pressable>
              ) : (
                <View style={styles.dialogIcon}>
                  <Ionicons name="calendar" size={18} color={C.accent} />
                </View>
              )}
              <View style={{ flex: 1 }}>
                <Text style={styles.dialogTitle}>
                  {planPicker === 'date' ? 'Choose date' : planPicker === 'time' ? 'Choose time' : 'Plan a meetup'}
                </Text>
                <Text style={styles.planSub} numberOfLines={1}>
                  {planPicker ? `${formatDay(planAt)} · ${formatTime(planAt.toISOString())}` : `with ${other.username ?? 'your match'}`}
                </Text>
              </View>
              <Pressable onPress={() => setPlanOpen(false)} hitSlop={10} style={styles.dialogClose}>
                <Ionicons name="close" size={18} color={COLORS.text} />
              </Pressable>
            </View>

            {/* ----- Date picker ----- */}
            {planPicker === 'date' && (
              <>
                <View style={styles.calCard}>
                  <View style={styles.calHead}>
                    <Pressable onPress={() => canPrev && moveMonth(-1)} hitSlop={10} style={[styles.calNav, { opacity: canPrev ? 1 : 0.3 }]}>
                      <Ionicons name="chevron-back" size={18} color={COLORS.text} />
                    </Pressable>
                    <Text style={styles.calMonth}>
                      {MONTHS[calMonth.getMonth()]} {calMonth.getFullYear()}
                    </Text>
                    <Pressable onPress={() => canNext && moveMonth(1)} hitSlop={10} style={[styles.calNav, { opacity: canNext ? 1 : 0.3 }]}>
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
                      const on = d.toDateString() === planAt.toDateString();
                      const isToday = d.toDateString() === today.toDateString();
                      return (
                        <Pressable key={d.toDateString()} style={styles.calCell} disabled={disabled} onPress={() => pickDay(d)}>
                          <View style={[styles.calDay, isToday && styles.calToday, on && styles.calActive]}>
                            <Text style={[styles.calNum, disabled && { color: C.faint }, on && { color: '#FFFFFF' }]}>{d.getDate()}</Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
                <Pressable style={styles.planSend} onPress={() => setPlanPicker(null)}>
                  <Text style={styles.planSendText}>Done</Text>
                </Pressable>
              </>
            )}

            {/* ----- Time picker ----- */}
            {planPicker === 'time' && (
              <>
                <View style={styles.timeCard}>
                  <View style={styles.clockRow}>
                    <View style={styles.clockCol}>
                      <TextInput
                        style={styles.clockBox}
                        value={hourText}
                        onChangeText={(t) => {
                          setHourText(t.replace(/[^0-9]/g, '').slice(0, 2));
                          setTimeError('');
                        }}
                        keyboardType="number-pad"
                        maxLength={2}
                        selectTextOnFocus
                        autoFocus
                        placeholder="09"
                        placeholderTextColor={C.faint}
                      />
                      <Text style={styles.clockLabel}>Hour</Text>
                    </View>
                    <Text style={styles.clockColon}>:</Text>
                    <View style={styles.clockCol}>
                      <TextInput
                        style={styles.clockBox}
                        value={minText}
                        onChangeText={(t) => {
                          setMinText(t.replace(/[^0-9]/g, '').slice(0, 2));
                          setTimeError('');
                        }}
                        onBlur={() => minText.length === 1 && setMinText(`0${minText}`)}
                        keyboardType="number-pad"
                        maxLength={2}
                        selectTextOnFocus
                        placeholder="00"
                        placeholderTextColor={C.faint}
                        onSubmitEditing={applyTime}
                      />
                      <Text style={styles.clockLabel}>Minute</Text>
                    </View>
                  </View>
                  <View style={styles.ampm}>
                    {[false, true].map((pm) => (
                      <Pressable key={String(pm)} style={[styles.ampmBtn, timePm === pm && styles.ampmOn]} onPress={() => setTimePm(pm)}>
                        <Text style={[styles.ampmText, timePm === pm && { color: '#FFFFFF' }]}>{pm ? 'PM' : 'AM'}</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
                {timeError ? <Text style={styles.planError}>{timeError}</Text> : null}
                <Pressable style={styles.planSend} onPress={applyTime}>
                  <Text style={styles.planSendText}>Set time</Text>
                </Pressable>
              </>
            )}

            {/* ----- Main form ----- */}
            {!planPicker && (
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {/* Date + Time fields */}
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.planLabel}>Date</Text>
                    <Pressable
                      style={styles.field}
                      onPress={() => {
                        setCalMonth(new Date(planAt.getFullYear(), planAt.getMonth(), 1));
                        setPlanPicker('date');
                      }}
                    >
                      <Text style={styles.fieldText} numberOfLines={1}>
                        {formatDay(planAt)}
                      </Text>
                      <Ionicons name="calendar-outline" size={17} color={COLORS.muted} />
                    </Pressable>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.planLabel}>Time</Text>
                    <Pressable style={styles.field} onPress={openTime}>
                      <Text style={styles.fieldText}>{formatTime(planAt.toISOString())}</Text>
                      <Ionicons name="time-outline" size={17} color={COLORS.muted} />
                    </Pressable>
                  </View>
                </View>

                {/* Place */}
                <Text style={styles.planLabel}>Safe Location</Text>
                <View style={styles.placeBox}>
                  {planPlace ? (
                    <View style={styles.pickedPlace}>
                      <View style={styles.placeIcon}>
                        <Ionicons name="location" size={22} color={C.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.resultName} numberOfLines={1}>
                          {planPlace.name}
                        </Text>
                        <Text style={styles.resultAddr} numberOfLines={1}>
                          {planPlace.address}
                        </Text>
                        <View style={[styles.safePill, { backgroundColor: planPlace.safe ? '#DCFCE7' : COLORS.warnBg }]}>
                          <Ionicons name={planPlace.safe ? 'shield-checkmark' : 'warning'} size={11} color={planPlace.safe ? '#166534' : COLORS.warn} />
                          <Text style={[styles.safeText, { color: planPlace.safe ? '#166534' : COLORS.warn }]}>
                            {planPlace.safe ? 'Safe Public Place' : 'Not a public place'}
                          </Text>
                        </View>
                      </View>
                      <Pressable
                        onPress={() => {
                          setPlanPlace(null);
                          setPlanQuery('');
                        }}
                        hitSlop={8}
                      >
                        <Text style={styles.changeText}>Change</Text>
                      </Pressable>
                    </View>
                  ) : (
                    <>
                      <View style={styles.placeSearch}>
                        <Ionicons name="search" size={17} color={COLORS.muted} />
                        <TextInput
                          style={styles.locInput}
                          placeholder="Search places (Google)..."
                          placeholderTextColor={C.faint}
                          value={planQuery}
                          onChangeText={setPlanQuery}
                          returnKeyType="search"
                        />
                        {planSearching ? <ActivityIndicator size="small" color={C.accent} /> : null}
                      </View>
                      {planResults.map((r) => (
                        <Pressable
                          key={r.id}
                          style={({ pressed }) => [styles.placeRow, pressed && { backgroundColor: '#F6F3FF' }]}
                          onPress={() => {
                            setPlanPlace(r);
                            setPlanQuery(r.name);
                            setPlanResults([]);
                          }}
                        >
                          <Ionicons name="location-outline" size={18} color={C.accent} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.resultName} numberOfLines={1}>
                              {r.name}
                            </Text>
                            <Text style={styles.resultAddr} numberOfLines={1}>
                              {r.address}
                            </Text>
                          </View>
                          {r.km !== null ? (
                            <Text style={styles.resultKm}>{r.km < 1 ? `${Math.round(r.km * 1000)} m` : `${r.km.toFixed(1)} km`}</Text>
                          ) : null}
                        </Pressable>
                      ))}
                      {!planSearching && planQuery.trim().length >= 3 && planResults.length === 0 ? (
                        <Text style={styles.noResult}>No places found. Try another name.</Text>
                      ) : null}
                    </>
                  )}
                </View>

                {planError ? (
                  <View style={styles.errorBox}>
                    <Ionicons name="alert-circle" size={17} color={C.danger} />
                    <Text style={styles.errorText}>{planError}</Text>
                  </View>
                ) : null}

                <Pressable style={[styles.planSend, planBusy && { opacity: 0.8 }]} onPress={sendPlan} disabled={planBusy}>
                  {planBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.planSendText}>Send Meetup Request</Text>}
                </Pressable>
                <Text style={styles.planHint}>
                  {other.username ?? 'Your match'} must accept at least {JOIN_CLOSE_MIN} minutes before the meetup.
                </Text>
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Rate my match (center popup) ---------- */}
      <Modal visible={!!rateFor} transparent animationType="fade" onRequestClose={() => setRateFor(null)}>
        <Pressable style={[styles.dialogOverlay, { paddingBottom: kb > 0 ? kb + 12 : 0 }]} onPress={() => setRateFor(null)}>
          <Pressable style={styles.dialog} onPress={() => {}}>
            <View style={styles.dialogTop}>
              <View style={styles.dialogIcon}>
                <Ionicons name="star" size={18} color={C.accent} />
              </View>
              <Text style={styles.dialogTitle}>Rate {other.username ?? 'your match'}</Text>
              <Pressable onPress={() => setRateFor(null)} hitSlop={10} style={styles.dialogClose}>
                <Ionicons name="close" size={18} color={COLORS.text} />
              </Pressable>
            </View>
            <Text style={styles.rateHint}>How was your meetup? Your rating helps other travellers stay safe.</Text>
            <View style={styles.starRow}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Pressable key={n} onPress={() => setStars(n)} hitSlop={4}>
                  <Ionicons name={n <= stars ? 'star' : 'star-outline'} size={36} color={n <= stars ? '#F59E0B' : C.faint} />
                </Pressable>
              ))}
            </View>
            <TextInput
              style={styles.rateInput}
              placeholder="Add a short comment (optional)"
              placeholderTextColor={C.faint}
              value={rateComment}
              onChangeText={setRateComment}
              multiline
              maxLength={200}
            />
            <Pressable style={[styles.planSend, rateBusy && { opacity: 0.8 }]} onPress={submitRate} disabled={rateBusy}>
              {rateBusy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.planSendText}>Submit rating</Text>}
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- ⋯ Options ---------- */}
      <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setMenuOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Option icon="person-circle-outline" label="View profile" onPress={() => closeMenuThen(() => setShowProfile(true))} />
            <Option icon="trash-outline" label="Clear chat" desc="Only for you" onPress={() => closeMenuThen(clearChat)} />
            <Option icon="flag-outline" label="Report user" danger onPress={() => closeMenuThen(() => setReporting(true))} />
            <Option icon="person-remove-outline" label="Unmatch" danger onPress={() => closeMenuThen(unmatch)} />
            <Pressable style={styles.cancelBtn} onPress={() => setMenuOpen(false)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <ReportSheet
        visible={reporting}
        userId={other.user_id}
        username={other.username}
        onClose={() => setReporting(false)}
      />
    </View>
  );
}

// One row in the ⋯ options sheet
function Option({
  icon,
  label,
  desc,
  danger = false,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  desc?: string;
  danger?: boolean;
  onPress: () => void;
}) {
  const color = danger ? '#DC2626' : COLORS.text;
  return (
    <Pressable style={({ pressed }) => [styles.option, pressed && { backgroundColor: '#F6F3FF' }]} onPress={onPress}>
      <Ionicons name={icon} size={22} color={color} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.optionText, { color }]}>{label}</Text>
        {desc ? <Text style={styles.optionDesc}>{desc}</Text> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // ---------- Meetup request card ----------
  mcCard: { minWidth: 230, gap: 6, paddingVertical: 2 },
  mcHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  mcTitle: { fontSize: 12.5, fontWeight: '800', color: C.accent },
  mcRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  mcPlace: { flex: 1, fontSize: 15, fontWeight: '800', color: COLORS.text },
  mcWhen: { flex: 1, fontSize: 13, fontWeight: '600', color: COLORS.text },
  mcMuted: { fontSize: 12, color: COLORS.muted },
  mcPill: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginTop: 2 },
  mcPillText: { fontSize: 11.5, fontWeight: '800' },
  mcBtnRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  mcBtn: { flex: 1, height: 38, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  mcDecline: { borderWidth: 1.5, borderColor: '#FECACA', backgroundColor: '#FFFFFF' },
  mcAccept: { backgroundColor: C.primary },
  mcBtnText: { fontSize: 13, fontWeight: '700' },
  mcRateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 38, borderRadius: 999, backgroundColor: C.primary, marginTop: 4 },
  mcRateText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
  mcLink: { fontSize: 12, fontWeight: '700', color: C.danger, marginTop: 2 },

  // ---------- On the way (ETA), same look as group chat ----------
  etaCard: { backgroundColor: '#FFFFFF', marginHorizontal: 16, marginTop: 8, borderRadius: 18, borderWidth: 1.5, borderColor: COLORS.border, paddingHorizontal: 12, paddingVertical: 10 },
  etaTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  etaIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  etaTitle: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  etaSub: { fontSize: 11.5, color: COLORS.muted, marginTop: 1 },
  sharePill: { backgroundColor: C.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, minWidth: 96, alignItems: 'center' },
  shareText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  sharingPill: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: '#E6DEFA', borderRadius: 999, paddingHorizontal: 11, paddingVertical: 7 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#22C55E' },
  sharingText: { fontSize: 12, fontWeight: '700', color: C.primary },
  etaList: { marginTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 6 },
  etaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  etaName: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  etaMeta: { fontSize: 11, color: COLORS.muted, marginTop: 1 },
  etaBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  etaBadgeText: { fontSize: 11, fontWeight: '800' },
  etaNote: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  etaNoteText: { flex: 1, fontSize: 10.5, color: COLORS.muted },

  // ---------- Plan a meetup popup (same look as Create Meetup) ----------
  planSub: { fontSize: 12, fontWeight: '600', color: COLORS.muted, marginTop: 1 },
  planLabel: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginTop: 16, marginBottom: 8 },
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 16,
    paddingHorizontal: 12,
    height: 48,
  },
  fieldText: { flex: 1, fontSize: 14, color: COLORS.text },
  placeBox: { backgroundColor: COLORS.card, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 18, overflow: 'hidden' },
  placeSearch: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 48, backgroundColor: '#F6F3FF' },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11, borderTopWidth: 1, borderTopColor: COLORS.border },
  pickedPlace: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  placeIcon: { width: 48, height: 48, borderRadius: 14, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  safePill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, marginTop: 5 },
  safeText: { fontSize: 11, fontWeight: '700' },
  changeText: { fontSize: 13, fontWeight: '700', color: C.primary },
  errorBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEF2F2', borderRadius: 14, padding: 12, marginTop: 14 },
  errorText: { flex: 1, fontSize: 13, color: C.danger, fontWeight: '600' },
  planError: { color: C.danger, fontSize: 13, fontWeight: '600', marginTop: 12, textAlign: 'center' },
  planSend: { marginTop: 16, height: 50, borderRadius: 999, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  planSendText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  planHint: { fontSize: 11.5, color: COLORS.muted, textAlign: 'center', marginTop: 8 },

  // Calendar (same as Create Meetup)
  calCard: { marginTop: 16, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 22, padding: 12 },
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  calNav: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  calMonth: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calWeek: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 11, fontWeight: '700', color: C.faint, paddingBottom: 4 },
  calCell: { width: `${100 / 7}%`, height: 40, alignItems: 'center', justifyContent: 'center' },
  calDay: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  calToday: { borderWidth: 1.5, borderColor: C.accent },
  calActive: { backgroundColor: C.primary, borderColor: C.primary },
  calNum: { fontSize: 14, fontWeight: '700', color: COLORS.text },

  // Time (same as Create Meetup)
  timeCard: { marginTop: 16, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 22, paddingVertical: 16, alignItems: 'center' },
  clockRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', gap: 10 },
  clockCol: { alignItems: 'center' },
  clockBox: { width: 64, height: 54, borderRadius: 16, backgroundColor: C.field, textAlign: 'center', fontSize: 26, fontWeight: '800', color: COLORS.text },
  clockLabel: { fontSize: 11, color: COLORS.muted, fontWeight: '600', marginTop: 4 },
  clockColon: { fontSize: 26, fontWeight: '800', color: COLORS.text, marginTop: 8 },
  ampm: { flexDirection: 'row', backgroundColor: C.field, borderRadius: 999, padding: 3, marginTop: 14 },
  ampmBtn: { width: 64, height: 30, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  ampmOn: { backgroundColor: C.primary },
  ampmText: { fontSize: 13, fontWeight: '800', color: COLORS.muted },

  // ---------- Rating popup ----------
  rateHint: { fontSize: 13, color: COLORS.muted, marginTop: 12, lineHeight: 18 },
  starRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 16 },
  rateInput: { marginTop: 14, minHeight: 70, backgroundColor: C.field, borderRadius: 16, padding: 12, fontSize: 14, color: COLORS.text, textAlignVertical: 'top' },

  // ---------- Location message ----------
  locCard: { flexDirection: 'row', gap: 10, minWidth: 220, paddingVertical: 2 },
  locPin: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.dangerSoft, alignItems: 'center', justifyContent: 'center' },
  locName: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  locAddr: { fontSize: 12, color: COLORS.muted, marginTop: 2, lineHeight: 16 },
  locBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, marginTop: 8, backgroundColor: C.primary, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  locBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  attachBtn: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },

  // ---------- Share location popup ----------
  dialogOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'center', paddingHorizontal: 20 },
  dialog: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 18 },
  dialogTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dialogIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  dialogTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: COLORS.text },
  dialogClose: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  myLocRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F6F3FF', borderRadius: 20, padding: 12, marginTop: 16 },
  myLocIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' },
  myLocTitle: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  myLocSub: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  orText: { fontSize: 12, fontWeight: '700', color: C.faint, textAlign: 'center', marginVertical: 12 },
  locSearch: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.field, borderRadius: 999, paddingHorizontal: 14, height: 46 },
  locInput: { flex: 1, fontSize: 15, color: COLORS.text, paddingVertical: 0 },
  resultRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 8, borderRadius: 14, marginTop: 4 },
  resultName: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  resultAddr: { fontSize: 12, color: COLORS.muted },
  resultKm: { fontSize: 12, fontWeight: '700', color: C.accent },
  noResult: { fontSize: 13, color: COLORS.muted, textAlign: 'center', paddingVertical: 14 },

  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  backBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' },
  headerName: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 12, color: C.accent, fontWeight: '700', marginTop: 1 },
  moreBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 16, paddingTop: 10 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 10, borderRadius: 16 },
  optionText: { fontSize: 16, fontWeight: '600' },
  optionDesc: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  cancelBtn: { marginTop: 10, backgroundColor: C.field, borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  cancelText: { fontSize: 15, fontWeight: '700', color: COLORS.text },

  safety: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.warnBg,
    marginHorizontal: 16,
    marginTop: 10,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  safetyText: { flex: 1, fontSize: 12, color: COLORS.warn, fontWeight: '600' },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 12, textAlign: 'center' },
  emptyDesc: { fontSize: 14, color: COLORS.muted, marginTop: 4, textAlign: 'center' },

  bubbleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, paddingHorizontal: 4, paddingVertical: 2 },
  bubblePicked: { backgroundColor: '#EFE9F7' },
  pickDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#D9CFF0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  pickDotOn: { backgroundColor: C.primary, borderColor: C.primary },
  trashBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '78%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 },
  mine: { backgroundColor: '#E6DEFA', borderBottomRightRadius: 6 }, // soft lilac for my messages
  theirs: { backgroundColor: COLORS.card, borderWidth: 1.5, borderColor: COLORS.border, borderBottomLeftRadius: 6 },
  bubbleText: { fontSize: 15, color: COLORS.text, lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 3, marginTop: 3 },
  time: { fontSize: 10, color: COLORS.muted },

  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    ...shadow,
  },
  input: {
    flex: 1,
    maxHeight: 110,
    backgroundColor: C.field,
    borderWidth: 0,
    borderRadius: 22,
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    color: COLORS.text,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});