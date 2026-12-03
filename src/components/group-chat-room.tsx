import ReportSheet from '@/components/report-sheet';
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
  danger: C.danger,
};

// ETA sharing: opens 2 hours before the meetup, closes 1 hour after (same as the SQL)
const ETA_OPEN_MIN = 120;
const ETA_CLOSE_MIN = 60;
const ETA_PUSH_MS = 3 * 60 * 1000; // send my ETA every 3 minutes while the chat is open
const ETA_POLL_MS = 60 * 1000; // refresh everyone's ETA every minute

export type GroupChat = {
  meetup_id: string;
  title: string;
  activity_type: string;
  meetup_at: string;
  place_name: string;
  status: string;
  my_role: string;
  my_status: string;
  member_count: number;
  last_body: string | null;
  last_sender: string | null;
  last_from_me: boolean | null;
  last_at: string | null;
};

type Member = {
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  role: string;
  status: string;
};

type GMessage = {
  message_id: string;
  meetup_id: string;
  sender_id: string;
  username?: string | null;
  profile_photo?: string | null;
  body: string;
  created_at: string;
  kind?: 'text' | 'location';
  place_name?: string | null;
  place_address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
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
};

type PlaceHit = { id: string; name: string; address: string; lat: number; lng: number; km: number | null };

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const formatTime = (iso: string) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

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

// Open the place in Google Maps (app if installed, otherwise browser)
const openInMaps = (m: GMessage) => {
  if (m.latitude == null || m.longitude == null) return;
  const q = encodeURIComponent(`${m.latitude},${m.longitude}`);
  Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => Alert.alert('Could not open maps'));
};

export default function GroupChatRoom({ group, onBack }: { group: GroupChat; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [me, setMe] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const membersRef = useRef<Member[]>([]);
  const [messages, setMessages] = useState<GMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [myStatus, setMyStatus] = useState(group.my_status);
  const [responding, setResponding] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false); // ⋯ options
  const [pickReport, setPickReport] = useState(false); // members list in "report" mode
  const [reportFor, setReportFor] = useState<Member | null>(null);

  const loadMembers = async () => {
    const { data, error } = await supabase.rpc('get_group_members', { p_meetup: group.meetup_id });
    if (error) console.log('Group members error:', error);
    const list = (data ?? []) as Member[];
    membersRef.current = list;
    setMembers(list);
  };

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
    const { error } = await supabase.rpc(forEveryone ? 'unsend_group_messages' : 'hide_group_messages', { p_ids: ids });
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
      Alert.alert(title, 'Delete for everyone removes it for the whole group.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete for me', onPress: () => removePicked(false) },
        { text: 'Delete for everyone', style: 'destructive', onPress: () => removePicked(true) },
      ]);
    } else {
      Alert.alert(title, 'It will be removed for you only. Other members will still see it.', [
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

  // Get my GPS point (asks permission the first time)
  const getMyPoint = async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude };
  };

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
        const p = await getMyPoint();
        if (p) {
          let area = '';
          try {
            const [g] = await Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng });
            area = [g?.district ?? g?.subregion, g?.city].filter(Boolean).join(', ');
          } catch {}
          setHere({ ...p, area });
        }
      } catch {
        // no GPS: search still works, just not sorted by distance
      }
    }
  };

  const sendLocation = async (name: string, address: string, lat: number, lng: number) => {
    setLocBusy(true);
    const { data, error } = await supabase.rpc('send_group_location', {
      p_meetup: group.meetup_id,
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
    const row = data as GMessage;
    setMessages((prev) => (prev.some((m) => m.message_id === row.message_id) ? prev : [{ ...row, username: 'You' }, ...prev]));
  };

  const sendMyLocation = async () => {
    setLocBusy(true);
    try {
      let p = here ? { lat: here.lat, lng: here.lng } : null;
      if (!p) p = await getMyPoint();
      if (!p) throw new Error('No location');
      await sendLocation('My location', here?.area ?? '', p.lat, p.lng);
    } catch {
      setLocBusy(false);
      Alert.alert('Location is off', 'Please turn on location to send where you are.');
    }
  };

  // ---------- Meetup ETA ----------
  const meetupAt = new Date(group.meetup_at).getTime();
  const [now, setNow] = useState(Date.now());
  const [etas, setEtas] = useState<EtaRow[]>([]);
  const [etaOpen, setEtaOpen] = useState(false);
  const [etaBusy, setEtaBusy] = useState(false);
  const lastPush = useRef(0);

  const etaOpensAt = meetupAt - ETA_OPEN_MIN * 60000;
  const etaWindow = now >= etaOpensAt && now <= meetupAt + ETA_CLOSE_MIN * 60000;
  const showEta = myStatus === 'joined' && group.status !== 'cancelled' && now <= meetupAt + ETA_CLOSE_MIN * 60000;
  const myEta = etas.find((e) => e.user_id === me);
  const mySharing = !!myEta?.sharing;

  // clock for "updated 2 min ago" and opening the ETA window
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const loadEtas = async () => {
    const { data, error } = await supabase.rpc('get_meetup_etas', { p_meetup: group.meetup_id });
    if (error) {
      console.log('ETA list error:', error);
      return;
    }
    setEtas((data ?? []) as EtaRow[]);
  };

  // refresh everyone's ETA every minute while sharing is open
  useEffect(() => {
    if (!showEta || !etaWindow) return;
    loadEtas();
    const t = setInterval(loadEtas, ETA_POLL_MS);
    return () => clearInterval(t);
  }, [showEta, etaWindow]);

  // Send my ETA: Google travel time through the Edge Function,
  // or a simple estimate if the function is not reachable.
  const pushEta = async (showErrors: boolean) => {
    try {
      const p = await getMyPoint();
      if (!p) {
        if (showErrors) Alert.alert('Location is off', 'Please allow location so the group can see your ETA.');
        return false;
      }
      lastPush.current = Date.now();
      const { data, error } = await supabase.functions.invoke('meetup-eta', {
        body: { meetup_id: group.meetup_id, lat: p.lat, lng: p.lng },
      });
      if (!error && data?.error) {
        if (showErrors) Alert.alert('Could not share ETA', data.error);
        return false;
      }
      if (error) {
        // Edge Function not deployed / offline: save a simple estimate instead
        const r = await supabase.rpc('share_meetup_eta', { p_meetup: group.meetup_id, p_lat: p.lat, p_lng: p.lng });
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
  }, [mySharing, etaWindow, myEta?.arrived]);

  const startSharing = async () => {
    setEtaBusy(true);
    const ok = await pushEta(true);
    setEtaBusy(false);
    if (ok) setEtaOpen(true);
  };

  const stopSharing = () =>
    Alert.alert('Stop sharing your ETA?', 'The group will see "Not sharing" for you.', [
      { text: 'Keep sharing', style: 'cancel' },
      {
        text: 'Stop',
        style: 'destructive',
        onPress: async () => {
          setEtaBusy(true);
          const { error } = await supabase.rpc('stop_meetup_eta', { p_meetup: group.meetup_id });
          setEtaBusy(false);
          if (error) {
            Alert.alert('Something went wrong', error.message);
            return;
          }
          loadEtas();
        },
      },
    ]);

  const etaBadge = (e: EtaRow) => {
    if (!e.sharing) return { text: 'Not sharing', color: COLORS.muted, bg: C.field };
    if (e.arrived) return { text: 'Arrived', color: '#166534', bg: '#DCFCE7' };
    const mins = e.eta_minutes ?? 0;
    const left = Math.round((meetupAt - now) / 60000);
    if (left <= 0) return { text: `Late · ${mins} min`, color: COLORS.danger, bg: C.dangerSoft };
    if (mins > left) return { text: `${mins} min · might be late`, color: COLORS.warn, bg: COLORS.warnBg };
    return { text: `${mins} min away`, color: C.accent, bg: C.accentSoft };
  };

  const arrivedCount = etas.filter((e) => e.arrived).length;
  const sharingCount = etas.filter((e) => e.sharing).length;
  const lateCount = etas.filter((e) => {
    const b = etaBadge(e);
    return b.color === COLORS.warn || b.color === COLORS.danger;
  }).length;

  // ---------- Load chat + live updates ----------
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || !active) return;
      setMe(user.id);

      await loadMembers();

      const { data, error } = await supabase.rpc('get_group_messages', { p_meetup: group.meetup_id });
      if (error) console.log('Group messages error:', error);
      if (!active) return;
      setMessages((data ?? []) as GMessage[]);
      setLoading(false);
      supabase.rpc('mark_group_read', { p_meetup: group.meetup_id }).then(() => {}); // for the Chat badge

      // Live: new messages in this group, and messages deleted for everyone
      channel = supabase
        .channel(`group-${group.meetup_id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'group_messages', filter: `meetup_id=eq.${group.meetup_id}` },
          (payload) => {
            const raw = payload.new as GMessage;
            const who = membersRef.current.find((m) => m.user_id === raw.sender_id);
            if (!who) loadMembers();
            const msg: GMessage = {
              ...raw,
              username: who?.username ?? 'Traveller',
              profile_photo: who?.profile_photo ?? null,
            };
            setMessages((prev) => (prev.some((m) => m.message_id === msg.message_id) ? prev : [msg, ...prev]));
            supabase.rpc('mark_group_read', { p_meetup: group.meetup_id }).then(() => {}); // I'm looking at it
          }
        )
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'group_messages' }, (payload) => {
          const gone = (payload.old as { message_id?: string })?.message_id;
          if (gone) setMessages((prev) => prev.filter((m) => m.message_id !== gone));
        })
        .subscribe();
    })();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
      supabase.rpc('mark_group_read', { p_meetup: group.meetup_id }).then(() => {}); // read up to now
    };
  }, [group.meetup_id]);

  // Android back button: close selection / members first, then go back to the chat list
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (picked.size > 0) {
        setPicked(new Set());
        return true;
      }
      if (showMembers) {
        setShowMembers(false);
        setPickReport(false);
        return true;
      }
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, showMembers, picked]);

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const { data, error } = await supabase.rpc('send_group_message', { p_meetup: group.meetup_id, p_body: body });
    setSending(false);
    if (error) {
      Alert.alert('Message not sent', error.message);
      return;
    }
    setText('');
    const row = data as GMessage;
    setMessages((prev) => (prev.some((m) => m.message_id === row.message_id) ? prev : [{ ...row, username: 'You' }, ...prev]));
  };

  const respond = async (join: boolean) => {
    setResponding(true);
    const { error } = await supabase.rpc('respond_group_invite', { p_meetup: group.meetup_id, p_join: join });
    setResponding(false);
    if (error) {
      Alert.alert('Something went wrong', error.message);
      return;
    }
    if (join) {
      setMyStatus('joined');
      loadMembers();
    } else {
      onBack();
    }
  };

  const confirmDecline = () => {
    Alert.alert('Decline invitation?', 'You will leave this group meetup and its chat.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => respond(false) },
    ]);
  };

  // ---------- ⋯ options ----------
  const isHost = group.my_role === 'host';
  const closeMenuThen = (fn: () => void) => {
    setMenuOpen(false);
    setTimeout(fn, 250);
  };

  // Clear chat: hides the messages for me only
  const clearChat = () =>
    Alert.alert('Clear this chat?', 'Messages will be removed for you only. Other members will still see them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('clear_chat', { p_key: `group:${group.meetup_id}` });
          if (error) {
            Alert.alert('Could not clear chat', error.message);
            return;
          }
          setMessages([]);
        },
      },
    ]);

  const leaveGroup = () =>
    Alert.alert('Leave this meetup?', 'You will leave the group meetup and its chat. The host will be told.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('leave_group_meetup', { p_meetup: group.meetup_id });
          if (error) {
            Alert.alert('Could not leave', error.message);
            return;
          }
          onBack();
        },
      },
    ]);

  const cancelMeetup = () =>
    Alert.alert('Cancel this meetup?', 'Everyone in the group will be told that the meetup is cancelled.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Cancel Meetup',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.rpc('cancel_group_meetup', { p_meetup: group.meetup_id });
          if (error) {
            Alert.alert('Could not cancel', error.message);
            return;
          }
          onBack();
        },
      },
    ]);

  const host = members.find((m) => m.role === 'host');
  const memberCount = members.length || group.member_count;

  const Avatar = ({ photo, size }: { photo: string | null | undefined; size: number }) =>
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

  const Bubble = ({ m }: { m: GMessage }) => {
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
        {!mine && <Avatar photo={m.profile_photo} size={28} />}
        <View style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
          {!mine && <Text style={styles.sender}>{m.username ?? 'Traveller'}</Text>}
          {m.kind === 'location' ? (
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
          <Text style={[styles.time, mine && { color: '#7A72C9' }]}>{formatTime(m.created_at)}</Text>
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
              {deletingMsgs ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Ionicons name="trash-outline" size={20} color="#FFFFFF" />
              )}
            </Pressable>
          </>
        ) : (
          <>
            <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={22} color={COLORS.text} />
            </Pressable>
            <View style={styles.groupIcon}>
              <Ionicons name="people" size={20} color="#5B21B6" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerName} numberOfLines={1}>
                {group.title}
              </Text>
              <Text style={styles.headerSub}>
                {group.activity_type} · {memberCount} {memberCount === 1 ? 'member' : 'members'}
              </Text>
            </View>
            <Pressable onPress={() => setMenuOpen(true)} hitSlop={10} style={styles.backBtn}>
              <Ionicons name="ellipsis-vertical" size={20} color={COLORS.text} />
            </Pressable>
          </>
        )}
      </Sky>

      {/* ---------- Meetup info ---------- */}
      <View style={styles.infoStrip}>
        <View style={styles.infoRow}>
          <Ionicons name="calendar-outline" size={14} color={C.accent} />
          <Text style={styles.infoText}>{formatWhen(group.meetup_at)}</Text>
        </View>
        <View style={styles.infoRow}>
          <Ionicons name="location-outline" size={14} color={C.accent} />
          <Text style={styles.infoText} numberOfLines={1}>
            {group.place_name}
          </Text>
        </View>
      </View>

      {/* ---------- On the way (ETA) ---------- */}
      {showEta && (
        <View style={styles.etaCard}>
          <Pressable
            style={styles.etaTop}
            onPress={() => etaWindow && setEtaOpen((o) => !o)}
            disabled={!etaWindow}
          >
            <View style={styles.etaIcon}>
              <Ionicons name="car-outline" size={17} color={C.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.etaTitle}>On the way</Text>
              <Text style={styles.etaSub} numberOfLines={1}>
                {!etaWindow
                  ? `ETA sharing opens ${formatWhen(new Date(etaOpensAt).toISOString())}`
                  : sharingCount === 0
                    ? 'Nobody is sharing yet'
                    : `${arrivedCount} arrived · ${sharingCount} sharing${lateCount ? ` · ${lateCount} might be late` : ''}`}
              </Text>
            </View>
            {etaWindow &&
              (mySharing ? (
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
              ))}
            {etaWindow && (
              <Ionicons name={etaOpen ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.muted} />
            )}
          </Pressable>

          {etaWindow && etaOpen && (
            <View style={styles.etaList}>
              {etas.map((e) => {
                const b = etaBadge(e);
                return (
                  <View key={e.user_id} style={styles.etaRow}>
                    <Avatar photo={e.profile_photo} size={30} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.etaName} numberOfLines={1}>
                        {e.user_id === me ? 'You' : e.username ?? 'Traveller'}
                        {e.role === 'host' ? <Text style={styles.etaHost}>  Host</Text> : null}
                      </Text>
                      {e.sharing && (
                        <Text style={styles.etaMeta} numberOfLines={1}>
                          {e.arrived ? 'At the place' : `${Number(e.distance_km ?? 0).toFixed(1)} km`} · updated{' '}
                          {timeAgo(e.updated_at, now)}
                          {e.method === 'estimate' && !e.arrived ? ' · est.' : ''}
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

      {/* ---------- Invitation ---------- */}
      {myStatus === 'invited' && (
        <View style={styles.inviteCard}>
          <Text style={styles.inviteTitle}>You're invited</Text>
          <Text style={styles.inviteDesc}>
            {host?.username ?? 'Your travel match'} invited you to this group meetup. Join to chat with the group.
          </Text>
          <View style={styles.inviteRow}>
            <Pressable style={[styles.inviteBtn, styles.declineBtn]} onPress={confirmDecline} disabled={responding}>
              <Text style={[styles.inviteBtnText, { color: COLORS.danger }]}>Decline</Text>
            </Pressable>
            <Pressable style={[styles.inviteBtn, styles.joinBtn]} onPress={() => respond(true)} disabled={responding}>
              {responding ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={[styles.inviteBtnText, { color: '#FFFFFF' }]}>Join Meetup</Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {loading ? (
          <View style={styles.center}>
            <Dots />
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.center}>
            <PopIn style={[styles.groupIcon, { width: 72, height: 72, borderRadius: 36 }]}>
              <Ionicons name="people" size={34} color="#5B21B6" />
            </PopIn>
            <Text style={styles.emptyTitle}>No messages yet</Text>
            <Text style={styles.emptyDesc}>Say hello and plan the meetup together.</Text>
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
        {myStatus === 'joined' ? (
          <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <Pressable style={styles.attachBtn} onPress={openLocation} hitSlop={6}>
              <Ionicons name="location-outline" size={22} color={C.accent} />
            </Pressable>
            <TextInput
              style={styles.input}
              placeholder="Message the group..."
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
        ) : (
          <View style={[styles.lockedBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
            <Ionicons name="lock-closed-outline" size={15} color={COLORS.muted} />
            <Text style={styles.lockedText}>Join the meetup to send messages</Text>
          </View>
        )}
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
                  {here?.area ? `Near ${here.area}` : 'Uses your GPS'}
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

      {/* ---------- Members sheet ---------- */}
      <Modal
        visible={showMembers}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setShowMembers(false);
          setPickReport(false);
        }}
      >
        <Pressable
          style={styles.sheetOverlay}
          onPress={() => {
            setShowMembers(false);
            setPickReport(false);
          }}
        >
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20, maxHeight: '75%' }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{group.title}</Text>
            <Text style={styles.sheetSub}>{formatWhen(group.meetup_at)}</Text>
            <Text style={styles.sheetSub}>{group.place_name}</Text>

            <Text style={styles.sheetLabel}>
              {pickReport ? 'Who do you want to report?' : `Members (${members.length})`}
            </Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {members.map((m) => (
                <View key={m.user_id} style={styles.memberRow}>
                  <Avatar photo={m.profile_photo} size={42} />
                  <Text style={styles.memberName} numberOfLines={1}>
                    {m.user_id === me ? 'You' : m.username ?? 'Traveller'}
                  </Text>
                  {pickReport ? (
                    m.user_id === me ? null : (
                      <Pressable
                        style={styles.reportPick}
                        onPress={() => {
                          setShowMembers(false);
                          setPickReport(false);
                          setTimeout(() => setReportFor(m), 250);
                        }}
                      >
                        <Ionicons name="flag-outline" size={15} color={COLORS.danger} />
                        <Text style={styles.reportPickText}>Report</Text>
                      </Pressable>
                    )
                  ) : m.role === 'host' ? (
                    <View style={[styles.pill, { backgroundColor: COLORS.primaryLight }]}>
                      <Text style={[styles.pillText, { color: COLORS.primary }]}>Host</Text>
                    </View>
                  ) : m.status === 'joined' ? (
                    <View style={[styles.pill, { backgroundColor: '#DCFCE7' }]}>
                      <Text style={[styles.pillText, { color: '#166534' }]}>Joined</Text>
                    </View>
                  ) : (
                    <View style={[styles.pill, { backgroundColor: COLORS.warnBg }]}>
                      <Text style={[styles.pillText, { color: COLORS.warn }]}>Invited</Text>
                    </View>
                  )}
                </View>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- ⋯ Options ---------- */}
      <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setMenuOpen(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16, paddingHorizontal: 16 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <Option icon="people-outline" label="View members" onPress={() => closeMenuThen(() => setShowMembers(true))} />
            <Option icon="trash-outline" label="Clear chat" desc="Only for you" onPress={() => closeMenuThen(clearChat)} />
            {members.length > 1 && (
              <Option
                icon="flag-outline"
                label="Report a member"
                danger
                onPress={() =>
                  closeMenuThen(() => {
                    setPickReport(true);
                    setShowMembers(true);
                  })
                }
              />
            )}
            {isHost ? (
              group.status === 'upcoming' && (
                <Option icon="close-circle-outline" label="Cancel meetup" danger onPress={() => closeMenuThen(cancelMeetup)} />
              )
            ) : myStatus !== 'declined' ? (
              <Option icon="exit-outline" label="Leave group" danger onPress={() => closeMenuThen(leaveGroup)} />
            ) : null}
            <Pressable style={styles.cancelBtn} onPress={() => setMenuOpen(false)}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <ReportSheet
        visible={!!reportFor}
        userId={reportFor?.user_id ?? null}
        username={reportFor?.username}
        meetupId={group.meetup_id}
        onClose={() => setReportFor(null)}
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
  const color = danger ? COLORS.danger : COLORS.text;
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
  trashBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.danger, alignItems: 'center', justifyContent: 'center' },
  groupIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerName: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 12, color: C.accent, fontWeight: '700', marginTop: 1 },

  infoStrip: { backgroundColor: '#FFFFFF', marginHorizontal: 16, marginTop: 10, borderRadius: 18, borderWidth: 1.5, borderColor: COLORS.border, paddingHorizontal: 14, paddingVertical: 10, gap: 5 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  infoText: { flex: 1, fontSize: 12, color: COLORS.text, fontWeight: '600' },

  // ---------- On the way (ETA) ----------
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
  etaHost: { fontSize: 11, fontWeight: '800', color: C.accent },
  etaMeta: { fontSize: 11, color: COLORS.muted, marginTop: 1 },
  etaBadge: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  etaBadgeText: { fontSize: 11, fontWeight: '800' },
  etaNote: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  etaNoteText: { flex: 1, fontSize: 10.5, color: COLORS.muted },

  inviteCard: {
    margin: 12,
    padding: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: COLORS.primaryLight,
    ...shadow,
  },
  inviteTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  inviteDesc: { fontSize: 13, color: COLORS.muted, marginTop: 4, lineHeight: 19 },
  inviteRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  inviteBtn: { flex: 1, borderRadius: 999, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  declineBtn: { borderWidth: 1.5, borderColor: '#FECACA' },
  joinBtn: { backgroundColor: COLORS.primary },
  inviteBtnText: { fontSize: 14, fontWeight: '700' },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 12, textAlign: 'center' },
  emptyDesc: { fontSize: 14, color: COLORS.muted, marginTop: 4, textAlign: 'center' },

  bubbleRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, borderRadius: 16, paddingHorizontal: 4, paddingVertical: 2 },
  bubblePicked: { backgroundColor: '#EFE9F7' },
  pickDot: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: '#D9CFF0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  pickDotOn: { backgroundColor: C.primary, borderColor: C.primary },
  bubble: { maxWidth: '75%', borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  mine: { backgroundColor: '#E6DEFA', borderBottomRightRadius: 6 }, // soft lilac for my messages
  theirs: { backgroundColor: COLORS.card, borderWidth: 1.5, borderColor: COLORS.border, borderBottomLeftRadius: 6 },
  sender: { fontSize: 12, fontWeight: '800', color: C.accent, marginBottom: 2 },
  bubbleText: { fontSize: 15, color: COLORS.text, lineHeight: 20 },
  time: { fontSize: 10, color: COLORS.muted, alignSelf: 'flex-end', marginTop: 3 },

  // ---------- Location message ----------
  locCard: { flexDirection: 'row', gap: 10, minWidth: 210, paddingVertical: 2 },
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
  lockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 14,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    ...shadow,
  },
  lockedText: { fontSize: 13, color: COLORS.muted, fontWeight: '600' },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 20, paddingTop: 10 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: COLORS.text },
  sheetSub: { fontSize: 13, color: COLORS.muted, marginTop: 3 },
  sheetLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 16, marginBottom: 6 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  memberName: { flex: 1, fontSize: 15, fontWeight: '700', color: COLORS.text },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  reportPick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#FECACA',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  reportPickText: { fontSize: 12, fontWeight: '700', color: COLORS.danger },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 13, paddingHorizontal: 10, borderRadius: 16 },
  optionText: { fontSize: 16, fontWeight: '600' },
  optionDesc: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  cancelBtn: { marginTop: 10, backgroundColor: C.field, borderRadius: 999, paddingVertical: 14, alignItems: 'center' },
  cancelText: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  pillText: { fontSize: 11, fontWeight: '800' },
});