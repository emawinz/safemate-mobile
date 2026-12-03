import CreateMeetupScreen from '@/components/create-meetup-screen';
import { getCurrentArea } from '@/lib/location';
import { supabase } from '@/lib/supabase';
import { C, Cloud, Dots, PopIn, Sky, SlideTabs, shadow, vibeColors } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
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
  danger: C.danger,
  warn: '#B45309',
  warnBg: '#FEF3C7',
};

type IconName = keyof typeof Ionicons.glyphMap;
type Tab = 'nearby' | 'gems' | 'saved';

type Category = { category_id: number; name: string; icon: string; vibe?: string | null; recommended?: boolean };

type Tag = { key: string; text: string; icon: IconName; color: string; bg: string };

// One small sticker (icon + text)
function TagPill({ t }: { t: Tag }) {
  return (
    <View style={[styles.tag, { backgroundColor: t.bg }]}>
      <Ionicons name={t.icon} size={11} color={t.color} />
      <Text style={[styles.tagText, { color: t.color }]}>{t.text}</Text>
    </View>
  );
}

// Small stickers on each place: For you, Popular, Top rated, Very near
function placeTags(s: { category: string; rating?: number | null; ratingCount?: number | null }, d: number | null, categories: Category[], myVibe: string | null): Tag[] {
  const tags: Tag[] = [];
  const vibe = categories.find((c) => c.name === s.category)?.vibe ?? null;
  if (vibe && myVibe && vibe === myVibe) tags.push({ key: 'you', text: 'For you', icon: 'sparkles-outline', color: '#5B21B6', bg: '#E8DDFB' });
  if ((s.ratingCount ?? 0) >= 1000) tags.push({ key: 'pop', text: 'Popular', icon: 'trending-up-outline', color: '#B91C1C', bg: '#FEE2E2' });
  if ((s.rating ?? 0) >= 4.5 && (s.ratingCount ?? 0) >= 50) tags.push({ key: 'top', text: 'Top rated', icon: 'star-outline', color: '#92400E', bg: '#FEF3C7' });
  if (d !== null && d < 1) tags.push({ key: 'near', text: 'Very near', icon: 'navigate-outline', color: '#334155', bg: '#F1F5F9' });
  return tags;
}

// One place on screen (from OpenStreetMap, a hidden gem, or the saved list)
type Spot = {
  key: string; // 'g:<google place id>' or 'gem:<uuid>'
  kind: 'place' | 'gem';
  name: string;
  category: string;
  lat: number;
  lng: number;
  address: string;
  distance: number | null;
  photo?: string | null;
  description?: string | null;
  rating?: number | null;
  ratingCount?: number | null;
  openNow?: boolean | null;
  mapsUri?: string | null;
  photoBy?: string | null;
  status?: string;
  isMine?: boolean;
  sharedBy?: string | null;
};

type Here = { lat: number; lng: number; area: string };

const DESC_MAX = 300;

// Distance in km (Haversine formula)
const distanceKm = (lat1: number, lng1: number, lat2: number, lng2: number) => {
  const r = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
};

const kmText = (d: number | null) => (d === null ? '' : d < 1 ? `${Math.round(d * 1000)} m` : `${d.toFixed(1)} km`);

const iconOf = (name: string, categories: Category[]): IconName => {
  const icon = categories.find((c) => c.name === name)?.icon ?? 'location-outline';
  return (icon in Ionicons.glyphMap ? icon : 'location-outline') as IconName;
};

// ---------- Google Places (through our Supabase Edge Function "places") ----------
async function searchNearby(cat: Category, here: Here): Promise<Spot[]> {
  const { data, error } = await supabase.functions.invoke('places', {
    body: { category: cat.name, lat: here.lat, lng: here.lng },
  });
  if (error) {
    // Show the real reason from the server (not just "non-2xx status code")
    let msg = error.message;
    try {
      const body = await (error as any).context?.json();
      if (body?.error) msg = body.error;
    } catch {}
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);

  return ((data?.places ?? []) as any[])
    .map(
      (p) =>
        ({
          key: `g:${p.id}`,
          kind: 'place',
          name: p.name,
          category: cat.name,
          lat: p.lat,
          lng: p.lng,
          address: p.address,
          distance: distanceKm(here.lat, here.lng, p.lat, p.lng),
          photo: p.photo,
          photoBy: p.photoBy,
          rating: p.rating,
          ratingCount: p.ratingCount,
          openNow: p.openNow,
          mapsUri: p.mapsUri,
        }) as Spot,
    )
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0));
}

// Vibe learning: tell the server what I did with a place (open / save / meetup).
// The server turns it into nature / food / culture / adventure points.
const logInteraction = (s: Spot, action: 'view' | 'save' | 'meetup') => {
  if (!s.category) return;
  supabase
    .rpc('log_interaction', { p_category: s.category, p_action: action, p_place_key: s.key })
    .then(({ error }: { error: { message: string } | null }) => {
      if (error) console.log('Log interaction error:', error.message);
    });
};

// "4.5 (1,203)  ·  Open now"
const ratingText = (s: Spot) => {
  const parts: string[] = [];
  if (s.rating) parts.push(`${s.rating.toFixed(1)} (${(s.ratingCount ?? 0).toLocaleString()})`);
  if (s.openNow === true) parts.push('Open now');
  if (s.openNow === false) parts.push('Closed');
  return parts.join('  ·  ');
};

export default function ExploreScreen({ onBack }: { onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>('nearby');
  const [here, setHere] = useState<Here | null>(null);
  const [locError, setLocError] = useState('');

  const [categories, setCategories] = useState<Category[]>([]);
  const [category, setCategory] = useState<Category | null>(null);
  const [nearby, setNearby] = useState<Spot[]>([]);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState('');

  // Search any place by name (Google, nearest first)
  const [search, setSearch] = useState('');
  const [searchResults, setSearchResults] = useState<Spot[]>([]);
  const [searching, setSearching] = useState(false);
  const [showCats, setShowCats] = useState(false); // category filter sheet

  const [gems, setGems] = useState<Spot[]>([]);
  const [gemsLoading, setGemsLoading] = useState(false);

  const [saved, setSaved] = useState<Spot[]>([]);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());

  const [open, setOpen] = useState<Spot | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [meetupAt, setMeetupAt] = useState<Spot | null>(null);

  // Android back button
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (meetupAt)
        setMeetupAt(null); // close the meetup form first
      else onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, meetupAt]);

  // ---------- First load: location + categories + saved ----------
  useEffect(() => {
    (async () => {
      try {
        const loc = await getCurrentArea();
        setHere({ lat: loc.latitude, lng: loc.longitude, area: loc.area });
      } catch (e) {
        console.log('Explore location error:', e);
        setLocError('Please turn on location to explore places near you.');
      }
      // Categories in my order: the ones matching my travel vibe come first
      const { data, error } = await supabase.rpc('get_explore_categories');
      if (error) console.log('Categories error:', error);
      const list = (data ?? []) as Category[];
      setCategories(list);
      setCategory(list[0] ?? null);
    })();
    loadSaved();
  }, []);

  // ---------- Nearby (when category or location changes) ----------
  useEffect(() => {
    if (!here || !category) return;
    let cancelled = false;
    (async () => {
      setNearbyLoading(true);
      setNearbyError('');
      try {
        const list = await searchNearby(category, here);
        if (!cancelled) setNearby(list);
      } catch (e: any) {
        if (!cancelled) {
          setNearby([]);
          setNearbyError(
            e?.message ? `Could not load places: ${e.message}` : 'Could not load places. Check your internet and try again.',
          );
        }
      }
      if (!cancelled) setNearbyLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [here, category]);

  // ---------- Search (waits until the user stops typing) ----------
  const searchText = search.trim();
  const isSearching = searchText.length >= 2;
  useEffect(() => {
    if (!isSearching) {
      setSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearching(true);
      const { data, error } = await supabase.functions.invoke('places', {
        body: { query: searchText, lat: here?.lat ?? null, lng: here?.lng ?? null },
      });
      if (cancelled) return;
      if (error || data?.error) {
        console.log('Explore search error:', error ?? data?.error);
        setSearchResults([]);
      } else {
        setSearchResults(
          ((data?.places ?? []) as any[]).map(
            (p) =>
              ({
                key: `g:${p.id}`,
                kind: 'place',
                name: p.name,
                category: 'Search result',
                lat: p.lat,
                lng: p.lng,
                address: p.address,
                distance: typeof p.km === 'number' ? p.km : here ? distanceKm(here.lat, here.lng, p.lat, p.lng) : null,
                photo: null,
              }) as Spot,
          ),
        );
      }
      setSearching(false);
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchText, here]);

  // ---------- Hidden gems ----------
  const loadGems = async () => {
    if (!here) return;
    setGemsLoading(true);
    const { data, error } = await supabase.rpc('get_hidden_gems', {
      p_latitude: here.lat,
      p_longitude: here.lng,
      p_radius_km: 50,
    });
    if (error) console.log('Hidden gems error:', error);
    setGems(
      ((data ?? []) as any[]).map((g) => ({
        key: `gem:${g.gem_id}`,
        kind: 'gem',
        name: g.name,
        category: g.category ?? 'Hidden gem',
        lat: g.latitude,
        lng: g.longitude,
        address: g.area_name ?? '',
        distance: g.distance_km === null ? null : Number(g.distance_km),
        photo: g.photo_url,
        description: g.description,
        status: g.status,
        isMine: g.is_mine,
        sharedBy: g.shared_by,
      })),
    );
    setGemsLoading(false);
  };

  useEffect(() => {
    if (tab === 'gems') loadGems();
    if (tab === 'saved') loadSaved();
  }, [tab, here]);

  // ---------- Saved places ----------
  async function loadSaved() {
    const { data, error } = await supabase
      .from('saved_places')
      .select('place_key, name, category, address, latitude, longitude, photo_url')
      .order('created_at', { ascending: false });
    if (error) {
      console.log('Saved places error:', error);
      return;
    }
    const list = ((data ?? []) as any[]).map(
      (s) =>
        ({
          key: s.place_key,
          kind: String(s.place_key).startsWith('gem:') ? 'gem' : 'place',
          name: s.name,
          category: s.category ?? '',
          lat: s.latitude,
          lng: s.longitude,
          address: s.address ?? '',
          distance: null,
          photo: s.photo_url,
        }) as Spot,
    );
    setSaved(list);
    setSavedKeys(new Set(list.map((s) => s.key)));
  }

  const toggleSave = async (s: Spot) => {
    const isSaved = savedKeys.has(s.key);
    if (!isSaved) logInteraction(s, 'save');
    // Show the change straight away
    setSavedKeys((prev) => {
      const next = new Set(prev);
      if (isSaved) next.delete(s.key);
      else next.add(s.key);
      return next;
    });

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      Alert.alert('Log in first', 'Please log in to save places.');
      loadSaved();
      return;
    }

    const { error } = isSaved
      ? await supabase.from('saved_places').delete().eq('user_id', user.id).eq('place_key', s.key)
      : await supabase.from('saved_places').insert({
          user_id: user.id,
          place_key: s.key,
          name: s.name,
          category: s.category,
          address: s.address,
          latitude: s.lat,
          longitude: s.lng,
          photo_url: s.photo ?? null,
        });
    if (error) Alert.alert('Something went wrong', error.message);
    loadSaved();
  };

  const directions = (s: Spot) =>
    Linking.openURL(s.mapsUri ?? `https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`).catch(() =>
      Alert.alert('Could not open maps'),
    );

  // ---------- Create a meetup at this place ----------
  if (meetupAt) {
    return (
      <CreateMeetupScreen
        initialPlace={{
          id: meetupAt.key,
          name: meetupAt.name,
          address: meetupAt.address || meetupAt.category,
          lat: meetupAt.lat,
          lng: meetupAt.lng,
          safe: true, // public place categories and approved gems only
        }}
        onClose={() => setMeetupAt(null)}
        onCreated={() => logInteraction(meetupAt, 'meetup')}
      />
    );
  }

  // ---------- Pieces ----------
  const withDistance = (s: Spot): Spot =>
    s.distance === null && here ? { ...s, distance: distanceKm(here.lat, here.lng, s.lat, s.lng) } : s;

  // Big photo card (Google photo on top, name strip at the bottom)
  const SpotRow = ({ s }: { s: Spot }) => {
    const isSaved = savedKeys.has(s.key);
    const d = withDistance(s).distance;
    const tags = s.kind === 'place' ? placeTags(s, d, categories, myVibe) : [];
    const forYou = tags.some((t) => t.key === 'you');
    const otherTags = tags.filter((t) => t.key !== 'you');
    return (
      <Pressable
        style={styles.row}
        onPress={() => {
          setOpen(withDistance(s));
          logInteraction(s, 'view');
        }}
      >
        {s.photo ? (
          <Image source={{ uri: s.photo }} style={styles.cardPhoto} />
        ) : (
          <View style={[styles.cardPhoto, styles.cardPhotoEmpty]}>
            <Ionicons
              name={s.kind === 'gem' ? 'diamond-outline' : iconOf(s.category, categories)}
              size={40}
              color="#5B21B6"
            />
          </View>
        )}

        {/* rating / open on the photo */}
        {ratingText(s) ? (
          <View style={styles.photoTag}>
            {s.rating ? <Ionicons name="star" size={12} color="#F59E0B" /> : null}
            <Text style={[styles.photoTagText, s.openNow === false && { color: COLORS.danger }]} numberOfLines={1}>
              {ratingText(s)}
            </Text>
          </View>
        ) : null}

        <Pressable onPress={() => toggleSave(s)} hitSlop={10} style={styles.saveBtn}>
          <Ionicons name={isSaved ? 'bookmark' : 'bookmark-outline'} size={17} color={isSaved ? COLORS.primary : COLORS.text} />
        </Pressable>

        {/* name strip */}
        <View style={styles.cardBody}>
          <Text style={styles.rowName} numberOfLines={1}>
            {s.name}
          </Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {[s.category, kmText(d)].filter(Boolean).join('  ·  ')}
            {forYou ? <Text style={{ color: C.accent, fontWeight: '700' }}>  ·  For you</Text> : null}
          </Text>
          {otherTags.length ? (
            <View style={styles.tagRow}>
              {otherTags.slice(0, 3).map((t) => (
                <TagPill key={t.key} t={t} />
              ))}
            </View>
          ) : null}
        </View>
      </Pressable>
    );
  };

  const GemCard = ({ s }: { s: Spot }) => {
    const isSaved = savedKeys.has(s.key);
    return (
      <Pressable
        style={styles.gemCard}
        onPress={() => {
          setOpen(s);
          logInteraction(s, 'view');
        }}
      >
        {s.photo ? (
          <Image source={{ uri: s.photo }} style={styles.gemPhoto} />
        ) : (
          <View style={[styles.gemPhoto, styles.gemPhotoEmpty]}>
            <Ionicons name="diamond-outline" size={34} color={COLORS.primary} />
          </View>
        )}
        {s.status === 'pending' && (
          <View style={styles.pendingTag}>
            <Ionicons name="time-outline" size={12} color={COLORS.warn} />
            <Text style={styles.pendingText}>Waiting for review</Text>
          </View>
        )}
        <View style={{ padding: 12 }}>
          <View style={styles.gemTitleRow}>
            <Text style={styles.gemName} numberOfLines={1}>
              {s.name}
            </Text>
            <Pressable onPress={() => toggleSave(s)} hitSlop={10}>
              <Ionicons
                name={isSaved ? 'bookmark' : 'bookmark-outline'}
                size={20}
                color={isSaved ? COLORS.primary : COLORS.muted}
              />
            </Pressable>
          </View>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {[s.category, kmText(s.distance), s.address].filter(Boolean).join('  ·  ')}
          </Text>
          {s.description ? (
            <Text style={styles.gemDesc} numberOfLines={2}>
              {s.description}
            </Text>
          ) : null}
          {s.sharedBy ? <Text style={styles.gemBy}>Shared by @{s.sharedBy}</Text> : null}
        </View>
      </Pressable>
    );
  };

  const Empty = ({ icon, title, desc }: { icon: IconName; title: string; desc: string }) => (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={30} color={COLORS.primary} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyDesc}>{desc}</Text>
    </View>
  );

  // My strongest vibe (for the "For you" sticker)
  const myVibe = categories.find((c) => c.recommended && c.vibe)?.vibe ?? null;

  // ---------- Body per tab ----------
  let body;
  if (locError) {
    body = <Empty icon="location-outline" title="Location needed" desc={locError} />;
  } else if (!here) {
    body = <View style={{ marginTop: 40, alignItems: 'center' }}><Dots /></View>;
  } else if (tab === 'nearby') {
    const list = isSearching ? searchResults : nearby;
    const busy = isSearching ? searching : nearbyLoading;
    body = (
      <View style={{ flex: 1 }}>
        <FlatList
          data={list}
          keyExtractor={(s) => s.key}
          renderItem={({ item, index }) => <PopIn delay={Math.min(index, 6) * 60}><SpotRow s={item} /></PopIn>}
          contentContainerStyle={{ padding: 16, paddingTop: 6, gap: 14, paddingBottom: 30 }}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={
            <>
              {/* Category bubbles scroll away with the list (no line under them) */}
              {!isSearching && categories.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ flexGrow: 0, marginHorizontal: -16, marginBottom: 10 }}
                  contentContainerStyle={styles.bubbleRow}
                >
                  {categories.map((c) => {
                    const active = category?.category_id === c.category_id;
                    const v = c.vibe ? vibeColors[c.vibe] : undefined;
                    const bg = active ? C.primary : v?.bg ?? C.field;
                    const fg = active ? '#FFFFFF' : v?.text ?? COLORS.text;
                    return (
                      <Pressable
                        key={c.category_id}
                        style={[styles.bubble, { backgroundColor: bg }]}
                        onPress={() => {
                          setCategory(c);
                          setSearch('');
                        }}
                      >
                        <Ionicons name={iconOf(c.name, categories)} size={14} color={fg} />
                        <Text style={[styles.bubbleText, { color: fg }]}>{c.name}</Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              )}
              {!busy && list.length > 0 ? (
                <Text style={styles.listHint}>
                  {isSearching
                    ? `${list.length} results for "${searchText}" · nearest first`
                    : `${list.length} ${category?.name.toLowerCase()} places near you · from Google Maps`}
                </Text>
              ) : null}
            </>
          }
          ListEmptyComponent={
            busy ? (
              <View style={{ marginTop: 30, alignItems: 'center' }}><Dots /></View>
            ) : isSearching ? (
              <Empty icon="search-outline" title="No places found" desc={`Nothing near you matches "${searchText}". Try another name.`} />
            ) : nearbyError ? (
              <Empty icon="cloud-offline-outline" title="Something went wrong" desc={nearbyError} />
            ) : (
              <Empty
                icon="map-outline"
                title="Nothing found nearby"
                desc={`No ${category?.name.toLowerCase() ?? 'places'} found near you. Try another category.`}
              />
            )
          }
        />
      </View>
    );
  } else if (tab === 'gems') {
    body = (
      <FlatList
        data={gems}
        keyExtractor={(s) => s.key}
        renderItem={({ item, index }) => <PopIn delay={Math.min(index, 6) * 60}><GemCard s={item} /></PopIn>}
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 }}
        onRefresh={loadGems}
        refreshing={false}
        ListHeaderComponent={
          <Pressable style={styles.shareBtn} onPress={() => setShowAdd(true)}>
            <Ionicons name="add-circle-outline" size={20} color={COLORS.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.shareTitle}>Share a hidden gem</Text>
              <Text style={styles.shareDesc}>A secret spot other travellers would love</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={COLORS.primary} />
          </Pressable>
        }
        ListEmptyComponent={
          gemsLoading ? (
            <View style={{ marginTop: 30, alignItems: 'center' }}><Dots /></View>
          ) : (
            <Empty
              icon="diamond-outline"
              title="No hidden gems yet"
              desc="Be the first to share a secret spot near you."
            />
          )
        }
      />
    );
  } else {
    body = (
      <FlatList
        data={saved}
        keyExtractor={(s) => s.key}
        renderItem={({ item, index }) => <PopIn delay={Math.min(index, 6) * 60}><SpotRow s={item} /></PopIn>}
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 30 }}
        onRefresh={loadSaved}
        refreshing={false}
        ListEmptyComponent={
          <Empty
            icon="bookmark-outline"
            title="No saved places"
            desc="Tap the bookmark on any place to save it here."
          />
        }
      />
    );
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: 'nearby', label: 'Nearby' },
    { key: 'gems', label: 'Hidden Gems' },
    { key: 'saved', label: 'Saved' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      {/* ---------- Sky header ---------- */}
      <Sky style={[styles.header, { paddingTop: insets.top + 12 }]}>
        <Cloud top={insets.top + 8} size={44} />
        <View style={styles.headerRow}>
          <Pressable onPress={onBack} hitSlop={10} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={COLORS.text} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Explore Places</Text>
            {here ? (
              <View style={styles.subtitleRow}>
                <Ionicons name="location-outline" size={13} color={C.accent} />
                <Text style={styles.subtitle} numberOfLines={1}>
                  Near {here.area}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Search (Nearby only) with the filter button inside */}
        {tab === 'nearby' && here ? (
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={COLORS.muted} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search places..."
              placeholderTextColor={C.faint}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
            />
            {searching ? (
              <ActivityIndicator size="small" color={C.accent} />
            ) : search ? (
              <Pressable onPress={() => setSearch('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={COLORS.muted} />
              </Pressable>
            ) : null}
            <Pressable onPress={() => setShowCats(true)} hitSlop={8} style={styles.filterIcon}>
              <Ionicons name="options-outline" size={18} color={COLORS.primary} />
            </Pressable>
          </View>
        ) : null}

        {/* Nearby / Hidden gems / Saved (tap or drag) */}
        <SlideTabs
          small
          style={{ marginTop: 12, backgroundColor: '#FFFFFF99' }}
          tabs={tabs}
          value={tab}
          onChange={setTab}
        />
      </Sky>

      <View style={{ flex: 1 }}>{body}</View>

      {/* ---------- Place details ---------- */}
      <Modal visible={!!open} transparent animationType="slide" onRequestClose={() => setOpen(null)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setOpen(null)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            {open && (
              <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 520 }}>
                {open.photo ? <Image source={{ uri: open.photo }} style={styles.detailPhoto} /> : null}
                <View style={styles.detailHead}>
                  <View style={styles.detailIcon}>
                    <Ionicons
                      name={open.kind === 'gem' ? 'diamond-outline' : iconOf(open.category, categories)}
                      size={22}
                      color={COLORS.primary}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailName}>{open.name}</Text>
                    <Text style={styles.rowMeta}>
                      {[open.category, kmText(open.distance)].filter(Boolean).join('  ·  ')}
                    </Text>
                    {open.kind === 'place' && (
                      <View style={styles.tagRow}>
                        {placeTags(open, open.distance, categories, myVibe).map((t) => (
                          <TagPill key={t.key} t={t} />
                        ))}
                      </View>
                    )}
                  </View>
                </View>

                {open.status === 'pending' && (
                  <View style={styles.noteBox}>
                    <Ionicons name="time-outline" size={16} color={COLORS.warn} />
                    <Text style={styles.noteText}>Waiting for admin review. Only you can see it for now.</Text>
                  </View>
                )}

                {open.description ? <Text style={styles.detailDesc}>{open.description}</Text> : null}

                {open.address ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="location-outline" size={16} color={COLORS.muted} />
                    <Text style={styles.infoText}>{open.address}</Text>
                  </View>
                ) : null}
                {ratingText(open) ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="star" size={16} color="#F59E0B" />
                    <Text style={[styles.infoText, { color: COLORS.text, fontWeight: '600' }]}>{ratingText(open)}</Text>
                  </View>
                ) : null}
                {open.photoBy ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="camera-outline" size={16} color={COLORS.muted} />
                    <Text style={styles.infoText}>Photo: {open.photoBy} (Google Maps)</Text>
                  </View>
                ) : null}
                {open.sharedBy ? (
                  <View style={styles.infoRow}>
                    <Ionicons name="person-outline" size={16} color={COLORS.muted} />
                    <Text style={styles.infoText}>Shared by @{open.sharedBy}</Text>
                  </View>
                ) : null}

                <View style={styles.detailBtns}>
                  <Pressable style={styles.outlineBtn} onPress={() => directions(open)}>
                    <Ionicons name="navigate-outline" size={16} color={COLORS.text} />
                    <Text style={styles.outlineText}>Directions</Text>
                  </Pressable>
                  <Pressable style={styles.outlineBtn} onPress={() => toggleSave(open)}>
                    <Ionicons
                      name={savedKeys.has(open.key) ? 'bookmark' : 'bookmark-outline'}
                      size={16}
                      color={savedKeys.has(open.key) ? COLORS.primary : COLORS.text}
                    />
                    <Text style={styles.outlineText}>{savedKeys.has(open.key) ? 'Saved' : 'Save'}</Text>
                  </Pressable>
                </View>

                {open.status !== 'pending' && (
                  <Pressable
                    style={styles.primaryBtn}
                    onPress={() => {
                      const s = open;
                      setOpen(null);
                      setMeetupAt(s);
                    }}
                  >
                    <Ionicons name="people-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.primaryText}>Create Meetup Here</Text>
                  </Pressable>
                )}
              </ScrollView>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Category filter (one sheet, no scrolling row) ---------- */}
      <Modal visible={showCats} transparent animationType="slide" onRequestClose={() => setShowCats(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setShowCats(false)}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <View style={styles.catHead}>
              <Text style={styles.catTitle}>Category</Text>
              <Pressable onPress={() => setShowCats(false)} hitSlop={10}>
                <Text style={styles.catDone}>Done</Text>
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
              {[
                { title: 'Recommended for you', list: categories.filter((c) => c.recommended) },
                {
                  title: categories.some((c) => c.recommended) ? 'Other categories' : 'All categories',
                  list: categories.filter((c) => !c.recommended),
                },
              ]
                .filter((g) => g.list.length > 0)
                .map((g) => (
                  <View key={g.title}>
                    <Text style={styles.catGroup}>{g.title}</Text>
                    <View style={styles.catList}>
                      {g.list.map((c, i) => {
                        const active = category?.category_id === c.category_id;
                        return (
                          <Pressable
                            key={c.category_id}
                            style={({ pressed }) => [
                              styles.catRow,
                              i > 0 && styles.catRowBorder,
                              pressed && { backgroundColor: '#F6F3FF' },
                            ]}
                            onPress={() => {
                              setCategory(c);
                              setSearch('');
                              setShowCats(false);
                            }}
                          >
                            <Ionicons name={iconOf(c.name, categories)} size={19} color={active ? COLORS.primary : COLORS.muted} />
                            <Text style={[styles.catText, active && { color: COLORS.primary, fontWeight: '700' }]}>{c.name}</Text>
                            {active && <Ionicons name="checkmark" size={20} color={COLORS.primary} />}
                          </Pressable>
                        );
                      })}
                    </View>
                  </View>
                ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* ---------- Share a hidden gem ---------- */}
      <AddGemSheet
        visible={showAdd}
        here={here}
        categories={categories}
        onClose={() => setShowAdd(false)}
        onDone={() => {
          setShowAdd(false);
          loadGems();
          Alert.alert('Thank you!', 'Your hidden gem was sent for review. It will appear for others once approved.');
        }}
      />
    </View>
  );
}

// ============================================================
// Share a hidden gem (photo, name, category, description, my location)
// ============================================================
function AddGemSheet({
  visible,
  here,
  categories,
  onClose,
  onDone,
}: {
  visible: boolean;
  here: Here | null;
  categories: Category[];
  onClose: () => void;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [photo, setPhoto] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [desc, setDesc] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [keyboard, setKeyboard] = useState(0);

  // Keep the form above the keyboard
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, (e) => setKeyboard(e.endCoordinates.height));
    const s2 = Keyboard.addListener(hideEvt, () => setKeyboard(0));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const reset = () => {
    setPhoto(null);
    setName('');
    setCategory(null);
    setDesc('');
    setError('');
  };

  const close = () => {
    reset();
    onClose();
  };

  const pickPhoto = async () => {
    try {
      const ImagePicker = require('expo-image-picker');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [16, 9],
        quality: 0.7,
      });
      if (!result.canceled) setPhoto(result.assets[0].uri);
    } catch (e) {
      console.log('Image picker error:', e);
      setError('Could not open your photos. Please try again.');
    }
  };

  const submit = async () => {
    setError('');
    if (!here) return setError('Location is not ready yet. Please wait a moment.');
    if (name.trim().length < 3) return setError('Please give the place a name (at least 3 characters).');
    if (!category) return setError('Please choose a category.');

    setSaving(true);
    let photoUrl: string | null = null;
    let path: string | null = null;
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error('Please log in first.');

      if (photo) {
        path = `${user.id}/gem-${Date.now()}.jpg`;
        const res = await fetch(photo);
        const body = await res.arrayBuffer();
        const { error: upErr } = await supabase.storage.from('gems').upload(path, body, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
        photoUrl = supabase.storage.from('gems').getPublicUrl(path).data.publicUrl;
      }

      const { error: dbErr } = await supabase.rpc('submit_hidden_gem', {
        p_name: name.trim(),
        p_description: desc.trim(),
        p_category: category,
        p_latitude: here.lat,
        p_longitude: here.lng,
        p_area: here.area,
        p_photo_url: photoUrl,
      });
      if (dbErr) {
        if (path) await supabase.storage.from('gems').remove([path]); // clean up if blocked
        throw dbErr;
      }
      reset();
      onDone();
    } catch (e: any) {
      setError(e?.message ?? 'Could not share. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.sheetOverlay} onPress={close}>
        <Pressable
          style={[styles.sheet, { paddingBottom: keyboard > 0 ? keyboard + 12 : insets.bottom + 16 }]}
          onPress={() => {}}
        >
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>Share a hidden gem</Text>

          <ScrollView
            style={{ maxHeight: keyboard > 0 ? 260 : 520 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <Pressable style={styles.pickBox} onPress={pickPhoto}>
              {photo ? (
                <Image source={{ uri: photo }} style={styles.pickImage} />
              ) : (
                <View style={styles.pickEmpty}>
                  <Ionicons name="image-outline" size={30} color={COLORS.primary} />
                  <Text style={styles.pickText}>Add a photo (optional)</Text>
                </View>
              )}
            </Pressable>

            <Text style={styles.formLabel}>Place name</Text>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="e.g. Secret waterfall at Ulu Yam"
              placeholderTextColor={COLORS.muted}
              maxLength={60}
            />

            <Text style={styles.formLabel}>Category</Text>
            <View style={styles.chipWrap}>
              {categories.map((c) => {
                const active = category === c.name;
                return (
                  <Pressable
                    key={c.category_id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => setCategory(c.name)}
                  >
                    <Text style={[styles.chipText, active && { color: '#FFFFFF' }]}>{c.name}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.formLabel}>Why is it special?</Text>
            <TextInput
              style={[styles.input, { height: 90, textAlignVertical: 'top' }]}
              value={desc}
              onChangeText={(t) => setDesc(t.slice(0, DESC_MAX))}
              placeholder="Tell travellers what makes this place worth visiting"
              placeholderTextColor={COLORS.muted}
              multiline
            />
            <Text style={styles.counter}>
              {desc.length}/{DESC_MAX}
            </Text>

            <View style={styles.locBox}>
              <Ionicons name="navigate" size={16} color={COLORS.primary} />
              <Text style={styles.locText} numberOfLines={2}>
                Location: your current spot{here ? ` (${here.area})` : ''}. Share it while you are at the place.
              </Text>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={18} color={COLORS.danger} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}
          </ScrollView>

          <Pressable style={[styles.primaryBtn, saving && { opacity: 0.8 }]} onPress={submit} disabled={saving}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Send for Review</Text>}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Header
  header: {
    paddingHorizontal: 16,
    paddingBottom: 18,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFFCC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 24, fontWeight: '800', color: COLORS.text },
  subtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  subtitle: { fontSize: 13, color: COLORS.muted, fontWeight: '600', flexShrink: 1 },
  segment: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF99',
    borderRadius: 999,
    padding: 4,
    marginTop: 16,
  },
  segmentItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999 },
  segmentActive: { backgroundColor: '#FFFFFF', ...shadow },
  segmentText: { color: COLORS.muted, fontWeight: '700', fontSize: 13 },

  // Chips
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  chipActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  tagText: { fontSize: 10.5, fontWeight: '700' },
  chipText: { fontSize: 13, fontWeight: '600', color: COLORS.muted },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toolsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.card,
    borderRadius: 999,
    paddingLeft: 14,
    paddingRight: 6,
    height: 46,
    marginTop: 14,
  },
  filterIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  bubbleRow: { gap: 8, paddingHorizontal: 16, paddingTop: 8 },
  bubble: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, height: 34, borderRadius: 999 },
  bubbleText: { fontSize: 13, fontWeight: '700' },
  searchInput: { flex: 1, fontSize: 15, color: COLORS.text, paddingVertical: 0 },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 46,
    maxWidth: 150,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  filterText: { fontSize: 14, fontWeight: '600', color: COLORS.text, flexShrink: 1 },
  catHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  catTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  catDone: { fontSize: 15, fontWeight: '700', color: COLORS.primary },
  catGroup: { fontSize: 12, fontWeight: '600', color: COLORS.muted, marginTop: 14, marginBottom: 6 },
  catList: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 18, overflow: 'hidden', backgroundColor: COLORS.card },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, height: 50 },
  catRowBorder: { borderTopWidth: 1, borderTopColor: COLORS.border },
  catText: { flex: 1, fontSize: 15, color: COLORS.text },
  listHint: { fontSize: 12, color: COLORS.muted, fontWeight: '600', marginBottom: 8 },

  // Place row
  row: {
    backgroundColor: COLORS.card,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: COLORS.border,
    ...shadow,
  },
  cardPhoto: { width: '100%', height: 160 },
  cardPhotoEmpty: { backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  cardBody: { paddingHorizontal: 14, paddingVertical: 11 },
  photoTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    maxWidth: '70%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFFEE',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  photoTagText: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  rowIcon: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowName: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  rowMeta: { fontSize: 12, color: COLORS.muted, marginTop: 2 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  ratingText: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  rowAddr: { fontSize: 12, color: COLORS.muted, marginTop: 1 },
  saveBtn: { position: 'absolute', top: 10, right: 10, width: 34, height: 34, borderRadius: 17, backgroundColor: '#FFFFFFEE', alignItems: 'center', justifyContent: 'center' },

  // Hidden gem card
  gemCard: {
    backgroundColor: COLORS.card,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: COLORS.border,
    ...shadow,
  },
  gemPhoto: { width: '100%', aspectRatio: 16 / 9 },
  gemPhotoEmpty: { backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  gemTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gemName: { flex: 1, fontSize: 16, fontWeight: '800', color: COLORS.text },
  gemDesc: { fontSize: 13, color: COLORS.text, lineHeight: 19, marginTop: 6 },
  gemBy: { fontSize: 12, color: COLORS.primary, fontWeight: '600', marginTop: 6 },
  pendingTag: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.warnBg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  pendingText: { fontSize: 11, fontWeight: '700', color: COLORS.warn },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 22,
    padding: 16,
  },
  shareTitle: { fontSize: 14, fontWeight: '800', color: COLORS.primary },
  shareDesc: { fontSize: 12, color: COLORS.primary, marginTop: 1 },

  // Empty
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24 },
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

  // Sheets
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
    marginBottom: 12,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginBottom: 12 },

  // Place details
  detailPhoto: { width: '100%', aspectRatio: 16 / 9, borderRadius: 20, marginBottom: 12 },
  detailHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  detailIcon: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: COLORS.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailName: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  detailDesc: { fontSize: 14, color: COLORS.text, lineHeight: 20, marginTop: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 10 },
  infoText: { flex: 1, fontSize: 13, color: COLORS.muted, lineHeight: 19 },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.warnBg,
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
  },
  noteText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.warn },
  detailBtns: { flexDirection: 'row', gap: 8, marginTop: 16 },
  outlineBtn: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderRadius: 999,
  },
  outlineText: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  primaryBtn: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: 999,
    marginTop: 12,
  },
  primaryText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },

  // Share form
  pickBox: {
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: COLORS.border,
    borderStyle: 'dashed',
  },
  pickImage: { width: '100%', aspectRatio: 16 / 9 },
  pickEmpty: { height: 130, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.bg },
  pickText: { fontSize: 13, color: COLORS.primary, fontWeight: '600' },
  formLabel: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginTop: 14, marginBottom: 6 },
  input: {
    backgroundColor: C.field,
    borderWidth: 0,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.text,
  },
  counter: { textAlign: 'right', fontSize: 11, color: COLORS.muted, marginTop: 4 },
  locBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primaryLight,
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
  },
  locText: { flex: 1, fontSize: 12, color: COLORS.primary, fontWeight: '600' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FEE2E2',
    borderRadius: 14,
    padding: 12,
    marginTop: 12,
  },
  errorText: { flex: 1, color: COLORS.danger, fontSize: 13 },
});