import CreateMeetupScreen from '@/components/create-meetup-screen';
import type { Tab } from '@/components/main-tabs';
import ReportSheet from '@/components/report-sheet';
import { setChatTarget } from '@/lib/chat-target';
import { supabase } from '@/lib/supabase';
import { trustLevel } from '@/lib/trust';
import { Bar, C, Cloud, Dots, PopIn, Sky } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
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
  barBg: C.border,
  danger: C.danger,
  citizen: '#1D4ED8',
  citizenBg: '#DBEAFE',
};

type IconName = keyof typeof Ionicons.glyphMap;

type Buddy = {
  match_id: string;
  user_id: string;
  username: string | null;
  name: string | null;
  age: number | null;
  gender: string | null;
  language: string | null;
  bio: string | null;
  profile_photo: string | null;
  travel_style: string | null;
  trust_score: number;
  is_verified: boolean;
  is_citizen: boolean;
  nature_score: number | null;
  food_score: number | null;
  culture_score: number | null;
  adventure_score: number | null;
  similarity: number | null;
};

const STYLE_ICON: Record<string, IconName> = {
  'Nature Lover': 'leaf-outline',
  'Food Explorer': 'restaurant-outline',
  'Culture Seeker': 'library-outline',
  'Adventure Seeker': 'trail-sign-outline',
};

export default function AcceptedScreen({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [buddies, setBuddies] = useState<Buddy[]>([]);
  const [selected, setSelected] = useState<Buddy | null>(null);
  const [menuFor, setMenuFor] = useState<Buddy | null>(null);
  const [confirmFor, setConfirmFor] = useState<Buddy | null>(null);
  const [reportFor, setReportFor] = useState<Buddy | null>(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    const { data, error } = await supabase.rpc('get_accepted_matches');
    if (error) {
      console.log('Accepted matches error:', error);
      setError(error.message);
    } else {
      setBuddies((data ?? []) as Buddy[]);
    }
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => {
    load();
  }, []);

  const unmatch = async (b: Buddy) => {
    setBusy(true);
    const { error } = await supabase.rpc('unmatch', { p_other: b.user_id });
    setBusy(false);
    setConfirmFor(null);
    if (error) {
      Alert.alert('Something went wrong', error.message);
      return;
    }
    setBuddies((prev) => prev.filter((x) => x.user_id !== b.user_id));
  };

  // Flag button: close details first, then open the safety sheet
  const openSafetyMenu = (b: Buddy) => {
    if (selected) {
      setSelected(null);
      setTimeout(() => setMenuFor(b), 300);
    } else {
      setMenuFor(b);
    }
  };

  // Report: close the safety sheet first, then open the report form
  const askReport = () => {
    const b = menuFor;
    setMenuFor(null);
    setTimeout(() => setReportFor(b), 300);
  };

  const askUnmatch = () => {
    const b = menuFor;
    setMenuFor(null);
    setTimeout(() => setConfirmFor(b), 300);
  };

  // Open Chat: remember who to chat with, then go to the Chat tab
  const openChat = (b: Buddy) => {
    setSelected(null);
    setChatTarget({ user_id: b.user_id, username: b.username, profile_photo: b.profile_photo });
    onNavigate('chat');
  };

  // ---------- Small pieces ----------
  const Avatar = ({ b, size }: { b: Buddy; size: number }) =>
    b.profile_photo ? (
      <Image source={{ uri: b.profile_photo }} style={{ width: size, height: size, borderRadius: size / 2 }} />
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

  const TrustBadge = ({ score }: { score: number }) => {
    const level = trustLevel(score);
    return (
      <View style={[styles.pill, { backgroundColor: level.bg }]}>
        <Ionicons name="shield-checkmark" size={12} color={level.color} />
        <Text style={[styles.pillText, { color: level.color }]}>{score}</Text>
      </View>
    );
  };

 

  const StyleTag = ({ style }: { style: string }) => (
    <View style={styles.styleTag}>
      <Ionicons name={STYLE_ICON[style] ?? 'compass-outline'} size={12} color={COLORS.primary} />
      <Text style={styles.styleTagText}>{style}</Text>
    </View>
  );

  const Card = ({ b }: { b: Buddy }) => (
    <View style={styles.card}>
      <Pressable style={styles.cardTop} onPress={() => setSelected(b)}>
        <Avatar b={b} size={58} />
        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text style={styles.name} numberOfLines={1}>
              {b.username ?? 'Traveller'}
              {b.age ? `, ${b.age}` : ''}
            </Text>
            {b.similarity !== null && (
              <View style={styles.matchRow}>
                <Ionicons name="heart-outline" size={14} color={COLORS.primary} />
                <Text style={styles.matchText}>{b.similarity}%</Text>
              </View>
            )}
          </View>
          <View style={styles.tagRow}>
            {b.travel_style && <StyleTag style={b.travel_style} />}
            <TrustBadge score={b.trust_score} />
            
          </View>
        </View>
      </Pressable>

      <View style={styles.divider} />

      <View style={styles.actionRow}>
        <Pressable style={({ pressed }) => [styles.chatButton, pressed && { opacity: 0.85 }]} onPress={() => openChat(b)}>
          <Ionicons name="chatbubble-outline" size={17} color="#FFFFFF" />
          <Text style={styles.chatButtonText}>Open Chat</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.flagButton, pressed && { opacity: 0.6 }]}
          onPress={() => openSafetyMenu(b)}
          hitSlop={6}
        >
          <Ionicons name="flag-outline" size={18} color={COLORS.muted} />
        </Pressable>
      </View>
    </View>
  );

  // ---------- Body ----------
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
          <Ionicons name="cloud-offline-outline" size={34} color={COLORS.primary} />
        </View>
        <Text style={styles.messageTitle}>Something went wrong</Text>
        <Text style={styles.messageDesc}>{error}</Text>
        <Pressable style={styles.primaryBtn} onPress={() => load()}>
          <Text style={styles.primaryBtnText}>Try Again</Text>
        </Pressable>
      </View>
    );
  } else if (buddies.length === 0) {
    body = (
      <ScrollView
        contentContainerStyle={styles.message}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      >
        <View style={styles.messageIcon}>
          <Ionicons name="people-outline" size={34} color={COLORS.primary} />
        </View>
        <Text style={styles.messageTitle}>No travel matches yet</Text>
        <Text style={styles.messageDesc}>
          When you and another traveller both accept each other, they will appear here.
        </Text>
        <Pressable style={styles.primaryBtn} onPress={() => onNavigate('match')}>
          <Text style={styles.primaryBtnText}>Find Match</Text>
        </Pressable>
      </ScrollView>
    );
  } else {
    body = (
      <FlatList
        data={buddies}
        keyExtractor={(b) => b.user_id}
        renderItem={({ item, index }) => (
          <PopIn delay={Math.min(index, 6) * 70}>
            <Card b={item} />
          </PopIn>
        )}
        contentContainerStyle={{ padding: 16, paddingBottom: 30, gap: 12 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} />}
      />
    );
  }

  // ---------- Open Create Group Meetup page ----------
  if (creating) {
    return <CreateMeetupScreen onClose={() => setCreating(false)} />;
  }

  const sel = selected;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* ---------- Green header ---------- */}
      <Sky style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <Cloud top={insets.top + 6} size={44} />
        <Text style={styles.title}>Accepted Matches</Text>
        <Text style={styles.subtitle}>
          {buddies.length > 0
            ? `${buddies.length} travel ${buddies.length === 1 ? 'match' : 'matches'} `
            : 'Travel matches you can start exploring with'}
        </Text>
        {buddies.length > 0 && (
          <Pressable
            style={({ pressed }) => [styles.meetupBtn, pressed && { opacity: 0.85 }]}
            onPress={() => setCreating(true)}
          >
            <Ionicons name="people" size={18} color="#FFFFFF" />
            <Text style={styles.meetupBtnText}>Create Group Meetup</Text>
            <Ionicons name="add-circle" size={18} color="#FFFFFF" />
          </Pressable>
        )}
      </Sky>

      <View style={{ flex: 1 }}>{body}</View>

      {/* ---------- Match details ---------- */}
      <Modal visible={!!sel} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setSelected(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20, maxHeight: '88%' }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            {sel && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ alignItems: 'center' }}>
                  <Avatar b={sel} size={104} />
                  <Text style={[styles.name, { fontSize: 22, marginTop: 12 }]}>
                    {sel.username ?? 'Traveller'}
                    {sel.age ? `, ${sel.age}` : ''}
                  </Text>
                  <View style={[styles.tagRow, { justifyContent: 'center' }]}>
                    {sel.is_verified && (
                      <View style={[styles.pill, { backgroundColor: '#DCFCE7' }]}>
                        <Ionicons name="shield-checkmark" size={12} color="#166534" />
                        <Text style={[styles.pillText, { color: '#166534' }]}>Verified</Text>
                      </View>
                    )}
                    
                    <TrustBadge score={sel.trust_score} />
                  </View>
                  {sel.similarity !== null && (
                    <View style={styles.bigMatch}>
                      <Text style={styles.bigMatchValue}>{sel.similarity}%</Text>
                      <Text style={styles.bigMatchLabel}>vibe match</Text>
                    </View>
                  )}
                </View>

                <View style={styles.detailBox}>
                  {[
                    ['person-outline', 'Gender', sel.gender ?? '-'],
                    ['globe-outline', 'Languages', sel.language ?? '-'],
                    ['compass-outline', 'Travel style', sel.travel_style ?? '-'],
                  ].map(([icon, label, value]) => (
                    <View key={label} style={styles.detailRow}>
                      <Ionicons name={icon as IconName} size={16} color={COLORS.primary} />
                      <Text style={styles.detailLabel}>{label}</Text>
                      <Text style={styles.detailValue}>{value}</Text>
                    </View>
                  ))}
                </View>

                {sel.bio ? <Text style={styles.bio}>{sel.bio}</Text> : null}

                <Text style={styles.mixTitle}>Travel mix</Text>
                {[
                  { label: '🌿 Nature', value: sel.nature_score ?? 0, color: '#84CC16' },
                  { label: '🍜 Food', value: sel.food_score ?? 0, color: '#FB7185' },
                  { label: '🏛️ Culture', value: sel.culture_score ?? 0, color: '#A78BFA' },
                  { label: '🧗 Adventure', value: sel.adventure_score ?? 0, color: '#38BDF8' },
                ].map((v, i) => (
                  <View key={v.label} style={{ marginTop: 8 }}>
                    <View style={styles.mixRow}>
                      <Text style={styles.mixLabel}>{v.label}</Text>
                      <Text style={styles.mixValue}>{v.value}%</Text>
                    </View>
                    <View style={{ marginTop: 5 }}>
                      <Bar value={v.value / 100} color={v.color} height={7} delay={200 + i * 120} />
                    </View>
                  </View>
                ))}

                <View style={[styles.actionRow, { marginTop: 22 }]}>
                  <Pressable style={styles.chatButton} onPress={() => openChat(sel)}>
                    <Ionicons name="chatbubble-outline" size={17} color="#FFFFFF" />
                    <Text style={styles.chatButtonText}>Open Chat</Text>
                  </Pressable>
                  <Pressable style={styles.flagButton} onPress={() => openSafetyMenu(sel)}>
                    <Ionicons name="flag-outline" size={18} color={COLORS.muted} />
                  </Pressable>
                </View>
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Safety sheet (flag button) ---------- */}
      <Modal visible={!!menuFor} transparent animationType="slide" onRequestClose={() => setMenuFor(null)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setMenuFor(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            {menuFor && (
              <>
                <View style={styles.menuHead}>
                  <Avatar b={menuFor} size={48} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuName}>{menuFor.username ?? 'Traveller'}</Text>
                    <Text style={styles.menuSub}>Safety options</Text>
                  </View>
                </View>

                <Pressable
                  style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: '#FFFBEB' }]}
                  onPress={askReport}
                >
                  <View style={[styles.menuIcon, { backgroundColor: '#FEF3C7' }]}>
                    <Ionicons name="flag-outline" size={20} color="#B45309" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuTitle}>Report user</Text>
                    <Text style={styles.menuDesc}>Tell us if this traveller made you feel unsafe</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
                </Pressable>

                <Pressable
                  style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: '#FEF2F2' }]}
                  onPress={askUnmatch}
                >
                  <View style={[styles.menuIcon, { backgroundColor: '#FEE2E2' }]}>
                    <Ionicons name="person-remove-outline" size={20} color={COLORS.danger} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: COLORS.danger }]}>Unmatch</Text>
                    <Text style={styles.menuDesc}>Remove from your travel matches</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
                </Pressable>

                <Pressable style={styles.cancelBtn} onPress={() => setMenuFor(null)}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Report user ---------- */}
      <ReportSheet
        visible={!!reportFor}
        userId={reportFor?.user_id ?? null}
        username={reportFor?.username}
        onClose={() => setReportFor(null)}
      />

      {/* ---------- Unmatch confirm card ---------- */}
      <Modal visible={!!confirmFor} transparent animationType="fade" onRequestClose={() => setConfirmFor(null)}>
        <View style={styles.dialogOverlay}>
          {confirmFor && (
            <View style={styles.dialog}>
              <View style={styles.dialogIcon}>
                <Ionicons name="person-remove" size={30} color={COLORS.danger} />
              </View>
              <Text style={styles.dialogTitle}>Unmatch {confirmFor.username ?? 'this traveller'}?</Text>
              <Text style={styles.dialogDesc}>
                                They will be removed from your travel matches and chat. You may see each other again in Suggested.
              </Text>
              <View style={styles.dialogRow}>
                <Pressable
                  style={[styles.dialogBtn, styles.dialogCancel]}
                  onPress={() => setConfirmFor(null)}
                  disabled={busy}
                >
                  <Text style={styles.dialogCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  style={[styles.dialogBtn, styles.dialogDanger]}
                  onPress={() => unmatch(confirmFor)}
                  disabled={busy}
                >
                  {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.dialogDangerText}>Unmatch</Text>}
                </Pressable>
              </View>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingBottom: 18,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  title: { fontSize: 26, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 13, color: COLORS.muted, marginTop: 4, fontWeight: '600' },
  meetupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingVertical: 13,
    marginTop: 14,
  },
  meetupBtnText: { fontSize: 15, fontWeight: '800', color: '#FFFFFF' },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    padding: 14,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 17, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  matchText: { fontSize: 13, fontWeight: '800', color: C.accent },
  tagRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  pillText: { fontSize: 12, fontWeight: '800' },
  styleTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  styleTagText: { fontSize: 12, fontWeight: '700', color: '#5B21B6' },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 12 },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chatButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingVertical: 12,
  },
  chatButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  flagButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },

  message: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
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

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 14 },
  bigMatch: {
    marginTop: 14,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 14,
    paddingHorizontal: 18,
    paddingVertical: 8,
    alignItems: 'center',
  },
  bigMatchValue: { fontSize: 24, fontWeight: '800', color: '#5B21B6' },
  bigMatchLabel: { fontSize: 12, fontWeight: '600', color: '#5B21B6' },
  detailBox: { marginTop: 18, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, paddingHorizontal: 14 },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  detailLabel: { fontSize: 14, color: COLORS.muted, flex: 1 },
  detailValue: { fontSize: 14, color: COLORS.text, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  bio: { fontSize: 14, color: COLORS.text, lineHeight: 21, marginTop: 14 },
  mixTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 16 },
  mixRow: { flexDirection: 'row', justifyContent: 'space-between' },
  mixLabel: { fontSize: 13, color: COLORS.text },
  mixValue: { fontSize: 13, color: COLORS.muted },
  barBg: { height: 6, backgroundColor: COLORS.barBg, borderRadius: 999, marginTop: 4, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: COLORS.primary, borderRadius: 999 },

  // ---------- Safety sheet ----------
  menuHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 14,
    marginBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  menuName: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  menuSub: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 14,
    marginTop: 6,
  },
  menuIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  menuTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  menuDesc: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  soonPill: { backgroundColor: COLORS.barBg, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  soonText: { fontSize: 11, fontWeight: '700', color: COLORS.muted },
  cancelBtn: {
    marginTop: 14,
    borderWidth: 0,
    backgroundColor: C.field,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelText: { fontSize: 15, fontWeight: '700', color: COLORS.text },

  // ---------- Unmatch confirm card ----------
  dialogOverlay: {
    flex: 1,
    backgroundColor: 'rgba(27,26,46,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  dialog: { width: '100%', backgroundColor: '#FFFFFF', borderRadius: 28, padding: 24, alignItems: 'center' },
  dialogIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FEE2E2',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  dialogTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  dialogDesc: { fontSize: 14, color: COLORS.muted, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  dialogRow: { flexDirection: 'row', gap: 10, marginTop: 20, width: '100%' },
  dialogBtn: { flex: 1, borderRadius: 999, paddingVertical: 13, alignItems: 'center', justifyContent: 'center' },
  dialogCancel: { borderWidth: 1, borderColor: COLORS.border },
  dialogCancelText: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  dialogDanger: { backgroundColor: COLORS.danger },
  dialogDangerText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
});