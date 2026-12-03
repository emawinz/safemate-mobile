import { supabase } from '@/lib/supabase';
import { trustLevel } from '@/lib/trust';
import { Bar, C, Cloud, Dots, shadow, Sky, SlideTabs } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { ReactNode, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FeedGrid from './feed-grid';
import { FollowKind, FollowListSheet } from './my-feed';

// Colours come from lib/ui.tsx (one place for the whole app)
const COLORS = {
  primary: C.primary,
  primaryLight: C.accentSoft,
  text: C.text,
  muted: C.muted,
  border: C.border,
  citizen: C.skyText,
  citizenBg: C.skySoft,
};

type IconName = keyof typeof Ionicons.glyphMap;

type Profile = {
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  age: number | null;
  gender: string | null;
  is_citizen: boolean;
  is_verified: boolean;
  language: string | null;
  bio: string | null;
  travel_style: string | null;
  trust_score: number;
  name: string | null;
  religion: string | null;
  feed_private: boolean;
  access: 'owner' | 'public' | 'approved' | 'pending' | 'none';
  post_count: number;
};

type FollowInfo = { followers: number; following: number; my_status: 'self' | 'following' | 'requested' | 'none' };

export type TravelMix = { nature: number; food: number; culture: number; adventure: number };

export default function TravellerProfile({
  userId,
  onBack,
  similarity = null,
  mix = null,
  distance = null,
  actions = null,
}: {
  userId: string;
  onBack: () => void;
  similarity?: number | null;
  mix?: TravelMix | null;
  distance?: string | null;
  actions?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [tab, setTab] = useState<'posts' | 'about'>('posts');
  const [follow, setFollow] = useState<FollowInfo>({ followers: 0, following: 0, my_status: 'none' });
  const [refreshKey, setRefreshKey] = useState(0);
  const [rating, setRating] = useState<{ avg_rating: number | null; rating_count: number } | null>(null);
  const [listKind, setListKind] = useState<FollowKind | null>(null); // Followers / Following list
  const [viewUser, setViewUser] = useState<string | null>(null); // open someone from the list

  const loadFollow = async () => {
    const { data, error } = await supabase.rpc('get_follow_info', { p_user: userId });
    if (error) console.log('Follow info error:', error);
    const row = ((data ?? []) as FollowInfo[])[0];
    if (row) setFollow(row);
  };

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_traveller_profile', { p_user: userId });
    if (error) console.log('Traveller profile error:', error);
    setProfile(((data ?? []) as Profile[])[0] ?? null);
    await loadFollow();
    const { data: r } = await supabase.rpc('get_user_rating', { p_user: userId });
    setRating(((r ?? []) as { avg_rating: number | null; rating_count: number }[])[0] ?? null);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [userId]);

  // Android back button: go back
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack]);

  const doToggleFollow = async () => {
    setRequesting(true);
    const { error } = await supabase.rpc('toggle_follow', { p_user: userId });
    setRequesting(false);
    if (error) {
      Alert.alert('Something went wrong', error.message);
      return;
    }
    // Reload so the follower count and post access are up to date
    const { data } = await supabase.rpc('get_traveller_profile', { p_user: userId });
    setProfile(((data ?? []) as Profile[])[0] ?? null);
    await loadFollow();
    setRefreshKey((k) => k + 1);
  };

  const pressFollow = () => {
    if (requesting) return;
    if (follow.my_status === 'following') {
      Alert.alert('Unfollow?', `You will stop following ${profile?.username ?? 'this traveller'}.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Unfollow', style: 'destructive', onPress: doToggleFollow },
      ]);
      return;
    }
    doToggleFollow();
  };

  const followLabel =
    follow.my_status === 'following' ? 'Following' : follow.my_status === 'requested' ? 'Requested' : 'Follow';

  const TopBar = () => (
    <Sky style={[styles.topBar, { paddingTop: insets.top + 12 }]}>
      <Cloud top={insets.top + 4} size={40} />
      <Pressable onPress={onBack} hitSlop={10} style={styles.roundBtn}>
        <Ionicons name="arrow-back" size={22} color={COLORS.text} />
      </Pressable>
      <View style={styles.topTitleRow}>
        {profile?.feed_private && <Ionicons name="lock-closed" size={14} color={COLORS.text} />}
        <Text style={styles.topTitle} numberOfLines={1}>
          {profile?.username ?? 'Traveller'}
        </Text>
      </View>
    </Sky>
  );

  // Opened a person from the Followers / Following list
  if (viewUser) {
    return (
      <TravellerProfile
        userId={viewUser}
        onBack={() => {
          setViewUser(null);
          loadFollow(); // counts may have changed (followed / unfollowed)
        }}
      />
    );
  }

  if (loading || !profile) {
    return (
      <View style={styles.screen}>
        <TopBar />
        <View style={styles.center}>
          {loading ? (
            <Dots />
          ) : (
            <Text style={styles.muted}>This profile is not available.</Text>
          )}
        </View>
      </View>
    );
  }

  const level = trustLevel(profile.trust_score);
  const canSeeFeed = ['owner', 'public', 'approved'].includes(profile.access);

  const details: [IconName, string, string][] = [];
  if (profile.name) details.push(['person-outline', 'Name', profile.name]);
  details.push(['calendar-outline', 'Age', profile.age ? `${profile.age}` : '-']);
  details.push(['male-female-outline', 'Gender', profile.gender ?? '-']);
  if (profile.religion) details.push(['book-outline', 'Religion', profile.religion]);
  details.push(['flag-outline', 'Citizenship', profile.is_citizen ? 'Malaysian' : '-']);
  details.push(['chatbubbles-outline', 'Languages', profile.language ?? '-']);

  const Stat = ({ value, label, onPress }: { value: string | number; label: string; onPress?: () => void }) => (
    <Pressable style={styles.aStat} onPress={onPress} disabled={!onPress} hitSlop={8}>
      <Text style={styles.aStatValue}>{value}</Text>
      <Text style={styles.aStatLabel}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {/* ---------- Short sky band ---------- */}
        <Sky style={[styles.aBand, { paddingTop: insets.top + 10, height: insets.top + 110 }]}>
          <Cloud top={insets.top + 30} size={40} />
          <Pressable onPress={onBack} hitSlop={10} style={styles.roundBtn}>
            <Ionicons name="arrow-back" size={22} color={COLORS.text} />
          </Pressable>
        </Sky>

        {/* ---------- Photo + name ---------- */}
        <View style={styles.aAvatarWrap}>
          {profile.profile_photo ? (
            <Image source={{ uri: profile.profile_photo }} style={styles.aAvatar} />
          ) : (
            <View style={[styles.aAvatar, styles.aAvatarEmpty]}>
              <Ionicons name="person" size={42} color="#5B21B6" />
            </View>
          )}
        </View>

        <View style={styles.aNameRow}>
          {profile.feed_private && <Ionicons name="lock-closed" size={14} color={COLORS.muted} />}
          <Text style={styles.aName} numberOfLines={1}>
            {profile.username ?? 'Traveller'}
            {profile.age ? `, ${profile.age}` : ''}
          </Text>
          {profile.is_verified && <Ionicons name="shield-checkmark" size={18} color={C.success} />}
        </View>
        {/* ---------- Bubbles: vibe, trust, level, rating ---------- */}
        <View style={styles.aChips}>
          {profile.travel_style && (
            <View style={[styles.aChip, { backgroundColor: C.accentSoft }]}>
              <Ionicons name="compass-outline" size={13} color={'#5B21B6'} />
              <Text style={[styles.aChipText, { color: '#5B21B6' }]}>{profile.travel_style}</Text>
            </View>
          )}
          <View style={[styles.aChip, { backgroundColor: C.skySoft }]}>
              <Ionicons name="shield-half-outline" size={13} color={C.skyText} />
              <Text style={[styles.aChipText, { color: C.skyText }]}>Trust {profile.trust_score}</Text>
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
        </View>
        {distance ? (
          <View style={styles.aDistance}>
            <Ionicons name="location-outline" size={13} color={COLORS.muted} />
            <Text style={[styles.aMeta, { marginTop: 0, paddingHorizontal: 0 }]}>{distance} away</Text>
          </View>
        ) : null}
        {profile.bio ? <Text style={styles.aBio}>{profile.bio}</Text> : null}

        {/* ---------- Stats (no box) ---------- */}
        <View style={styles.aStats}>
          <Stat value={profile.post_count} label={profile.post_count === 1 ? 'Post' : 'Posts'} />
          <Stat value={follow.followers} label={follow.followers === 1 ? 'Follower' : 'Followers'} onPress={() => setListKind('followers')} />
          <Stat value={follow.following} label="Following" onPress={() => setListKind('following')} />
        </View>

        {follow.my_status !== 'self' && (
          <View style={styles.aBtnRow}>
            <SmallButton
              label={followLabel}
              icon={
                follow.my_status === 'following'
                  ? 'checkmark'
                  : follow.my_status === 'requested'
                    ? 'time-outline'
                    : 'person-add-outline'
              }
              variant={follow.my_status === 'none' ? 'primary' : 'outline'}
              onPress={pressFollow}
              loading={requesting}
            />
          </View>
        )}

        {/* Travel buddy (match actions), separate from Follow */}
        {actions ? (
          <View style={[styles.buddyCard, { marginHorizontal: 16 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.buddyTitle}>Travel buddy</Text>
              <Text style={styles.buddySub}>
                {similarity !== null ? `${similarity}% vibe match` : 'Plan a trip together'}
              </Text>
            </View>
            <View style={styles.buddyActions}>{actions}</View>
          </View>
        ) : null}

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
          canSeeFeed ? (
            <View style={{ paddingHorizontal: 16 }}>
              <FeedGrid ownerId={profile.user_id} refreshKey={refreshKey} />
            </View>
          ) : (
            <View style={styles.locked}>
              <View style={styles.lockIcon}>
                <Ionicons name="lock-closed-outline" size={30} color={COLORS.primary} />
              </View>
              <Text style={styles.lockTitle}>This account is private</Text>
              <Text style={styles.lockDesc}>
                {follow.my_status === 'requested'
                  ? `Waiting for ${profile.username ?? 'this traveller'} to accept your follow request.`
                  : `Follow ${profile.username ?? 'this traveller'} to see their travel photos.`}
              </Text>
              <Pressable
                style={[styles.requestBtn, follow.my_status === 'requested' && styles.requestBtnPending]}
                onPress={pressFollow}
                disabled={requesting}
              >
                {requesting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={[styles.requestText, follow.my_status === 'requested' && { color: COLORS.muted }]}>
                    {follow.my_status === 'requested' ? 'Requested' : 'Follow'}
                  </Text>
                )}
              </Pressable>
            </View>
          )
        ) : (
          <View style={{ padding: 16 }}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Details</Text>
              {details.map(([icon, label, value]) => (
                <View key={label} style={styles.detailRow}>
                  <View style={styles.detailIcon}>
                    <Ionicons name={icon} size={18} color={C.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailLabel}>{label}</Text>
                    <Text style={styles.detailValue}>{value}</Text>
                  </View>
                </View>
              ))}
            </View>

            {mix && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Travel mix</Text>
                {[
                  { label: '🌿 Nature', value: mix.nature, color: '#65A30D' },
                  { label: '🍜 Food', value: mix.food, color: '#E11D48' },
                  { label: '🏛️ Culture', value: mix.culture, color: '#7C3AED' },
                  { label: '🧗 Adventure', value: mix.adventure, color: '#0284C7' },
                ].map((v, i) => (
                  <View key={v.label} style={{ marginTop: 8 }}>
                    <View style={styles.mixRow}>
                      <Text style={styles.mixLabel}>{v.label}</Text>
                      <Text style={styles.mixValue}>{v.value}%</Text>
                    </View>
                    <View style={{ marginTop: 4 }}>
                      <Bar value={v.value / 100} color={v.color} height={7} delay={200 + i * 120} />
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <FollowListSheet
        visible={!!listKind}
        userId={profile.user_id}
        kind={listKind ?? 'followers'}
        followers={follow.followers}
        following={follow.following}
        canView={canSeeFeed}
        onChangeKind={setListKind}
        onClose={() => setListKind(null)}
        onOpenUser={(id) => {
          setListKind(null);
          if (id !== profile.user_id) setTimeout(() => setViewUser(id), 250);
        }}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  muted: { fontSize: 13, color: COLORS.muted },

  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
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
  followRow: { flexDirection: 'row', marginTop: 8 },
  stats: {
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
  buddyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F6F3FF',
    borderRadius: 20,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginTop: 14,
  },
  buddyTitle: { fontSize: 13, fontWeight: '800', color: COLORS.text },
  buddySub: { fontSize: 12, fontWeight: '700', color: C.accent, marginTop: 1 },
  buddyActions: { flexDirection: 'row', gap: 6, width: 200 },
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
  distanceRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  bio: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 8 },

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

  locked: { alignItems: 'center', paddingVertical: 36, paddingHorizontal: 24 },
  lockIcon: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  lockTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  lockDesc: { fontSize: 14, color: COLORS.muted, textAlign: 'center', marginTop: 4, lineHeight: 20 },
  requestBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    paddingHorizontal: 30,
    paddingVertical: 12,
    marginTop: 16,
  },
  requestBtnPending: { backgroundColor: C.field },
  requestText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    padding: 18,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    ...shadow,
  },
  cardTitle: { fontSize: 17, fontWeight: '700', color: COLORS.text, marginBottom: 6 },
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
  detailValue: { fontSize: 15, color: COLORS.text, fontWeight: '500', lineHeight: 21 },
  mixRow: { flexDirection: 'row', justifyContent: 'space-between' },
  mixLabel: { fontSize: 13, color: COLORS.text },
  mixValue: { fontSize: 13, color: COLORS.muted },
  barBg: { height: 6, backgroundColor: COLORS.border, borderRadius: 999, marginTop: 4, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: COLORS.primary, borderRadius: 999 },
});

// ---------- Small button (Follow, Send Request, Skip, Edit Profile...) ----------
type Variant = 'primary' | 'success' | 'outline' | 'danger';

// Small, same-size button used in profile headers (Follow, Send Request, Skip, Edit Profile...)
export function SmallButton({
  label,
  onPress,
  variant = 'outline',
  icon,
  loading = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
}) {
  const filled = variant === 'primary' || variant === 'success';
  const bg = variant === 'primary' ? C.primary : variant === 'success' ? C.success : '#FFFFFF';
  const border =
    variant === 'primary'
      ? C.primary
      : variant === 'success'
        ? C.success
        : variant === 'danger'
          ? '#F6C9CA'
          : '#DAD7E8';
  const color = filled ? '#FFFFFF' : variant === 'danger' ? C.danger : C.text;

  return (
    <Pressable
      style={({ pressed }) => [
        btnStyles.btn,
        { backgroundColor: bg, borderColor: border },
        (pressed || disabled) && { opacity: 0.7 },
      ]}
      onPress={onPress}
      disabled={disabled || loading}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={14} color={color} />}
          <Text style={[btnStyles.text, { color }]} numberOfLines={1}>
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

const btnStyles = StyleSheet.create({
  btn: {
    flex: 1,
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1.5,
    paddingHorizontal: 8,
  },
  text: { fontSize: 13, fontWeight: '700' },
});