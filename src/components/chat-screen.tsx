import ChatRoom, { ChatUser } from '@/components/chat-room';
import GroupChatRoom, { GroupChat } from '@/components/group-chat-room';
import type { Tab } from '@/components/main-tabs';
import { clearChatTarget, getChatTarget } from '@/lib/chat-target';
import { supabase } from '@/lib/supabase';
import { C, Cloud, Dots, PopIn, Sky } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

type ChatRow = {
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  is_verified: boolean;
  last_body: string | null;
  last_at: string | null;
  last_from_me: boolean | null;
  unread: number;
};

const timeLabel = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) {
    const h = d.getHours();
    return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

const shortDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export default function ChatScreen({
  onNavigate,
  onRoomChange,
}: {
  onNavigate: (tab: Tab) => void;
  onRoomChange?: (open: boolean) => void;
}) {
  const insets = useSafeAreaInsets();
  const [room, setRoom] = useState<ChatUser | null>(getChatTarget());
  const [groupRoom, setGroupRoom] = useState<GroupChat | null>(null);
  const [rows, setRows] = useState<ChatRow[]>([]);
  const [groups, setGroups] = useState<GroupChat[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  // Long-press to select chats ('dm:<user id>' or 'group:<meetup id>')
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const selecting = selected.size > 0;

  const load = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    setError('');
    const [direct, grp] = await Promise.all([supabase.rpc('get_chat_list'), supabase.rpc('get_my_group_chats')]);
    if (direct.error || grp.error) {
      console.log('Chat list error:', direct.error ?? grp.error);
      setError((direct.error ?? grp.error)?.message ?? 'Could not load chats.');
    } else {
      setRows((direct.data ?? []) as ChatRow[]);
      setGroups((grp.data ?? []) as GroupChat[]);
    }
    setLoading(false);
    setRefreshing(false);
  };

  // Opened from "Open Chat" on Accepted Matches
  useEffect(() => {
    clearChatTarget();
  }, []);

  // Hide the bottom navigation while a chat room is open
  useEffect(() => {
    onRoomChange?.(!!room || !!groupRoom);
  }, [room, groupRoom]);

  // Show the bottom navigation again when leaving the Chat tab
  useEffect(() => {
    return () => onRoomChange?.(false);
  }, []);

  // Load list + listen for new messages
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    load();

    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || !active) return;
      channel = supabase
        .channel(`chat-list-${user.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: `receiver_id=eq.${user.id}` },
          () => load()
        )
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' }, () => load())
        .subscribe();
    })();

    return () => {
      active = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  // Android back button: leave select mode first
  useEffect(() => {
    if (!selecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected(new Set());
      return true;
    });
    return () => sub.remove();
  }, [selecting]);

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Delete = clear messages for me + hide from my list (comes back if a new message arrives)
  const deleteSelected = () => {
    const n = selected.size;
    Alert.alert(
      `Delete ${n} ${n === 1 ? 'chat' : 'chats'}?`,
      'Messages will be removed for you only. If someone sends a new message, the chat will show again. You will still be in the meetup.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            const keys = [...selected];
            const results = await Promise.all(keys.map((k) => supabase.rpc('clear_chat', { p_key: k })));
            setDeleting(false);
            const failed = results.find((r) => r.error);
            if (failed?.error) Alert.alert('Some chats could not be deleted', failed.error.message);
            setSelected(new Set());
            load();
          },
        },
      ],
    );
  };

  if (room) {
    return (
      <ChatRoom
        other={room}
        onBack={() => {
          setRoom(null);
          load();
        }}
      />
    );
  }

  if (groupRoom) {
    return (
      <GroupChatRoom
        group={groupRoom}
        onBack={() => {
          setGroupRoom(null);
          load();
        }}
      />
    );
  }

  const Avatar = ({ r }: { r: ChatRow }) =>
    r.profile_photo ? (
      <Image source={{ uri: r.profile_photo }} style={styles.avatar} />
    ) : (
      <View style={[styles.avatar, { backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }]}>
        <Ionicons name="person" size={24} color="#5B21B6" />
      </View>
    );

  const Check = ({ on }: { on: boolean }) => (
    <View style={[styles.check, on && styles.checkOn]}>{on && <Ionicons name="checkmark" size={14} color="#FFFFFF" />}</View>
  );

  const Row = ({ r }: { r: ChatRow }) => {
    const key = `dm:${r.user_id}`;
    const isSel = selected.has(key);
    const unread = r.unread > 0;
    const preview = r.last_body ? `${r.last_from_me ? 'You: ' : ''}${r.last_body}` : 'Say hello to start planning';
    return (
      <Pressable
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: COLORS.bg }, isSel && styles.rowSelected]}
        onPress={() =>
          selecting ? toggle(key) : setRoom({ user_id: r.user_id, username: r.username, profile_photo: r.profile_photo })
        }
        onLongPress={() => toggle(key)}
        delayLongPress={350}
      >
        <View>
          <Avatar r={r} />
          {selecting && <Check on={isSel} />}
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.rowTop}>
            <View style={styles.nameWrap}>
              <Text style={styles.name} numberOfLines={1}>
                {r.username ?? 'Traveller'}
              </Text>
              {r.is_verified && <Ionicons name="shield-checkmark" size={14} color={C.success} />}
            </View>
            <Text style={[styles.time, unread && { color: C.accent, fontWeight: '700' }]}>{timeLabel(r.last_at)}</Text>
          </View>
          <View style={styles.rowBottom}>
            <Text
              style={[styles.preview, !r.last_body && { fontStyle: 'italic' }, unread && { color: COLORS.text, fontWeight: '700' }]}
              numberOfLines={1}
            >
              {preview}
            </Text>
            {unread && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{r.unread > 99 ? '99+' : r.unread}</Text>
              </View>
            )}
          </View>
        </View>
      </Pressable>
    );
  };

  const GroupRow = ({ g }: { g: GroupChat }) => {
    const key = `group:${g.meetup_id}`;
    const isSel = selected.has(key);
    const invited = g.my_status === 'invited';
    const preview = g.last_body
      ? `${g.last_from_me ? 'You' : g.last_sender ?? 'Someone'}: ${g.last_body}`
      : `${g.activity_type} · ${shortDate(g.meetup_at)} · ${g.member_count} members`;
    return (
      <Pressable
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: COLORS.bg }, isSel && styles.rowSelected]}
        onPress={() => (selecting ? toggle(key) : setGroupRoom(g))}
        onLongPress={() => toggle(key)}
        delayLongPress={350}
      >
        <View>
          <View style={styles.groupAvatar}>
            <Ionicons name="people" size={24} color={C.skyText} />
          </View>
          {selecting && <Check on={isSel} />}
        </View>
        <View style={{ flex: 1 }}>
          <View style={styles.rowTop}>
            <Text style={styles.name} numberOfLines={1}>
              {g.title}
            </Text>
            <Text style={styles.time}>{timeLabel(g.last_at)}</Text>
          </View>
          <View style={styles.rowBottom}>
            <Text style={[styles.preview, invited && { color: COLORS.text, fontWeight: '700' }]} numberOfLines={1}>
              {preview}
            </Text>
            {invited && (
              <View style={styles.invitePill}>
                <Text style={styles.invitePillText}>Invited</Text>
              </View>
            )}
          </View>
        </View>
      </Pressable>
    );
  };

  let body;
  if (loading) {
    body = (
      <View style={styles.message}>
        <Dots />
      </View>
    );
  } else if (error) {
    body = (
      <View style={styles.message}>
        <View style={styles.messageIcon}>
          <Ionicons name="cloud-offline-outline" size={34} color="#5B21B6" />
        </View>
        <Text style={styles.messageTitle}>Something went wrong</Text>
        <Text style={styles.messageDesc}>{error}</Text>
        <Pressable style={styles.primaryBtn} onPress={() => load()}>
          <Text style={styles.primaryBtnText}>Try Again</Text>
        </Pressable>
      </View>
    );
  } else if (rows.length === 0 && groups.length === 0) {
    body = (
      <ScrollView
        contentContainerStyle={styles.message}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        <View style={styles.messageIcon}>
          <Ionicons name="chatbubbles-outline" size={34} color="#5B21B6" />
        </View>
        <Text style={styles.messageTitle}>No chats yet</Text>
        <Text style={styles.messageDesc}>You can chat once you and another traveller accept each other.</Text>
        <Pressable style={styles.primaryBtn} onPress={() => onNavigate('match')}>
          <Text style={styles.primaryBtnText}>Find Match</Text>
        </Pressable>
      </ScrollView>
    );
  } else {
    body = (
      <ScrollView refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}>
        {groups.length > 0 && (
          <>
            <Text style={styles.section}>Group meetups</Text>
            {groups.map((g, i) => (
              <PopIn key={g.meetup_id} delay={Math.min(i, 6) * 60}>
                <GroupRow g={g} />
                <View style={styles.separator} />
              </PopIn>
            ))}
          </>
        )}
        {rows.length > 0 && (
          <>
            <Text style={styles.section}>Travel matches</Text>
            {rows.map((r, i) => (
              <PopIn key={r.user_id} delay={Math.min(i + groups.length, 8) * 60}>
                <Row r={r} />
                <View style={styles.separator} />
              </PopIn>
            ))}
          </>
        )}
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.card }}>
      <Sky style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <Cloud top={insets.top + 6} size={44} />
        {selecting ? (
          <View style={styles.selectBar}>
            <Pressable onPress={() => setSelected(new Set())} hitSlop={10}>
              <Ionicons name="close" size={26} color={COLORS.text} />
            </Pressable>
            <Text style={styles.selectText}>{selected.size} selected</Text>
            <Pressable onPress={deleteSelected} hitSlop={10} disabled={deleting} style={styles.selectDelete}>
              {deleting ? <ActivityIndicator color="#FFFFFF" /> : <Ionicons name="trash-outline" size={22} color="#FFFFFF" />}
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={styles.title}>Chats</Text>
            <Text style={styles.subtitle}>Talk and plan trips with your travel matches · hold a chat to delete</Text>
          </>
        )}
      </Sky>
      <View style={{ flex: 1 }}>{body}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingBottom: 20,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 13, color: COLORS.muted, marginTop: 4, fontWeight: '600' },

  section: {
    fontSize: 13,
    fontWeight: '800',
    color: C.faint,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  groupAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: C.skySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  nameWrap: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  name: { fontSize: 16, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  time: { fontSize: 12, color: COLORS.muted },
  rowBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 3 },
  preview: { flex: 1, fontSize: 14, color: COLORS.muted },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  invitePill: { backgroundColor: COLORS.warnBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  invitePillText: { fontSize: 11, fontWeight: '800', color: COLORS.warn },
  separator: { height: 1, backgroundColor: COLORS.border, marginLeft: 80 },
  rowSelected: { backgroundColor: '#F6F3FF' },
  check: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    backgroundColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: COLORS.primary },
  selectBar: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 50 },
  selectText: { flex: 1, fontSize: 20, fontWeight: '800', color: COLORS.text },
  selectDelete: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },

  message: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: COLORS.bg },
  messageIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  messageTitle: { fontSize: 19, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  messageDesc: { fontSize: 14, color: COLORS.muted, textAlign: 'center', marginTop: 6, lineHeight: 21 },
  primaryBtn: { backgroundColor: COLORS.primary, borderRadius: 999, paddingVertical: 14, paddingHorizontal: 30, marginTop: 20 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 15 },
});