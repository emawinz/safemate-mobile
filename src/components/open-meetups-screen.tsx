// components/open-meetups-screen.tsx
// Group meetups you can still join (before the cut-off): your invites and your travel
// buddies' meetups. Joining is always your choice.
import CreateMeetupScreen from '@/components/create-meetup-screen';
import GroupChatRoom, { GroupChat } from '@/components/group-chat-room';
import ReportSheet from '@/components/report-sheet';
import { getCurrentArea } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { C, Cloud, Dots, PopIn, Sky, shadow } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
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

type Meetup = {
  meetup_id: string;
  title: string;
  activity_type: string | null;
  meetup_at: string;
  join_closes_at: string;
  place_name: string | null;
  place_address: string | null;
  host_id: string;
  host_username: string | null;
  host_photo: string | null;
  going_count: number;
  distance_km: number | null;
  host_trust: number;
  i_am_invited: boolean;
  is_buddy: boolean;
  match_activity: boolean;
  match_time: boolean;
  match_day: boolean;
  match_near: boolean;
  km_from_place: number | null;
  similarity: number;
};

// My own upcoming meetups ("You're hosting")
type Hosted = {
  meetup_id: string;
  title: string;
  activity_type: string | null;
  meetup_at: string;
  join_closes_at: string;
  place_name: string | null;
  status: string;
  going_count: number;
  member_count: number;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const when = (iso: string) => {
  const d = new Date(iso);
  let h = d.getHours();
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`;
};

// "closes in 25 min" / "closes in 2h 10m"
const closesIn = (iso: string) => {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60000));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return m ? `${h}h ${m}m` : `${h}h`;
  return `${Math.floor(h / 24)}d`;
};

export default function OpenMeetupsScreen({
  onBack,
  onFindMatch,
  likeMeetupId = null,
}: {
  onBack: () => void;
  onFindMatch?: () => void; // open Find Match to get more travel buddies
  likeMeetupId?: string | null; // the cancelled meetup: rank others by how similar they are
}) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Meetup[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [joining, setJoining] = useState<string | null>(null);
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const [reporting, setReporting] = useState<Meetup | null>(null);
  const [creating, setCreating] = useState(false);
  const [hosted, setHosted] = useState<Hosted[]>([]);
  const [openChat, setOpenChat] = useState<GroupChat | null>(null); // open my meetup's group chat

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (openChat) return false; // the group chat handles its own back button
      if (creating) setCreating(false);
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, creating, openChat]);

  const load = async (pos = here) => {
    const { data, error } = await supabase.rpc('get_open_meetups', {
      p_near_lat: pos?.lat ?? null,
      p_near_lng: pos?.lng ?? null,
      p_radius_km: 30,
      p_like_meetup: likeMeetupId,
    });
    if (error) console.log('Open meetups error:', error);
    setItems((data ?? []) as Meetup[]);

    // My own meetups, so the host doesn't forget them
    const { data: mine, error: mineErr } = await supabase.rpc('get_my_hosted_meetups');
    if (mineErr) console.log('Hosted meetups error:', mineErr);
    setHosted((mine ?? []) as Hosted[]);
  };

  useEffect(() => {
    (async () => {
      let pos: { lat: number; lng: number } | null = null;
      try {
        const loc = await getCurrentArea();
        pos = { lat: loc.latitude, lng: loc.longitude };
        setHere(pos);
      } catch {
        // no location: list still works, just without distance
      }
      await load(pos);
      setLoading(false);
    })();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const join = async (m: Meetup) => {
    setJoining(m.meetup_id);
    const { error } = await supabase.rpc('join_open_meetup', { p_meetup: m.meetup_id });
    setJoining(null);
    if (error) {
      Alert.alert('Could not join', error.message);
      load();
      return;
    }
    setItems((list) => list.filter((x) => x.meetup_id !== m.meetup_id));
    Alert.alert('You joined! 🎉', `"${m.title}" is now in your Chat. Say hi to the group.`);
  };

  // ---------- Open my meetup's group chat ----------
  if (openChat) {
    return (
      <GroupChatRoom
        group={openChat}
        onBack={() => {
          setOpenChat(null);
          load();
        }}
      />
    );
  }

  // ---------- Create a new meetup from here ----------
  if (creating) {
    return (
      <CreateMeetupScreen
        onClose={() => setCreating(false)}
        onCreated={() => {
          setCreating(false);
          load();
        }}
      />
    );
  }

  const WhyChip = ({ text }: { text: string }) => (
    <View style={styles.whyChip}>
      <Ionicons name="checkmark" size={12} color="#166534" />
      <Text style={styles.whyText}>{text}</Text>
    </View>
  );

  const similarCount = items.filter((m) => m.similarity > 0).length;

  const openHosted = (h: Hosted) =>
    setOpenChat({
      meetup_id: h.meetup_id,
      title: h.title,
      activity_type: h.activity_type ?? '',
      meetup_at: h.meetup_at,
      place_name: h.place_name ?? '',
      status: h.status,
      my_role: 'host',
      my_status: 'joined',
      member_count: h.member_count,
      last_body: null,
      last_sender: null,
      last_from_me: null,
      last_at: null,
    });

  // ---------- "You're hosting" card (my own meetup) ----------
  const HostedCard = ({ h }: { h: Hosted }) => {
    const open = new Date(h.join_closes_at).getTime() > Date.now();
    return (
      <Pressable
        style={({ pressed }) => [styles.hostCard, pressed && { opacity: 0.85 }]}
        onPress={() => openHosted(h)}
      >
        <View style={styles.topRow}>
          <View style={styles.hostingTag}>
            <Ionicons name="star" size={11} color="#FFFFFF" />
            <Text style={styles.hostingText}>You're hosting</Text>
          </View>
          <View style={{ flex: 1 }} />
          <Text style={styles.openChat}>Open chat</Text>
          <Ionicons name="chevron-forward" size={16} color={COLORS.primary} />
        </View>
        <Text style={styles.title} numberOfLines={1}>
          {h.title}
        </Text>
        <View style={styles.infoRow}>
          <Ionicons name="calendar-outline" size={15} color={COLORS.muted} />
          <Text style={styles.infoText}>{when(h.meetup_at)}</Text>
        </View>
        {h.place_name ? (
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={15} color={COLORS.muted} />
            <Text style={styles.infoText} numberOfLines={1}>
              {h.place_name}
            </Text>
          </View>
        ) : null}
        <View style={styles.bottomRow}>
          <View style={styles.goingTag}>
            <Ionicons name="people-outline" size={13} color={COLORS.primary} />
            <Text style={styles.goingText}>
              {h.going_count === 0 ? 'Nobody joined yet' : `${h.going_count} joined`}
            </Text>
          </View>
          <View style={[styles.closeTag, { flex: 0 }]}>
            <Ionicons name="hourglass-outline" size={13} color={COLORS.warn} />
            <Text style={styles.closeText}>{open ? `Closes in ${closesIn(h.join_closes_at)}` : 'Joining closed'}</Text>
          </View>
        </View>
      </Pressable>
    );
  };

  const Card = ({ m }: { m: Meetup }) => (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.tagRow}>
          {m.i_am_invited ? (
            <View style={styles.invitedTag}>
              <Ionicons name="mail-outline" size={12} color={COLORS.primary} />
              <Text style={styles.invitedText}>You were invited</Text>
            </View>
          ) : m.is_buddy ? (
            <View style={styles.invitedTag}>
              <Ionicons name="people-outline" size={12} color={COLORS.primary} />
              <Text style={styles.invitedText}>Travel buddy</Text>
            </View>
          ) : (
            <View style={[styles.invitedTag, { backgroundColor: C.skySoft }]}>
              <Ionicons name="earth-outline" size={12} color={C.skyText} />
              <Text style={[styles.invitedText, { color: C.skyText }]}>Public · verified host</Text>
            </View>
          )}
        </View>
        <Pressable onPress={() => setReporting(m)} hitSlop={10} style={styles.reportBtn}>
          <Ionicons name="flag-outline" size={15} color={COLORS.muted} />
          <Text style={styles.reportText}>Report</Text>
        </Pressable>
      </View>
      <Text style={styles.title} numberOfLines={1}>
        {m.title}
      </Text>
      {m.activity_type ? <Text style={styles.activity}>{m.activity_type}</Text> : null}

      <View style={styles.infoRow}>
        <Ionicons name="calendar-outline" size={15} color={COLORS.muted} />
        <Text style={styles.infoText}>{when(m.meetup_at)}</Text>
      </View>
      <View style={styles.infoRow}>
        <Ionicons name="location-outline" size={15} color={COLORS.muted} />
        <Text style={styles.infoText} numberOfLines={1}>
          {[m.place_name, m.distance_km !== null ? `${m.distance_km.toFixed(1)} km away` : null]
            .filter(Boolean)
            .join('  ·  ')}
        </Text>
      </View>

      {likeMeetupId && m.similarity > 0 && (
        <View style={styles.whyRow}>
          {m.match_activity && <WhyChip text="Same activity" />}
          {m.match_time ? <WhyChip text="Close in time" /> : m.match_day ? <WhyChip text="Same day" /> : null}
          {m.match_near && (
            <WhyChip text={m.km_from_place !== null && m.km_from_place < 1 ? 'Same area' : `${m.km_from_place?.toFixed(1)} km from your place`} />
          )}
        </View>
      )}

      <View style={styles.hostRow}>
        {m.host_photo ? (
          <Image source={{ uri: m.host_photo }} style={styles.hostAvatar} />
        ) : (
          <View style={[styles.hostAvatar, styles.hostEmpty]}>
            <Ionicons name="person" size={12} color={COLORS.muted} />
          </View>
        )}
        <Text style={styles.hostText} numberOfLines={1}>
          by @{m.host_username ?? 'traveller'} · 🛡 Trust {m.host_trust} · {m.going_count} going
        </Text>
      </View>

      <View style={styles.bottomRow}>
        <View style={styles.closeTag}>
          <Ionicons name="hourglass-outline" size={13} color={COLORS.warn} />
          <Text style={styles.closeText}>Joining closes in {closesIn(m.join_closes_at)}</Text>
        </View>
        <Pressable
          style={[styles.joinBtn, joining === m.meetup_id && { opacity: 0.7 }]}
          onPress={() => join(m)}
          disabled={!!joining}
        >
          {joining === m.meetup_id ? (
            <ActivityIndicator color="#FFFFFF" size="small" />
          ) : (
            <Text style={styles.joinText}>Join</Text>
          )}
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <Sky style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Cloud top={insets.top + 6} size={44} />
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle}>Open Meetups</Text>
          <Text style={styles.headerSub}>From your travel buddies · still open to join</Text>
        </View>
      </Sky>

      {loading ? (
        <View style={{ marginTop: 40, alignItems: 'center' }}><Dots /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(m) => m.meetup_id}
          renderItem={({ item, index }) => <PopIn delay={Math.min(index, 6) * 60}><Card m={item} /></PopIn>}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 30 }}
          onRefresh={refresh}
          refreshing={refreshing}
          ListHeaderComponent={
            <View style={{ gap: 12 }}>
              {/* My own meetups first, so I don't forget them */}
              {hosted.length > 0 && (
                <>
                  <Text style={styles.sectionTitle}>Your meetups</Text>
                  {hosted.map((h) => (
                    <HostedCard key={h.meetup_id} h={h} />
                  ))}
                  <Text style={[styles.sectionTitle, { marginTop: 6 }]}>From your travel buddies</Text>
                </>
              )}
              {likeMeetupId && items.length > 0 ? (
                <View style={styles.likeNote}>
                  <Ionicons name={similarCount > 0 ? 'sparkles-outline' : 'information-circle-outline'} size={18} color={COLORS.primary} />
                  <Text style={styles.likeText}>
                    {similarCount > 0
                      ? `Your meetup was cancelled. ${similarCount} ${similarCount === 1 ? 'meetup is' : 'meetups are'} similar to yours (activity, time or place). Joining is up to you.`
                      : 'Your meetup was cancelled. No similar meetups right now, but here are other open ones. You can also create a new meetup.'}
                  </Text>
                </View>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="people-outline" size={30} color={COLORS.primary} />
              </View>
              <Text style={styles.emptyTitle}>No open meetups from your buddies</Text>
              <Text style={styles.emptyDesc}>
                Find more travel buddies who match your vibe, or plan a new meetup at another time.
              </Text>
              {onFindMatch ? (
                <Pressable style={styles.emptyPrimary} onPress={onFindMatch}>
                  <Ionicons name="people-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.emptyPrimaryText}>Find More Travel Buddies</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.emptySecondary} onPress={() => setCreating(true)}>
                <Ionicons name="add-circle-outline" size={18} color={COLORS.primary} />
                <Text style={styles.emptySecondaryText}>Create a New Meetup</Text>
              </Pressable>
            </View>
          }
        />
      )}

      <ReportSheet
        visible={!!reporting}
        userId={reporting?.host_id ?? null}
        username={reporting?.host_username}
        meetupId={reporting?.meetup_id ?? null}
        onClose={() => setReporting(null)}
        onDone={() => load()}
      />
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
  headerTitle: { fontSize: 24, fontWeight: '800', color: COLORS.text },
  headerSub: { fontSize: 12, color: COLORS.muted, fontWeight: '600', marginTop: 2 },

  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  hostCard: {
    backgroundColor: '#F6F3FF',
    borderRadius: 24,
    padding: 16,
    borderWidth: 1.5,
    borderColor: '#D9CFF0',
  },
  hostingTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primary,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  hostingText: { fontSize: 11, fontWeight: '700', color: '#FFFFFF' },
  openChat: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  goingTag: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  goingText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 24,
    padding: 16,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    ...shadow,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  tagRow: { flex: 1, flexDirection: 'row' },
  reportBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  reportText: { fontSize: 12, color: COLORS.muted, fontWeight: '600' },
  invitedTag: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  invitedText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  activity: { fontSize: 13, color: C.accent, fontWeight: '700', marginTop: 2 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  infoText: { flex: 1, fontSize: 13, color: COLORS.text },
  whyRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  whyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  whyText: { fontSize: 11, fontWeight: '700', color: '#166534' },
  likeNote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    backgroundColor: COLORS.primaryLight,
    borderRadius: 20,
    padding: 14,
  },
  likeText: { flex: 1, fontSize: 13, color: COLORS.primary, fontWeight: '600', lineHeight: 18 },
  hostRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  hostAvatar: { width: 24, height: 24, borderRadius: 12 },
  hostEmpty: { backgroundColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  hostText: { flex: 1, fontSize: 13, color: COLORS.muted },
  bottomRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },
  closeTag: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.warnBg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  closeText: { fontSize: 12, fontWeight: '700', color: COLORS.warn },
  joinBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingHorizontal: 24,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },

  empty: { alignItems: 'center', paddingVertical: 50, paddingHorizontal: 24 },
  emptyIcon: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  emptyDesc: { fontSize: 13, color: COLORS.muted, textAlign: 'center', marginTop: 4, lineHeight: 19 },
  emptyPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'stretch',
    height: 52,
    borderRadius: 999,
    backgroundColor: COLORS.primary,
    marginTop: 20,
  },
  emptyPrimaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  emptySecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    alignSelf: 'stretch',
    height: 52,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.primary,
    marginTop: 10,
  },
  emptySecondaryText: { color: COLORS.primary, fontSize: 15, fontWeight: '700' },
});