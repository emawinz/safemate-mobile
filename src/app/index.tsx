import ProfileScreen from '@/components/profile-screen';
import { supabase } from '@/lib/supabase';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

type UserRow = {
  name: string;
  trust_score: number;
  is_verified: boolean;
  profile_photo: string | null;
};

type Vibe = {
  nature_score: number;
  food_score: number;
  culture_score: number;
  adventure_score: number;
  travel_style: string | null;
};

const COLORS = {
  primary: '#0F766E',
  primaryLight: '#CCFBF1',
  bg: '#F0FDFA',
  card: '#FFFFFF',
  text: '#0F172A',
  muted: '#64748B',
  barBg: '#E2E8F0',
};

export default function Home() {
  const [userRow, setUserRow] = useState<UserRow | null>(null);
  const [vibe, setVibe] = useState<Vibe | null>(null);
  const [loading, setLoading] = useState(true);
  const [showProfile, setShowProfile] = useState(false);

  // Reload whenever we come back from the profile page
  useEffect(() => {
    if (showProfile) return;
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data: u } = await supabase.from('users').select('*').eq('user_id', user.id).single();
      setUserRow(u);
      const { data: v } = await supabase.from('vibe_quizzes').select('*').eq('user_id', user.id).maybeSingle();
      setVibe(v);
      setLoading(false);
    };
    load();
  }, [showProfile]);

  if (showProfile) return <ProfileScreen onBack={() => setShowProfile(false)} />;

  if (loading) {
    return (
      <View style={[styles.screen, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={COLORS.primary} size="large" />
      </View>
    );
  }

  // Travel vibes keep their emojis
  const vibes = [
    { label: '🌿 Nature', value: vibe?.nature_score ?? 0 },
    { label: '🍜 Food', value: vibe?.food_score ?? 0 },
    { label: '🏛️ Culture', value: vibe?.culture_score ?? 0 },
    { label: '🧗 Adventure', value: vibe?.adventure_score ?? 0 },
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={{ padding: 24, paddingTop: 70, paddingBottom: 40 }}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>Welcome back,</Text>
          <Text style={styles.hello}>{userRow?.name || 'Traveller'}</Text>
        </View>
        <Pressable onPress={() => setShowProfile(true)}>
          {userRow?.profile_photo ? (
            <Image source={{ uri: userRow.profile_photo }} style={styles.headerAvatar} />
          ) : (
            <View style={[styles.headerAvatar, styles.avatarEmpty]}>
              <Ionicons name="person" size={24} color={COLORS.muted} />
            </View>
          )}
        </Pressable>
      </View>

      {/* Account status */}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowLeft}>
            <View style={styles.iconBox}>
              <Ionicons name="shield-checkmark-outline" size={20} color={COLORS.primary} />
            </View>
            <Text style={styles.cardTitle}>Account status</Text>
          </View>
          <View style={[styles.badge, { backgroundColor: userRow?.is_verified ? '#DCFCE7' : '#FEF3C7' }]}>
            <Ionicons
              name={userRow?.is_verified ? 'checkmark-circle' : 'time-outline'}
              size={14}
              color={userRow?.is_verified ? '#166534' : '#92400E'}
            />
            <Text style={{ color: userRow?.is_verified ? '#166534' : '#92400E', fontWeight: '600' }}>
              {userRow?.is_verified ? 'Verified' : 'Not verified'}
            </Text>
          </View>
        </View>
        <Text style={styles.muted}>Trust score: {userRow?.trust_score ?? 0} / 100</Text>
      </View>

      {/* Travel vibe */}
      <View style={styles.card}>
        <View style={styles.rowLeft}>
          <View style={styles.iconBox}>
            <Ionicons name="compass-outline" size={20} color={COLORS.primary} />
          </View>
          <Text style={styles.cardTitle}>Your travel vibe</Text>
        </View>
        {vibe?.travel_style ? (
          <View style={styles.styleChip}>
            <Text style={styles.styleChipText}>{vibe.travel_style}</Text>
          </View>
        ) : (
          <Text style={styles.muted}>You haven't taken the vibe quiz yet.</Text>
        )}
        {vibes.map((v) => (
          <View key={v.label} style={{ marginTop: 12 }}>
            <View style={styles.row}>
              <Text style={styles.vibeLabel}>{v.label}</Text>
              <Text style={styles.muted}>{v.value}%</Text>
            </View>
            <View style={styles.barBg}>
              <View style={[styles.barFill, { width: `${v.value}%` }]} />
            </View>
          </View>
        ))}
      </View>

      {/* My Profile row */}
      <Pressable style={({ pressed }) => [styles.card, styles.linkRow, pressed && { opacity: 0.8 }]} onPress={() => setShowProfile(true)}>
        <View style={styles.rowLeft}>
          <View style={styles.iconBox}>
            <Ionicons name="person-circle-outline" size={22} color={COLORS.primary} />
          </View>
          <View>
            <Text style={styles.cardTitle}>My Profile</Text>
            <Text style={[styles.muted, { marginTop: 2 }]}>View and edit your profile</Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={22} color={COLORS.muted} />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 20 },
  greeting: { fontSize: 15, color: COLORS.muted },
  hello: { fontSize: 26, fontWeight: '800', color: COLORS.text },
  headerAvatar: { width: 52, height: 52, borderRadius: 26 },
  avatarEmpty: { backgroundColor: '#E2E8F0', alignItems: 'center', justifyContent: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 17, fontWeight: '700', color: COLORS.text },
  muted: { fontSize: 14, color: COLORS.muted, marginTop: 6 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  styleChip: {
    alignSelf: 'flex-start',
    backgroundColor: COLORS.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginTop: 10,
  },
  styleChipText: { color: COLORS.primary, fontWeight: '700' },
  vibeLabel: { fontSize: 15, color: COLORS.text, fontWeight: '500' },
  barBg: { height: 8, backgroundColor: COLORS.barBg, borderRadius: 999, marginTop: 6, overflow: 'hidden' },
  barFill: { height: 8, backgroundColor: COLORS.primary, borderRadius: 999 },
});