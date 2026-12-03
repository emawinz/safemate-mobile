import ExploreScreen from '@/components/explore-screen';
import type { Tab } from '@/components/main-tabs';
import NotificationsScreen from '@/components/notifications-screen';
import OpenMeetupsScreen from '@/components/open-meetups-screen';
import RateMeetupSheet, { ToRate } from '@/components/rate-meetup-sheet';
import { supabase } from '@/lib/supabase';
import { trustLevel } from '@/lib/trust';
import { Bar, Btn, C, Cloud, Loader, PopIn, Sky, T } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type IconName = keyof typeof Ionicons.glyphMap;

type UserRow = {
  username: string | null;
  trust_score: number;
  is_verified: boolean;
  travel_style: string | null;
};

type Vibe = {
  nature_score: number;
  food_score: number;
  culture_score: number;
  adventure_score: number;
};

// Icon for each travel style
const STYLE_ICON: Record<string, IconName> = {
  'Nature Lover': 'leaf-outline',
  'Food Explorer': 'restaurant-outline',
  'Culture Seeker': 'library-outline',
  'Adventure Seeker': 'trail-sign-outline',
};

// Show the location popup only once each time the app is opened
let locationPromptShown = false;

export default function HomeScreen({ onNavigate }: { onNavigate: (tab: Tab) => void }) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserRow | null>(null);
  const [vibe, setVibe] = useState<Vibe | null>(null);
  const [unread, setUnread] = useState(0);
  const [showMix, setShowMix] = useState(false);
  const [exploring, setExploring] = useState(false); // Explore Places screen
  const [showNotifs, setShowNotifs] = useState(false); // Notifications list
  const [showOpenMeetups, setShowOpenMeetups] = useState(false); // Open group meetups
  const [toRate, setToRate] = useState<ToRate[]>([]); // members to rate after meetups
  const [showRate, setShowRate] = useState(false);

  // Location
  const [locationOn, setLocationOn] = useState(false);
  const [areaName, setAreaName] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [showLocationPrompt, setShowLocationPrompt] = useState(false);

  // ---------- Load user data ----------
  const [reloadKey, setReloadKey] = useState(0); // bump to load again (e.g. after Explore)
  useEffect(() => {
    const load = async () => {
      const { data: { user: authUser } } = await supabase.auth.getUser();
      if (!authUser) return;

      const { data: u } = await supabase
        .from('users')
        .select('username, trust_score, is_verified, travel_style')
        .eq('user_id', authUser.id)
        .single();
      setUser(u);

      const { data: v } = await supabase.from('vibe_quizzes').select('*').eq('user_id', authUser.id).maybeSingle();
      setVibe(v);

      await loadUnread();

      const { data: tr } = await supabase.rpc('get_meetups_to_rate');
      setToRate((tr ?? []) as ToRate[]);

      setLoading(false);
    };
    load();
  }, [reloadKey]);

  // ---------- Notifications badge ----------
  async function loadUnread() {
    const {
      data: { user: authUser },
    } = await supabase.auth.getUser();
    if (!authUser) return;
    const { count } = await supabase
      .from('notifications')
      .select('notification_id', { count: 'exact', head: true })
      .eq('user_id', authUser.id)
      .is('read_at', null);
    setUnread(count ?? 0);
  }

  // Badge updates straight away when a new notification arrives
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();
      if (!authUser) return;
      channel = supabase
        .channel(`home-badge-${authUser.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${authUser.id}` },
          () => loadUnread(),
        )
        .subscribe();
    })();
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  // ---------- Location ----------
  const findArea = async () => {
    try {
      setLocating(true);
      const gpsOn = await Location.hasServicesEnabledAsync();
      if (!gpsOn) {
        setAreaName(null);
        Alert.alert('Location is off', 'Please turn on Location (GPS) in your phone settings.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [place] = await Location.reverseGeocodeAsync({
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
      });
      setAreaName(place?.district || place?.city || place?.subregion || place?.region || 'Current location');
    } catch (e) {
      console.log('Location error:', e);
      setAreaName('Current location');
    } finally {
      setLocating(false);
    }
  };

  // Check permission when Home opens
  useEffect(() => {
    const check = async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      if (perm.granted) {
        setLocationOn(true);
        findArea();
      } else {
        setLocationOn(false);
        if (!locationPromptShown) {
          locationPromptShown = true;
          setShowLocationPrompt(true);
        }
      }
    };
    check();
  }, []);

  const enableLocation = async () => {
    setShowLocationPrompt(false);
    const current = await Location.getForegroundPermissionsAsync();

    // Blocked before: the phone won't ask again, so open Settings
    if (!current.granted && !current.canAskAgain) {
      Alert.alert(
        'Location blocked',
        'Location access was turned off for SafeMate. Please allow it in Settings.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]
      );
      return;
    }

    const result = await Location.requestForegroundPermissionsAsync();
    if (result.granted) {
      setLocationOn(true);
      findArea();
    } else {
      setLocationOn(false);
    }
  };

  const onLocationPress = () => {
    if (locationOn) findArea(); // refresh area
    else setShowLocationPrompt(true);
  };

  // ---------- Notifications list ----------
  if (showNotifs) {
    return (
      <NotificationsScreen
        onBack={() => {
          setShowNotifs(false);
          loadUnread();
        }}
        onNavigate={onNavigate}
      />
    );
  }

  // ---------- Open meetups ----------
  if (showOpenMeetups) {
    return (
      <OpenMeetupsScreen
        onBack={() => setShowOpenMeetups(false)}
        onFindMatch={() => {
          setShowOpenMeetups(false);
          onNavigate('match');
        }}
      />
    );
  }

  // ---------- Explore Places ----------
  if (exploring) {
    return (
      <ExploreScreen
        onBack={() => {
          setExploring(false);
          setReloadKey((k) => k + 1); // vibe may have changed while exploring
        }}
      />
    );
  }

  if (loading) return <Loader />;

  // Travel vibes keep their emojis
  const vibes = [
    { label: '🌿 Nature', value: vibe?.nature_score ?? 0, color: '#84CC16', key: 'nature' },
    { label: '🍜 Food', value: vibe?.food_score ?? 0, color: '#FB7185', key: 'food' },
    { label: '🏛️ Culture', value: vibe?.culture_score ?? 0, color: '#A78BFA', key: 'culture' },
    { label: '🧗 Adventure', value: vibe?.adventure_score ?? 0, color: '#38BDF8', key: 'adventure' },
  ];
  // Top 2 vibes shown as chips in the header
  const topVibes = [...vibes].filter((v) => v.value > 0).sort((a, b) => b.value - a.value).slice(0, 2);

  const score = user?.trust_score ?? 0;
  const level = trustLevel(score);
  const travelStyle = user?.travel_style ?? 'Take the vibe quiz';
  const styleIcon = STYLE_ICON[user?.travel_style ?? ''] ?? 'compass-outline';

  const locationText = !locationOn
    ? 'Enable location'
    : locating
    ? 'Finding your area...'
    : areaName ?? 'Tap to refresh';

  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }} showsVerticalScrollIndicator={false}>
        {/* ---------- Sky header ---------- */}
        <Sky style={[styles.header, { paddingTop: insets.top + 14 }]}>
          <Cloud top={insets.top + 4} size={48} />
          <Cloud top={insets.top + 90} size={34} delay={8000} />

          <View style={styles.headerTop}>
            <Pressable style={styles.locationPill} onPress={onLocationPress} hitSlop={6}>
              <Ionicons name={locationOn ? 'location' : 'location-outline'} size={16} color={locationOn ? '#C2410C' : C.muted} />
              <Text style={styles.locationText} numberOfLines={1}>{locationText}</Text>
              {locating ? <ActivityIndicator size="small" color={C.muted} /> : <Ionicons name="chevron-down" size={14} color={C.muted} />}
            </Pressable>

            <Pressable style={styles.bell} onPress={() => setShowNotifs(true)} hitSlop={6}>
              <Ionicons name="notifications-outline" size={22} color={C.text} />
              {unread > 0 && (
                <View style={styles.bellBadge}>
                  <Text style={styles.bellBadgeText}>{unread > 9 ? '9+' : unread}</Text>
                </View>
              )}
            </Pressable>
          </View>

          <T color={C.muted} style={{ marginTop: 18 }}>Hi, @{user?.username || 'traveller'}</T>
          <T size={26} bold style={{ marginTop: 2 }}>Where to today?</T>

          {topVibes.length > 0 && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
              {topVibes.map((v) => (
                <View key={v.key} style={styles.vibeChip}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: C.text }}>{v.label} {v.value}%</Text>
                </View>
              ))}
            </View>
          )}
        </Sky>

        <View style={{ paddingHorizontal: 18 }}>
          {/* ---------- Trust score card (overlaps the header) ---------- */}
          <PopIn style={{ marginTop: -44 }}>
            <View style={[styles.card, styles.trustCard]}>
              <View style={[styles.trustIcon, { backgroundColor: user?.is_verified ? C.successSoft : C.warningSoft }]}>
                <Ionicons name={user?.is_verified ? 'shield-checkmark' : 'time-outline'} size={26} color={user?.is_verified ? C.success : '#B45309'} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <T size={12} bold color={C.muted}>Trust score</T>
                  <View style={[styles.verifiedPill, { backgroundColor: user?.is_verified ? C.successSoft : C.warningSoft }]}>
                    <Ionicons name={user?.is_verified ? 'checkmark-circle' : 'time-outline'} size={13} color={user?.is_verified ? '#15803D' : '#92400E'} />
                    <Text style={{ fontSize: 11, fontWeight: '700', color: user?.is_verified ? '#15803D' : '#92400E' }}>
                      {user?.is_verified ? 'Verified' : 'Pending'}
                    </Text>
                  </View>
                </View>
                <T size={24} bold style={{ marginTop: 2 }}>
                  {score}
                  <Text style={{ fontSize: 14, fontWeight: '600', color: C.muted }}> / 100 · {level.label}</Text>
                </T>
                <View style={{ marginTop: 8 }}><Bar value={score / 100} color={C.success} /></View>
              </View>
            </View>
          </PopIn>

          {/* ---------- Rate your meetup ---------- */}
          {toRate.length > 0 && (
            <PopIn delay={80}>
              <Pressable style={({ pressed }) => [styles.card, styles.rateCard, pressed && styles.pressed]} onPress={() => setShowRate(true)}>
                <View style={[styles.tile, { backgroundColor: '#FDE68A' }]}>
                  <Ionicons name="star" size={22} color="#B45309" />
                </View>
                <View style={{ flex: 1 }}>
                  <T bold>Rate your meetup</T>
                  <T size={13} color={C.muted} style={{ marginTop: 2 }}>
                    {toRate[0].title} · {toRate.length} {toRate.length === 1 ? 'member' : 'members'} to rate
                  </T>
                </View>
                <Ionicons name="chevron-forward" size={20} color={C.muted} />
              </Pressable>
            </PopIn>
          )}

          {/* ---------- Find a travel buddy ---------- */}
          <PopIn delay={150}>
            <Pressable style={({ pressed }) => [styles.findCard, pressed && styles.pressed]} onPress={() => onNavigate('match')}>
              <View style={styles.findIcon}>
                <Ionicons name="people" size={26} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1 }}>
                <T size={17} bold color="#FFFFFF">Find a travel buddy</T>
                <T size={13} color="#FFFFFFCC" style={{ marginTop: 2 }}>Verified buddies near you</T>
              </View>
              <Ionicons name="arrow-forward" size={22} color="#FFFFFF" />
            </Pressable>
          </PopIn>

          {/* ---------- Explore + Open meetups ---------- */}
          <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
            <PopIn delay={250} style={{ flex: 1 }}>
              <Pressable style={({ pressed }) => [styles.tileCard, { backgroundColor: C.peachSoft }, pressed && styles.pressed]} onPress={() => setExploring(true)}>
                <View style={[styles.tile, { backgroundColor: '#FFFFFF' }]}>
                  <Ionicons name="map-outline" size={22} color="#C2410C" />
                </View>
                <T bold color={C.peachText} style={{ marginTop: 12 }}>Explore places</T>
                <T size={12} color="#9A5B46" style={{ marginTop: 2 }}>Safe spots and hidden gems</T>
              </Pressable>
            </PopIn>
            <PopIn delay={330} style={{ flex: 1 }}>
              <Pressable style={({ pressed }) => [styles.tileCard, { backgroundColor: C.skySoft }, pressed && styles.pressed]} onPress={() => setShowOpenMeetups(true)}>
                <View style={[styles.tile, { backgroundColor: '#FFFFFF' }]}>
                  <Ionicons name="calendar-outline" size={22} color={C.skyText} />
                </View>
                <T bold color={C.skyText} style={{ marginTop: 12 }}>Open meetups</T>
                <T size={12} color="#3D6A8B" style={{ marginTop: 2 }}>Join your buddies' groups</T>
              </Pressable>
            </PopIn>
          </View>

          {/* ---------- Travel style + mix ---------- */}
          <PopIn delay={420}>
            <Pressable style={[styles.card, { marginTop: 12 }]} onPress={() => setShowMix(!showMix)}>
              <View style={styles.row}>
                <View style={[styles.tile, { backgroundColor: C.accentSoft }]}>
                  <Ionicons name={styleIcon} size={22} color="#5B21B6" />
                </View>
                <View style={{ flex: 1 }}>
                  <T bold>{travelStyle}</T>
                  <T size={13} color={C.muted} style={{ marginTop: 2 }}>Your travel style · tap to see your mix</T>
                </View>
                <Ionicons name={showMix ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} />
              </View>

              {showMix && (
                <View style={styles.mixBox}>
                  {vibes.map((v, i) => (
                    <View key={v.key} style={{ marginTop: 12 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}>
                        <T size={14}>{v.label}</T>
                        <T size={14} bold color={C.muted}>{v.value}%</T>
                      </View>
                      <Bar value={v.value / 100} color={v.color} delay={i * 120} />
                    </View>
                  ))}
                </View>
              )}
            </Pressable>
          </PopIn>
        </View>
      </ScrollView>

      <RateMeetupSheet
        visible={showRate}
        onClose={() => setShowRate(false)}
        onDone={async () => {
          const { data: tr } = await supabase.rpc('get_meetups_to_rate');
          setToRate((tr ?? []) as ToRate[]);
        }}
      />

      {/* ---------- Enable location popup ---------- */}
      <Modal visible={showLocationPrompt} transparent animationType="fade" onRequestClose={() => setShowLocationPrompt(false)}>
        <View style={styles.overlay}>
          <PopIn>
            <View style={styles.modalCard}>
              <View style={styles.modalIcon}>
                <Ionicons name="location" size={30} color="#C2410C" />
              </View>
              <T size={20} bold center>Enable location?</T>
              <T size={14} color={C.muted} center style={{ marginTop: 6, lineHeight: 20 }}>
                Allow SafeMate Trip to show nearby travellers and places.
              </T>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 22, alignSelf: 'stretch' }}>
                <Btn title="Not now" variant="light" onPress={() => setShowLocationPrompt(false)} style={{ flex: 1 }} />
                <Btn title="Enable" icon="location-outline" onPress={enableLocation} style={{ flex: 1 }} />
              </View>
            </View>
          </PopIn>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: 20, paddingBottom: 62, borderBottomLeftRadius: 36, borderBottomRightRadius: 36 },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  locationPill: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFFCC',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    marginRight: 'auto',
  },
  locationText: { color: C.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  bell: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFFCC', alignItems: 'center', justifyContent: 'center' },
  bellBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '800' },
  vibeChip: { backgroundColor: '#FFFFFF', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },

  card: { backgroundColor: C.card, borderRadius: 22, borderWidth: 1.5, borderColor: C.border, padding: 16 },
  pressed: { transform: [{ scale: 0.98 }] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tile: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },

  trustCard: { flexDirection: 'row', alignItems: 'center', gap: 14, shadowColor: C.primary, shadowOpacity: 0.08, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 3 },
  trustIcon: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
  verifiedPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },

  rateCard: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 12, backgroundColor: C.warningSoft, borderColor: '#FDE68A' },

  findCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: C.primary, borderRadius: 22, padding: 18, marginTop: 12 },
  findIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: '#FFFFFF26', alignItems: 'center', justifyContent: 'center' },

  tileCard: { borderRadius: 22, padding: 16, minHeight: 140 },

  mixBox: { marginTop: 12, paddingTop: 4, borderTopWidth: 1.5, borderTopColor: C.border },

  // Location popup
  overlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'center', padding: 24 },
  modalCard: { backgroundColor: '#FFFFFF', borderRadius: 26, padding: 24, alignItems: 'center' },
  modalIcon: { width: 68, height: 68, borderRadius: 34, backgroundColor: C.peachSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
});