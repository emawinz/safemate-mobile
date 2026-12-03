import { FeedRequest, FeedRequestsSheet, FollowKind, FollowListSheet, NewPostSheet } from '@/components/my-feed';
import ProfileForm from '@/components/profile-form';
import { unregisterPush } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { TRUST_TIPS, trustLevel } from '@/lib/trust';
import { Bar, C, Cloud, Dots, shadow, Sky, SlideTabs } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FeedGrid from './feed-grid';
import TravellerProfile, { SmallButton } from './traveller-profile';

// Colours come from lib/ui.tsx (one place for the whole app)
const COLORS = {
  primary: C.primary,
  primaryLight: C.accentSoft,
  bg: '#F6F3FF',
  card: C.card,
  text: C.text,
  muted: C.muted,
  border: C.border,
  danger: C.danger,
  citizen: C.skyText,
  citizenBg: C.skySoft,
  warnBg: '#FEF3C7',
  warn: '#B45309',
};

type UserRow = {
  user_id: string;
  username: string | null;
  name: string | null;
  email: string | null;
  age: number | null;
  gender: string | null;
  religion: string | null;
  language: string | null;
  bio: string | null;
  profile_photo: string | null;
  is_verified: boolean;
  is_citizen: boolean;
  trust_score: number;
  travel_style: string | null;
  ic_name: string | null;
  ic_gender: string | null;
  ic_religion: string | null;
  feed_private: boolean;
};

type IconName = keyof typeof Ionicons.glyphMap;

export default function ProfileScreen({ onBack }: { onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserRow | null>(null);

  const [tab, setTab] = useState<'posts' | 'about'>('posts');
  const [postCount, setPostCount] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);

  const [showNew, setShowNew] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showRequests, setShowRequests] = useState(false);
  const [requests, setRequests] = useState<FeedRequest[]>([]);
  const [savingPrivacy, setSavingPrivacy] = useState(false);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [rating, setRating] = useState<{ avg_rating: number | null; rating_count: number } | null>(null);
  const [listKind, setListKind] = useState<FollowKind | null>(null); // Followers / Following list
  const [viewUser, setViewUser] = useState<string | null>(null); // open someone's profile from the list

  const load = async () => {
    setLoading(true);
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    if (!authUser) return;
    const { data } = await supabase.from('users').select('*').eq('user_id', authUser.id).single();
    setUser(data);
    setLoading(false);
    const { data: f } = await supabase.rpc('get_follow_info', { p_user: authUser.id });
    setFollowers(f?.[0]?.followers ?? 0);
    setFollowing(f?.[0]?.following ?? 0);
    const { data: r } = await supabase.rpc('get_user_rating', { p_user: authUser.id });
    setRating(((r ?? []) as { avg_rating: number | null; rating_count: number }[])[0] ?? null);
  };

  const loadRequests = async () => {
    const { data, error } = await supabase.rpc('get_feed_requests');
    if (error) console.log('Feed requests error:', error);
    setRequests((data ?? []) as FeedRequest[]);
  };

  // After approving/declining a follow request, update the list and follower count
  const afterRequestChange = async () => {
    await loadRequests();
    if (user) {
      const { data: f } = await supabase.rpc('get_follow_info', { p_user: user.user_id });
      setFollowers(f?.[0]?.followers ?? 0);
      setFollowing(f?.[0]?.following ?? 0);
    }
  };

  // Reload after editing, so the new details and trust score show
  useEffect(() => {
    if (!editing) {
      load();
      loadRequests();
    }
  }, [editing]);

  const changePrivacy = async (value: boolean) => {
    if (!user || value === user.feed_private || savingPrivacy) return;
    setSavingPrivacy(true);
    const { error } = await supabase.from('users').update({ feed_private: value }).eq('user_id', user.user_id);
    setSavingPrivacy(false);
    if (error) {
      Alert.alert('Could not change privacy', error.message);
      return;
    }
    setUser({ ...user, feed_private: value });
    setRefreshKey((k) => k + 1);
  };

  // Opened a person from the Followers / Following list
  if (viewUser) {
    return <TravellerProfile userId={viewUser} onBack={() => setViewUser(null)} />;
  }

  if (editing) {
    return <ProfileForm mode="edit" onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} />;
  }

  if (loading || !user) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Dots />
      </View>
    );
  }

  const score = user.trust_score ?? 0;
  const level = trustLevel(score);
  const hasDetails = !!(user.ic_name || user.name);

  const personalDetails: [IconName, string, string][] = [
    ['person-outline', 'Name', user.ic_name || user.name || '-'],
    ['calendar-outline', 'Age', user.age ? `${user.age}` : '-'],
    ['male-female-outline', 'Gender', user.ic_gender || user.gender || '-'],
    ['book-outline', 'Religion', user.ic_religion || user.religion || '-'],
    ['flag-outline', 'Citizenship', user.is_citizen ? 'Malaysian' : '-'],
  ];

  const Row = ({ icon, label, value }: { icon: IconName; label: string; value: string }) => (
    <View style={styles.detailRow}>
      <View style={styles.detailIcon}>
        <Ionicons name={icon} size={18} color={C.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue}>{value}</Text>
      </View>
    </View>
  );

  const Stat = ({ value, label, onPress }: { value: string | number; label: string; onPress?: () => void }) => (
    <Pressable style={styles.aStat} onPress={onPress} disabled={!onPress} hitSlop={8}>
      <Text style={styles.aStatValue}>{value}</Text>
      <Text style={styles.aStatLabel}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {/* ---------- Short sky band (buttons only) ---------- */}
        <Sky style={[styles.aBand, { paddingTop: insets.top + 10, height: insets.top + 110 }]}>
          <Cloud top={insets.top + 30} size={40} />
          {onBack ? (
            <Pressable onPress={onBack} hitSlop={10} style={styles.roundBtn}>
              <Ionicons name="arrow-back" size={22} color={COLORS.text} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => setShowNew(true)} hitSlop={10} style={styles.roundBtn}>
            <Ionicons name="add" size={24} color={COLORS.text} />
          </Pressable>
          <Pressable onPress={() => setShowMenu(true)} hitSlop={10} style={styles.roundBtn}>
            <Ionicons name="menu" size={22} color={COLORS.text} />
          </Pressable>
        </Sky>

        {/* ---------- Photo + name ---------- */}
        <View style={styles.aAvatarWrap}>
          {user.profile_photo ? (
            <Image source={{ uri: user.profile_photo }} style={styles.aAvatar} />
          ) : (
            <View style={[styles.aAvatar, styles.aAvatarEmpty]}>
              <Ionicons name="person" size={42} color="#5B21B6" />
            </View>
          )}
        </View>

        <View style={styles.aNameRow}>
          {user.feed_private && <Ionicons name="lock-closed" size={14} color={COLORS.muted} />}
          <Text style={styles.aName} numberOfLines={1}>
            {user.username || 'Traveller'}
            {user.age ? `, ${user.age}` : ''}
          </Text>
          <Ionicons
            name={user.is_verified ? 'shield-checkmark' : 'shield-outline'}
            size={18}
            color={user.is_verified ? C.success : C.warning}
          />
        </View>
        {/* ---------- Bubbles: vibe, trust, level, rating ---------- */}
        <View style={styles.aChips}>
          {user.travel_style && (
            <View style={[styles.aChip, { backgroundColor: C.accentSoft }]}>
              <Ionicons name="compass-outline" size={13} color={'#5B21B6'} />
              <Text style={[styles.aChipText, { color: '#5B21B6' }]}>{user.travel_style}</Text>
            </View>
          )}
          <View style={[styles.aChip, { backgroundColor: C.skySoft }]}>
              <Ionicons name="shield-half-outline" size={13} color={C.skyText} />
              <Text style={[styles.aChipText, { color: C.skyText }]}>Trust {score}</Text>
            </View>
          <View style={[styles.aChip, { backgroundColor: level.bg }]}>
              <Ionicons name="ribbon-outline" size={13} color={level.color} />
              <Text style={[styles.aChipText, { color: level.color }]}>{level.label}</Text>
            </View>
          {!!rating && rating.rating_count > 0 && (
            <View style={[styles.aChip, { backgroundColor: C.warningSoft }]}>
              <Ionicons name="star" size={13} color={'#92400E'} />
              <Text style={[styles.aChipText, { color: '#92400E' }]}>{Number(rating?.avg_rating).toFixed(1)} ({rating?.rating_count})</Text>
            </View>
          )}
          {!user.is_verified && (
            <View style={[styles.aChip, { backgroundColor: C.warningSoft }]}>
              <Ionicons name="shield-outline" size={13} color={'#92400E'} />
              <Text style={[styles.aChipText, { color: '#92400E' }]}>Not verified</Text>
            </View>
          )}
        </View>
        {user.bio ? <Text style={styles.aBio}>{user.bio}</Text> : null}

        {/* ---------- Stats (no box) ---------- */}
        <View style={styles.aStats}>
          <Stat value={postCount} label={postCount === 1 ? 'Post' : 'Posts'} />
          <Stat value={followers} label={followers === 1 ? 'Follower' : 'Followers'} onPress={() => setListKind('followers')} />
          <Stat value={following} label="Following" onPress={() => setListKind('following')} />
        </View>

        <View style={styles.aBtnRow}>
          <SmallButton label="Edit Profile" icon="create-outline" variant="primary" onPress={() => setEditing(true)} />
        </View>

        {/* Requests banner (private feed) */}
        {requests.length > 0 && (
          <Pressable style={[styles.requestBanner, { marginHorizontal: 16 }]} onPress={() => setShowRequests(true)}>
            <Ionicons name="people-outline" size={20} color={COLORS.primary} />
            <Text style={styles.requestBannerText}>
              {requests.length} {requests.length === 1 ? 'person wants' : 'people want'} to follow you
            </Text>
            <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
          </Pressable>
        )}

        {/* ---------- Tabs (tap or drag, like the bottom nav) ---------- */}
        <SlideTabs
          style={{ marginHorizontal: 16, marginTop: 18, marginBottom: 10 }}
          tabs={[
            { key: 'posts', label: 'Posts', icon: 'grid-outline' },
            { key: 'about', label: 'About', icon: 'person-outline' },
          ]}
          value={tab}
          onChange={setTab}
        />

        {tab === 'posts' ? (
          <View style={{ paddingHorizontal: 16 }}>
            <FeedGrid ownerId={user.user_id} isOwner refreshKey={refreshKey} onCount={setPostCount} />
          </View>
        ) : (
          <View style={{ padding: 16 }}>
            {/* About Me */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>About Me</Text>
              <Row icon="chatbubbles-outline" label="Languages" value={user.language || '-'} />
              <Row
                icon="document-text-outline"
                label="Bio"
                value={user.bio || 'No bio yet. Tap Edit Profile to add one.'}
              />
            </View>

            {/* Personal Details (from MyKad) */}
            <View style={styles.card}>
              <View style={styles.cardTitleRow}>
                <Text style={styles.cardTitle}>Personal Details</Text>
                <Ionicons name="lock-closed" size={15} color={COLORS.muted} />
              </View>
              {hasDetails ? (
                personalDetails.map(([icon, label, value]) => (
                  <Row key={label} icon={icon} label={label} value={value} />
                ))
              ) : (
                <Text style={styles.emptyText}>Verify your MyKad to fill in this section.</Text>
              )}
            </View>

            {/* Trust score */}
            <View style={styles.card}>
              <View style={styles.trustHeader}>
                <View>
                  <Text style={styles.cardTitle}>Trust score</Text>
                  <Text style={styles.trustBig}>
                    {score}
                    <Text style={styles.trustSmall}> / 100</Text>
                  </Text>
                </View>
                <View style={[styles.badge, { backgroundColor: level.bg }]}>
                  <Ionicons name="ribbon-outline" size={14} color={level.color} />
                  <Text style={[styles.badgeText, { color: level.color }]}>{level.label}</Text>
                </View>
              </View>
              <View style={{ marginTop: 10 }}>
                <Bar value={score / 100} color={C.accent} />
              </View>
              <Text style={styles.trustTipsTitle}>How to increase your trust score</Text>
              {TRUST_TIPS.map((t) => (
                <View key={t.text} style={styles.trustTipRow}>
                  <Ionicons name={t.icon} size={18} color={C.accent} />
                  <Text style={styles.trustTipText}>{t.text}</Text>
                  <Text style={styles.trustTipPoints}>{t.points}</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      {/* ---------- Menu ---------- */}
      <Modal visible={showMenu} transparent animationType="slide" onRequestClose={() => setShowMenu(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setShowMenu(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />

            <Text style={styles.menuLabel}>Account privacy</Text>
            <View style={styles.segment}>
              {[
                { value: false, label: 'Public', icon: 'earth-outline' as IconName },
                { value: true, label: 'Private', icon: 'lock-closed-outline' as IconName },
              ].map((o) => {
                const active = user.feed_private === o.value;
                return (
                  <Pressable
                    key={o.label}
                    style={[styles.segmentItem, active && styles.segmentActive]}
                    onPress={() => changePrivacy(o.value)}
                    disabled={savingPrivacy}
                  >
                    <Ionicons name={o.icon} size={15} color={active ? '#FFFFFF' : COLORS.muted} />
                    <Text style={[styles.segmentText, active && { color: '#FFFFFF' }]}>{o.label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={styles.menuHint}>
              {user.feed_private
                ? 'People must send a follow request. Only followers you approve can see your posts.'
                : 'Anyone on SafeMate can see your posts and follow you.'}
            </Text>

            <Pressable
              style={styles.menuItem}
              onPress={() => {
                setShowMenu(false);
                setShowRequests(true);
              }}
            >
              <Ionicons name="people-outline" size={22} color={COLORS.text} />
              <Text style={styles.menuText}>Follow requests</Text>
              {requests.length > 0 && (
                <View style={styles.countBadge}>
                  <Text style={styles.countText}>{requests.length}</Text>
                </View>
              )}
            </Pressable>
            <Pressable
              style={styles.menuItem}
              onPress={() => {
                setShowMenu(false);
                setEditing(true);
              }}
            >
              <Ionicons name="create-outline" size={22} color={COLORS.text} />
              <Text style={styles.menuText}>Edit Profile</Text>
            </Pressable>
            <Pressable
              style={styles.menuItem}
              onPress={async () => {
                setShowMenu(false);
                await unregisterPush(); // stop push on this phone for this account
                await supabase.auth.signOut();
              }}
            >
              <Ionicons name="log-out-outline" size={22} color={COLORS.danger} />
              <Text style={[styles.menuText, { color: COLORS.danger }]}>Log Out</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <NewPostSheet
        visible={showNew}
        userId={user.user_id}
        onClose={() => setShowNew(false)}
        onPosted={() => {
          setTab('posts');
          setRefreshKey((k) => k + 1);
        }}
      />

      <FollowListSheet
        visible={!!listKind}
        userId={user.user_id}
        kind={listKind ?? 'followers'}
        followers={followers}
        following={following}
        onChangeKind={setListKind}
        onClose={() => setListKind(null)}
        onOpenUser={(id) => {
          setListKind(null);
          if (id !== user.user_id) setTimeout(() => setViewUser(id), 250);
        }}
      />

      <FeedRequestsSheet
        visible={showRequests}
        requests={requests}
        onClose={() => setShowRequests(false)}
        onChanged={afterRequestChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({

  // ---------- Layout A (centered profile) ----------
  aBand: { height: 120, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  aAvatarWrap: { alignSelf: 'center', marginTop: -48 },
  aDistance: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, marginTop: 8 },
  aChips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 10, paddingHorizontal: 20 },
  aChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  aChipText: { fontSize: 12, fontWeight: '700' },

  aAvatar: { width: 96, height: 96, borderRadius: 48 },
  aAvatarEmpty: { backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  aNameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8, paddingHorizontal: 24 },
  aName: { fontSize: 19, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  aMeta: { fontSize: 13, color: COLORS.muted, fontWeight: '600', textAlign: 'center', marginTop: 3, paddingHorizontal: 24 },
  aBio: { fontSize: 14, color: COLORS.text, lineHeight: 20, textAlign: 'center', marginTop: 8, paddingHorizontal: 28 },
  aStats: { flexDirection: 'row', justifyContent: 'center', gap: 34, marginTop: 16 },
  aStat: { alignItems: 'center' },
  aStatValue: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  aStatLabel: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  aBtnRow: { flexDirection: 'row', gap: 8, marginTop: 16, paddingHorizontal: 20 },
  aTabs: { flexDirection: 'row', marginTop: 18, marginBottom: 8, borderBottomWidth: 1.5, borderBottomColor: COLORS.border },
  aTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderBottomWidth: 2.5, borderBottomColor: 'transparent', marginBottom: -1.5 },
  aTabActive: { borderBottomColor: C.primary },
  aTabText: { fontSize: 14, fontWeight: '700', color: C.faint },
  screen: { flex: 1, backgroundColor: '#FFFFFF' },
  center: { justifyContent: 'center', alignItems: 'center' },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 16,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    marginBottom: 12,
  },
  roundBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' },
  topTitleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  topTitle: { fontSize: 22, fontWeight: '800', color: COLORS.text, flexShrink: 1 },

  headerWrap: { paddingHorizontal: 16, paddingTop: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatar: { width: 82, height: 82, borderRadius: 41 },
  avatarEmpty: { backgroundColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  stats: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#F6F3FF',
    borderRadius: 20,
    paddingVertical: 12,
  },
  stat: { alignItems: 'center' },
  statValue: { fontSize: 17, fontWeight: '800', color: COLORS.primary },
  statLabel: { fontSize: 12, color: COLORS.muted, marginTop: 2 },

  name: { fontSize: 16, fontWeight: '800', color: COLORS.text, marginTop: 12 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  badgeText: { fontSize: 12, fontWeight: '700' },
  bio: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 10 },

  buttonRow: { flexDirection: 'row', gap: 8, marginTop: 14 },

  requestBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 18,
    padding: 14,
    marginTop: 12,
  },
  requestBannerText: { flex: 1, fontSize: 14, fontWeight: '700', color: COLORS.primary },

  tabs: {
    flexDirection: 'row',
    marginTop: 16,
    marginHorizontal: 16,
    marginBottom: 10,
    backgroundColor: C.field,
    borderRadius: 999,
    padding: 4,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 999,
  },
  tabActive: { backgroundColor: COLORS.primary },
  tabText: { fontSize: 14, fontWeight: '700', color: COLORS.muted },

  card: {
    backgroundColor: COLORS.card,
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    ...shadow,
  },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 17, fontWeight: '700', color: COLORS.text, marginBottom: 8 },
  emptyText: { fontSize: 14, color: COLORS.muted, paddingTop: 4 },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  detailIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLabel: { fontSize: 12, color: COLORS.muted },
  detailValue: { fontSize: 15, color: COLORS.text, fontWeight: '500', lineHeight: 22 },

  trustHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  trustBig: { fontSize: 32, fontWeight: '800', color: COLORS.text },
  trustSmall: { fontSize: 15, fontWeight: '600', color: COLORS.muted },
  trustBarBg: { height: 8, backgroundColor: COLORS.border, borderRadius: 999, marginTop: 10, overflow: 'hidden' },
  trustBarFill: { height: 8, backgroundColor: COLORS.primary, borderRadius: 999 },
  trustTipsTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginTop: 16, marginBottom: 6 },
  trustTipRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  trustTipText: { flex: 1, fontSize: 14, color: COLORS.text },
  trustTipPoints: { fontSize: 13, fontWeight: '700', color: C.success },

  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    alignSelf: 'center',
    marginBottom: 14,
  },
  menuLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  menuHint: { fontSize: 12, color: COLORS.muted, marginTop: 8, marginBottom: 6 },
  segment: { flexDirection: 'row', backgroundColor: C.field, borderRadius: 999, padding: 4, marginTop: 8 },
  segmentItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 999,
  },
  segmentActive: { backgroundColor: COLORS.primary },
  segmentText: { fontSize: 14, fontWeight: '700', color: COLORS.muted },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  menuText: { flex: 1, fontSize: 16, fontWeight: '600', color: COLORS.text },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  countText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
});