// components/notifications-screen.tsx
// The 🔔 list: buddy requests, follows, likes, comments, meetup invites and reminders.
import type { Tab } from '@/components/main-tabs';
import OpenMeetupsScreen from '@/components/open-meetups-screen';
import { supabase } from '@/lib/supabase';
import { C, Cloud, Dots, PopIn, Sky } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { BackHandler, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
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
  unreadBg: '#F6F3FF',
};

type IconName = keyof typeof Ionicons.glyphMap;

type Item = {
  notification_id: number;
  actor_id: string | null;
  type: string;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
  data?: { meetup_id?: string } | null;
  actor?: { username: string | null; profile_photo: string | null } | null;
};

const PAGE = 50;

// Icon + colour for each kind of notification
const LOOK: Record<string, { icon: IconName; color: string; bg: string }> = {
  match_request: { icon: 'people', color: '#5B21B6', bg: '#E8DDFB' },
  match_accepted: { icon: 'checkmark-circle', color: '#16A34A', bg: '#DCFCE7' },
  new_follower: { icon: 'person-add', color: '#2563EB', bg: '#DBEAFE' },
  follow_request: { icon: 'person-add-outline', color: '#2563EB', bg: '#DBEAFE' },
  follow_accepted: { icon: 'person', color: '#2563EB', bg: '#DBEAFE' },
  post_like: { icon: 'heart', color: '#E11D48', bg: '#FFE4E6' },
  post_comment: { icon: 'chatbubble', color: '#7C3AED', bg: '#EDE9FE' },
  meetup_invite: { icon: 'calendar', color: '#B45309', bg: '#FEF3C7' },
  meetup_reminder: { icon: 'alarm', color: '#B45309', bg: '#FEF3C7' },
  meetup_joined: { icon: 'people', color: '#16A34A', bg: '#DCFCE7' },
  meetup_cancelled: { icon: 'close-circle', color: '#DC2626', bg: '#FEE2E2' },
  meetup_cancelled_by_host: { icon: 'close-circle', color: '#DC2626', bg: '#FEE2E2' },
  meetup_left: { icon: 'exit-outline', color: '#B45309', bg: '#FEF3C7' },
  meetup_rate: { icon: 'star', color: '#F59E0B', bg: '#FEF3C7' },
};
const DEFAULT_LOOK = { icon: 'notifications' as IconName, color: COLORS.primary, bg: COLORS.primaryLight };

// Which tab to open when a notification is tapped
const GO_TO: Record<string, Tab> = {
  match_request: 'match',
  match_accepted: 'accepted',
  new_follower: 'profile',
  follow_request: 'profile',
  follow_accepted: 'profile',
  post_like: 'profile',
  post_comment: 'profile',
  meetup_rate: 'home', // the Rate your meetup card is on Home
};

// "now", "5m", "3h", "2d", "12 Nov"
function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString('en-MY', { day: 'numeric', month: 'short' });
}

export default function NotificationsScreen({
  onBack,
  onNavigate,
}: {
  onBack: () => void;
  onNavigate: (tab: Tab) => void;
}) {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [showOpen, setShowOpen] = useState(false); // other open meetups
  const [likeId, setLikeId] = useState<string | null>(null); // cancelled meetup to compare with

  // Android back button closes this page
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const load = async () => {
    const { data, error } = await supabase
      .from('notifications')
      .select('notification_id, actor_id, type, title, body, data, read_at, created_at')
      .order('created_at', { ascending: false })
      .limit(PAGE);
    if (error) {
      console.log('Notifications error:', error);
      return;
    }
    const list = (data ?? []) as Item[];

    // Profile photos of the people who did the action
    const ids = [...new Set(list.map((n) => n.actor_id).filter(Boolean))] as string[];
    if (ids.length) {
      const { data: users } = await supabase.from('users').select('user_id, username, profile_photo').in('user_id', ids);
      const byId = new Map<string, Item['actor']>((users ?? []).map((u: any) => [u.user_id, u]));
      list.forEach((n) => (n.actor = n.actor_id ? byId.get(n.actor_id) ?? null : null));
    }
    setItems(list);
  };

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      await load();
      setLoading(false);
      // The list stays highlighted for this visit, but the badge on Home clears
      await supabase.rpc('mark_notifications_read');

      // New notifications appear straight away while this page is open
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      channel = supabase
        .channel(`notifications-${user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}` },
          () => {
            load();
            supabase.rpc('mark_notifications_read');
          },
        )
        .subscribe();
    })();

    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const open = (n: Item) => {
    if (n.type === 'meetup_cancelled') {
      setLikeId(n.data?.meetup_id ?? null);
      setShowOpen(true); // nobody joined -> suggest similar meetups to join
      return;
    }
    const tab = GO_TO[n.type];
    if (tab) {
      onBack();
      onNavigate(tab);
    }
  };

  const Row = ({ n }: { n: Item }) => {
    const look = LOOK[n.type] ?? DEFAULT_LOOK;
    const unread = !n.read_at;
    return (
      <Pressable style={[styles.row, unread && styles.rowUnread]} onPress={() => open(n)}>
        <View>
          {n.actor?.profile_photo ? (
            <Image source={{ uri: n.actor.profile_photo }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, { backgroundColor: look.bg }]}>
              <Ionicons name={look.icon} size={22} color={look.color} />
            </View>
          )}
          {n.actor?.profile_photo ? (
            <View style={[styles.typeDot, { backgroundColor: look.color }]}>
              <Ionicons name={look.icon} size={10} color="#FFFFFF" />
            </View>
          ) : null}
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {n.title}
          </Text>
          <Text style={styles.body} numberOfLines={2}>
            {n.body}
          </Text>
        </View>

        <View style={styles.right}>
          <Text style={styles.time}>{timeAgo(n.created_at)}</Text>
          {unread && <View style={styles.unreadDot} />}
        </View>
      </Pressable>
    );
  };

  if (showOpen) {
    return (
      <OpenMeetupsScreen
        onBack={() => setShowOpen(false)}
        likeMeetupId={likeId}
        onFindMatch={() => {
          onBack();
          onNavigate('match');
        }}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* ---------- Sky header ---------- */}
      <Sky style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Cloud top={insets.top + 6} size={44} />
        <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </Pressable>
        <Text style={styles.headerTitle}>Notifications</Text>
      </Sky>

      {loading ? (
        <View style={{ marginTop: 40, alignItems: 'center' }}><Dots /></View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(n) => String(n.notification_id)}
          renderItem={({ item, index }) => <PopIn delay={Math.min(index, 6) * 60}><Row n={item} /></PopIn>}
          contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 30 }}
          onRefresh={refresh}
          refreshing={refreshing}
          ListEmptyComponent={
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons name="notifications-outline" size={30} color={COLORS.primary} />
              </View>
              <Text style={styles.emptyTitle}>No notifications yet</Text>
              <Text style={styles.emptyDesc}>
                Buddy requests, follows, likes, comments and meetup reminders will show up here.
              </Text>
            </View>
          }
        />
      )}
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

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.card,
    borderRadius: 20,
    padding: 12,
    borderWidth: 1.5,
    borderColor: COLORS.border,
  },
  rowUnread: { backgroundColor: COLORS.unreadBg, borderColor: COLORS.primaryLight },
  avatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  typeDot: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  title: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  body: { fontSize: 13, color: COLORS.muted, marginTop: 2, lineHeight: 18 },
  right: { alignItems: 'flex-end', gap: 6 },
  time: { fontSize: 11, color: COLORS.muted },
  unreadDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: C.accent },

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
});