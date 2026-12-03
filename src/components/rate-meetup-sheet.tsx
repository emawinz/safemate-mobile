// components/rate-meetup-sheet.tsx
// After a meetup: rate each member 1-5 stars (one member at a time).
// Ratings go into the `ratings` table, so the trust score updates automatically.
import { supabase } from '@/lib/supabase';
import { C, Dots, PopIn } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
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
  text: C.text,
  muted: C.muted,
  border: C.border,
  star: '#F59E0B',
  danger: C.danger,
};

export type ToRate = {
  meetup_id: string;
  title: string;
  meetup_at: string;
  place_name: string | null;
  user_id: string;
  username: string | null;
  profile_photo: string | null;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COMMENT_MAX = 200;
const STAR_WORDS = ['', 'Poor', 'Not great', 'Okay', 'Good', 'Excellent'];

export default function RateMeetupSheet({
  visible,
  onClose,
  onDone,
}: {
  visible: boolean;
  onClose: () => void;
  onDone?: () => void; // called after the list changes (e.g. to refresh the Home card)
}) {
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<ToRate[]>([]);
  const [loading, setLoading] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [keyboard, setKeyboard] = useState(0);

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

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('get_meetups_to_rate');
    if (error) console.log('To rate error:', error);
    setList((data ?? []) as ToRate[]);
    setLoading(false);
  };

  useEffect(() => {
    if (visible) {
      load();
      setStars(0);
      setComment('');
      setError('');
    }
  }, [visible]);

  const current = list[0] ?? null;

  // Next member (or close when everyone is done)
  const next = () => {
    setStars(0);
    setComment('');
    setError('');
    const rest = list.slice(1);
    setList(rest);
    onDone?.();
    if (rest.length === 0) {
      onClose();
      Alert.alert('Thank you!', 'Your ratings help keep SafeMate safe for everyone.');
    }
  };

  const submit = async () => {
    if (!current) return;
    if (stars < 1) return setError('Please choose 1 to 5 stars.');
    setError('');
    setSending(true);
    const { error } = await supabase.rpc('rate_member', {
      p_meetup: current.meetup_id,
      p_user: current.user_id,
      p_stars: stars,
      p_comment: comment.trim() || null,
    });
    setSending(false);
    if (error) {
      setError(error.message);
      return;
    }
    next();
  };

  const when = (iso: string) => {
    const d = new Date(iso);
    return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: keyboard > 0 ? keyboard + 12 : insets.bottom + 16 }]}
          onPress={() => {}}
        >
          <View style={styles.handle} />

          {loading ? (
            <View style={{ marginVertical: 44, alignItems: 'center' }}><Dots /></View>
          ) : !current ? (
            <View style={styles.empty}>
              <Ionicons name="checkmark-circle" size={44} color={C.success} />
              <Text style={styles.emptyTitle}>All done</Text>
              <Text style={styles.emptyDesc}>You have no meetups to rate right now.</Text>
            </View>
          ) : (
            <>
              <View style={styles.headRow}>
                <Text style={styles.headTitle}>Rate your meetup</Text>
                <Text style={styles.counter}>{list.length} left</Text>
              </View>
              <Text style={styles.meetup} numberOfLines={1}>
                {current.title} · {when(current.meetup_at)}
                {current.place_name ? ` · ${current.place_name}` : ''}
              </Text>

              <PopIn key={current.user_id} style={styles.person}>
                {current.profile_photo ? (
                  <Image source={{ uri: current.profile_photo }} style={styles.avatar} />
                ) : (
                  <View style={[styles.avatar, styles.avatarEmpty]}>
                    <Ionicons name="person" size={30} color={COLORS.muted} />
                  </View>
                )}
                <Text style={styles.name}>{current.username ?? 'Traveller'}</Text>
                <Text style={styles.question}>How was travelling with them?</Text>
              </PopIn>

              <View style={styles.starRow}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <Pressable key={n} onPress={() => setStars(n)} hitSlop={6}>
                    <Ionicons name={n <= stars ? 'star' : 'star-outline'} size={38} color={COLORS.star} />
                  </Pressable>
                ))}
              </View>
              <Text style={styles.starWord}>{STAR_WORDS[stars] || ' '}</Text>

              <TextInput
                style={styles.input}
                value={comment}
                onChangeText={(t) => setComment(t.slice(0, COMMENT_MAX))}
                placeholder="Add a comment (optional)"
                placeholderTextColor={COLORS.muted}
                multiline
              />
              <Text style={styles.count}>
                {comment.length}/{COMMENT_MAX}
              </Text>

              {error ? <Text style={styles.error}>{error}</Text> : null}

              <View style={styles.btnRow}>
                <Pressable style={styles.skipBtn} onPress={next} disabled={sending}>
                  <Text style={styles.skipText}>Skip</Text>
                </Pressable>
                <Pressable style={[styles.sendBtn, (sending || stars < 1) && { opacity: 0.6 }]} onPress={submit} disabled={sending}>
                  {sending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.sendText}>Submit</Text>}
                </Pressable>
              </View>
              <Text style={styles.note}>Ratings are anonymous and affect the traveller's trust score.</Text>
            </>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 20, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headTitle: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  counter: { fontSize: 12, fontWeight: '700', color: C.accent, backgroundColor: C.accentSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  meetup: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  person: { alignItems: 'center', marginTop: 18 },
  avatar: { width: 76, height: 76, borderRadius: 38, borderWidth: 3, borderColor: C.accentSoft },
  avatarEmpty: { backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 17, fontWeight: '800', color: COLORS.text, marginTop: 8 },
  question: { fontSize: 13, color: COLORS.muted, marginTop: 2 },
  starRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 14 },
  starWord: { textAlign: 'center', fontSize: 13, fontWeight: '700', color: COLORS.star, marginTop: 4, height: 18 },
  input: {
    backgroundColor: C.field,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 64,
    textAlignVertical: 'top',
    fontSize: 14,
    color: COLORS.text,
    marginTop: 12,
  },
  count: { textAlign: 'right', fontSize: 11, color: COLORS.muted, marginTop: 4 },
  error: { color: COLORS.danger, fontSize: 13, marginTop: 4 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  skipBtn: { flex: 1, height: 50, borderRadius: 999, borderWidth: 1.5, borderColor: '#DAD7E8', alignItems: 'center', justifyContent: 'center' },
  skipText: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  sendBtn: { flex: 2, height: 50, borderRadius: 999, backgroundColor: COLORS.primary, alignItems: 'center', justifyContent: 'center' },
  sendText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
  note: { fontSize: 11, color: COLORS.muted, textAlign: 'center', marginTop: 10 },
  empty: { alignItems: 'center', paddingVertical: 30, gap: 6 },
  emptyTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  emptyDesc: { fontSize: 13, color: COLORS.muted },
});