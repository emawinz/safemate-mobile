import { supabase } from '@/lib/supabase';
import { C, Dots } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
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
  text: C.text,
  muted: C.muted,
  border: C.border,
  error: C.danger,
  errorBg: C.dangerSoft,
};

const CAPTION_MAX = 300;

export type FeedRequest = {
  requester_id: string;
  username: string | null;
  profile_photo: string | null;
  created_at: string;
};

// ---------- New post ----------
export function NewPostSheet({
  visible,
  userId,
  onClose,
  onPosted,
}: {
  visible: boolean;
  userId: string;
  onClose: () => void;
  onPosted: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [image, setImage] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');

  const close = () => {
    setImage(null);
    setCaption('');
    setError('');
    onClose();
  };

  const pickImage = async () => {
    try {
      const ImagePicker = require('expo-image-picker');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (!result.canceled) setImage(result.assets[0].uri);
    } catch (e) {
      console.log('Image picker error:', e);
      setError('Could not open your photos. Please try again.');
    }
  };

  const post = async () => {
    setError('');
    if (!image) return setError('Please choose a photo.');
    setPosting(true);
    try {
      const path = `${userId}/post-${Date.now()}.jpg`;
      const res = await fetch(image);
      const body = await res.arrayBuffer();
      const { error: upErr } = await supabase.storage.from('posts').upload(path, body, { contentType: 'image/jpeg' });
      if (upErr) throw upErr;
      const url = supabase.storage.from('posts').getPublicUrl(path).data.publicUrl;

      const { error: dbErr } = await supabase.rpc('create_post', { p_image_url: url, p_caption: caption.trim() });
      if (dbErr) {
        await supabase.storage.from('posts').remove([path]); // clean up if the post was blocked
        throw dbErr;
      }

      setImage(null);
      setCaption('');
      onPosted();
      onClose();
    } catch (e: any) {
      setError(e?.message ?? 'Could not post. Please try again.');
    } finally {
      setPosting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.sheetOverlay} onPress={close}>
          <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <View style={styles.titleRow}>
              <View style={styles.titleIcon}>
                <Ionicons name="images-outline" size={18} color="#5B21B6" />
              </View>
              <Text style={[styles.sheetTitle, { flex: 1, marginBottom: 0 }]}>New post</Text>
              <Pressable onPress={close} hitSlop={10} style={styles.closeBtn}>
                <Ionicons name="close" size={18} color={COLORS.text} />
              </Pressable>
            </View>

            <Pressable style={styles.pickBox} onPress={pickImage}>
              {image ? (
                <View>
                  <Image source={{ uri: image }} style={styles.pickImage} />
                  <View style={styles.changeTag}>
                    <Ionicons name="swap-horizontal" size={13} color="#FFFFFF" />
                    <Text style={styles.changeTagText}>Change</Text>
                  </View>
                </View>
              ) : (
                <View style={styles.pickEmpty}>
                  <View style={styles.pickIcon}>
                    <Ionicons name="image-outline" size={30} color="#5B21B6" />
                  </View>
                  <Text style={styles.pickText}>Tap to choose a photo</Text>
                  <Text style={styles.pickSub}>Share a moment from your trip</Text>
                </View>
              )}
            </Pressable>

            <TextInput
              style={styles.captionInput}
              value={caption}
              onChangeText={(t) => setCaption(t.slice(0, CAPTION_MAX))}
              placeholder="Write a caption..."
              placeholderTextColor={COLORS.muted}
              multiline
              textAlignVertical="top"
            />
            <Text style={styles.counter}>
              {caption.length}/{CAPTION_MAX}
            </Text>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={18} color={COLORS.error} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Pressable style={[styles.primaryBtn, posting && { opacity: 0.8 }]} onPress={post} disabled={posting}>
              {posting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryText}>Share</Text>}
            </Pressable>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------- Followers / Following list ----------
export type FollowKind = 'followers' | 'following';

type FollowPerson = {
  user_id: string;
  username: string | null;
  profile_photo: string | null;
  is_verified: boolean;
};

export function FollowListSheet({
  visible,
  userId,
  kind,
  followers,
  following,
  canView = true,
  onChangeKind,
  onClose,
  onOpenUser,
}: {
  visible: boolean;
  userId: string;
  kind: FollowKind;
  followers: number;
  following: number;
  canView?: boolean;
  onChangeKind: (k: FollowKind) => void;
  onClose: () => void;
  onOpenUser: (id: string) => void;
}) {
  const insets = useSafeAreaInsets();
  const [people, setPeople] = useState<FollowPerson[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !canView) return;
    let active = true;
    (async () => {
      setLoading(true);
      const { data, error } = await supabase.rpc('get_follow_list', { p_user: userId, p_kind: kind });
      if (error) console.log('Follow list error:', error);
      if (!active) return;
      setPeople((data ?? []) as FollowPerson[]);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [visible, kind, userId, canView]);

  const tabs: { key: FollowKind; label: string; count: number }[] = [
    { key: 'followers', label: followers === 1 ? 'Follower' : 'Followers', count: followers },
    { key: 'following', label: 'Following', count: following },
  ];

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.centerOverlay} onPress={onClose}>
        <Pressable style={styles.centerCard} onPress={() => {}}>
          {/* Close button */}
          <View style={styles.centerTop}>
            <Text style={[styles.sheetTitle, { flex: 1, marginBottom: 0 }]}>Connections</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={18} color={COLORS.text} />
            </Pressable>
          </View>

          {/* Followers | Following switch, with counts */}
          <View style={styles.followTabs}>
            {tabs.map((t) => {
              const active = kind === t.key;
              return (
                <Pressable key={t.key} style={[styles.followTab, active && styles.followTabActive]} onPress={() => onChangeKind(t.key)}>
                  <Text style={[styles.followTabCount, active && { color: '#FFFFFF' }]}>{t.count}</Text>
                  <Text style={[styles.followTabText, active && { color: '#FFFFFF' }]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>

          {!canView ? (
            <View style={styles.empty}>
              <Ionicons name="lock-closed-outline" size={30} color={C.faint} />
              <Text style={styles.emptyText}>This account is private.</Text>
              <Text style={[styles.emptyText, { fontSize: 12 }]}>Follow them to see their followers.</Text>
            </View>
          ) : loading ? (
            <View style={styles.empty}><Dots /></View>
          ) : people.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={30} color={C.faint} />
              <Text style={styles.emptyText}>
                {kind === 'followers' ? 'No followers yet.' : 'Not following anyone yet.'}
              </Text>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              {people.map((p) => (
                <Pressable
                  key={p.user_id}
                  style={({ pressed }) => [styles.personRow, pressed && { backgroundColor: '#F6F3FF' }]}
                  onPress={() => onOpenUser(p.user_id)}
                >
                  {p.profile_photo ? (
                    <Image source={{ uri: p.profile_photo }} style={styles.reqAvatar} />
                  ) : (
                    <View style={[styles.reqAvatar, styles.reqAvatarEmpty]}>
                      <Ionicons name="person" size={18} color="#5B21B6" />
                    </View>
                  )}
                  <Text style={styles.reqName} numberOfLines={1}>
                    {p.username ?? 'Traveller'}
                  </Text>
                  {p.is_verified && <Ionicons name="shield-checkmark" size={16} color={C.success} />}
                  <Ionicons name="chevron-forward" size={18} color={C.faint} />
                </Pressable>
              ))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

// ---------- Requests to view my private feed ----------
export function FeedRequestsSheet({
  visible,
  requests,
  onClose,
  onChanged,
}: {
  visible: boolean;
  requests: FeedRequest[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [respondingId, setRespondingId] = useState<string | null>(null);

  const respond = async (requesterId: string, approve: boolean) => {
    setRespondingId(requesterId);
    const { error } = await supabase.rpc('respond_feed_request', { p_requester: requesterId, p_approve: approve });
    setRespondingId(null);
    if (error) Alert.alert('Something went wrong', error.message);
    onChanged();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.sheetOverlay} onPress={onClose}>
        <Pressable style={[styles.sheet, { paddingBottom: insets.bottom + 20, maxHeight: '75%' }]} onPress={() => {}}>
          <View style={styles.sheetHandle} />
          <View style={[styles.titleRow, { marginBottom: 8 }]}>
            <View style={styles.titleIcon}>
              <Ionicons name="people-outline" size={18} color="#5B21B6" />
            </View>
            <Text style={[styles.sheetTitle, { flex: 1, marginBottom: 0 }]}>Follow requests</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={18} color={COLORS.text} />
            </Pressable>
          </View>
          {requests.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons name="checkmark-done-circle-outline" size={34} color={C.faint} />
              <Text style={styles.emptyText}>No requests right now.</Text>
            </View>
          ) : (
            <ScrollView showsVerticalScrollIndicator={false}>
              {requests.map((r) => {
                const busy = respondingId === r.requester_id;
                return (
                  <View key={r.requester_id} style={styles.requestRow}>
                    {r.profile_photo ? (
                      <Image source={{ uri: r.profile_photo }} style={styles.reqAvatar} />
                    ) : (
                      <View style={[styles.reqAvatar, styles.reqAvatarEmpty]}>
                        <Ionicons name="person" size={18} color="#5B21B6" />
                      </View>
                    )}
                    <Text style={styles.reqName} numberOfLines={1}>
                      {r.username ?? 'Traveller'}
                    </Text>
                    {busy ? (
                      <Dots />
                    ) : (
                      <>
                        <Pressable style={styles.declineBtn} onPress={() => respond(r.requester_id, false)}>
                          <Text style={styles.declineText}>Decline</Text>
                        </Pressable>
                        <Pressable style={styles.approveBtn} onPress={() => respond(r.requester_id, true)}>
                          <Text style={styles.approveText}>Approve</Text>
                        </Pressable>
                      </>
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 20, paddingTop: 10 },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 14 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  titleIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 24 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text, marginBottom: 12 },
  emptyText: { fontSize: 14, color: COLORS.muted },

  pickBox: { borderRadius: 24, overflow: 'hidden', borderWidth: 2, borderColor: '#D9CFF0', borderStyle: 'dashed' },
  pickImage: { width: '100%', aspectRatio: 1 },
  pickEmpty: { height: 210, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: '#F6F3FF' },
  pickIcon: { width: 62, height: 62, borderRadius: 31, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  pickText: { fontSize: 15, color: COLORS.text, fontWeight: '700' },
  pickSub: { fontSize: 12, color: COLORS.muted },
  changeTag: { position: 'absolute', right: 10, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(27,26,46,0.6)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999 },
  changeTagText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  captionInput: {
    marginTop: 12,
    backgroundColor: C.field,
    borderRadius: 18,
    padding: 14,
    minHeight: 84,
    fontSize: 15,
    color: COLORS.text,
  },
  counter: { textAlign: 'right', fontSize: 12, color: COLORS.muted, marginTop: 4 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.errorBg,
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
  },
  errorText: { flex: 1, color: COLORS.error, fontSize: 13 },
  primaryBtn: { backgroundColor: COLORS.primary, borderRadius: 999, paddingVertical: 16, alignItems: 'center', marginTop: 14 },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },

  centerOverlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'center', paddingHorizontal: 20 },
  centerCard: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: 18, maxHeight: '70%' },
  centerTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  followTabs: { flexDirection: 'row', backgroundColor: C.field, borderRadius: 999, padding: 4, marginBottom: 10 },
  followTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 999 },
  followTabActive: { backgroundColor: COLORS.primary },
  followTabCount: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  followTabText: { fontSize: 13, fontWeight: '700', color: COLORS.muted },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 6, borderRadius: 16 },
  requestRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 18, borderWidth: 1.5, borderColor: COLORS.border, marginTop: 8 },
  reqAvatar: { width: 42, height: 42, borderRadius: 21 },
  reqAvatarEmpty: { backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  reqName: { flex: 1, fontSize: 15, fontWeight: '700', color: COLORS.text },
  declineBtn: { borderWidth: 1.5, borderColor: '#DAD7E8', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  declineText: { fontSize: 13, fontWeight: '700', color: COLORS.muted },
  approveBtn: { backgroundColor: COLORS.primary, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  approveText: { fontSize: 13, fontWeight: '700', color: '#FFFFFF' },
});