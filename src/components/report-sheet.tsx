// components/report-sheet.tsx
// "Report user" bottom sheet. Reasons come from the report_reasons table.
// Use it anywhere: <ReportSheet visible userId=... username=... onClose=... />
import { supabase } from '@/lib/supabase';
import { C } from '@/lib/ui';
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
  text: C.text,
  muted: C.muted,
  border: C.border,
  danger: C.danger,
  dangerBg: C.dangerSoft,
};

type IconName = keyof typeof Ionicons.glyphMap;
type Reason = { reason_id: number; name: string; icon: string };

const DETAILS_MAX = 300;

export default function ReportSheet({
  visible,
  userId,
  username,
  meetupId = null,
  onClose,
  onDone,
}: {
  visible: boolean;
  userId: string | null;
  username?: string | null;
  meetupId?: string | null;
  onClose: () => void;
  onDone?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [reasons, setReasons] = useState<Reason[]>([]);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [proof, setProof] = useState<string | null>(null); // screenshot picked as proof (optional)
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

  useEffect(() => {
    if (!visible) return;
    setReason(null);
    setDetails('');
    setError('');
    setProof(null);
    (async () => {
      const { data, error } = await supabase
        .from('report_reasons')
        .select('reason_id, name, icon')
        .eq('is_active', true)
        .order('sort_order');
      if (error) console.log('Report reasons error:', error);
      setReasons((data ?? []) as Reason[]);
    })();
  }, [visible]);

  // Pick a screenshot as proof (only admins can see it)
  const pickProof = async () => {
    try {
      const ImagePicker = require('expo-image-picker');
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
      if (!result.canceled) setProof(result.assets[0].uri);
    } catch (e) {
      console.log('Proof picker error:', e);
      setError('Could not open your photos. Please try again.');
    }
  };

  const send = async () => {
    if (!userId) return;
    if (!reason) return setError('Please choose a reason.');
    setError('');
    setSending(true);

    // Upload the proof photo into my own folder in the private "report-evidence" bucket
    let evidencePath: string | null = null;
    if (proof) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        setSending(false);
        return setError('Please log in first.');
      }
      evidencePath = `${user.id}/report-${Date.now()}.jpg`;
      const res = await fetch(proof);
      const body = await res.arrayBuffer();
      const { error: upErr } = await supabase.storage
        .from('report-evidence')
        .upload(evidencePath, body, { contentType: 'image/jpeg' });
      if (upErr) {
        setSending(false);
        return setError('Could not upload the photo. Please try again.');
      }
    }

    const { error } = await supabase.rpc('submit_report', {
      p_user: userId,
      p_reason: reason,
      p_details: details.trim() || null,
      p_meetup: meetupId,
      p_evidence: evidencePath,
    });
    setSending(false);
    if (error) {
      setError(error.message);
      return;
    }
    onClose();
    onDone?.();
    Alert.alert(
      'Report sent',
      "Thank you for keeping SafeMate safe. Our team will review it. You won't see this person's public meetups anymore.",
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable
          style={[styles.sheet, { paddingBottom: keyboard > 0 ? keyboard + 12 : insets.bottom + 16 }]}
          onPress={() => {}}
        >
          <View style={styles.handle} />
          <View style={styles.titleRow}>
            <View style={styles.titleIcon}>
              <Ionicons name="flag" size={18} color={COLORS.danger} />
            </View>
            <Text style={[styles.title, { flex: 1 }]}>Report {username ? `@${username}` : 'user'}</Text>
            <Pressable onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <Ionicons name="close" size={18} color={COLORS.text} />
            </Pressable>
          </View>
          <Text style={styles.sub}>Your report is private. The person will not know who reported them.</Text>

          <ScrollView
            style={{ maxHeight: keyboard > 0 ? 220 : 460 }}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {reasons.map((r) => {
              const active = reason === r.name;
              const icon = (r.icon in Ionicons.glyphMap ? r.icon : 'flag-outline') as IconName;
              return (
                <Pressable
                  key={r.reason_id}
                  style={[styles.reason, active && styles.reasonActive]}
                  onPress={() => setReason(r.name)}
                >
                  <Ionicons name={icon} size={20} color={active ? COLORS.danger : COLORS.muted} />
                  <Text style={[styles.reasonText, active && { color: COLORS.danger }]}>{r.name}</Text>
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={active ? COLORS.danger : COLORS.border}
                  />
                </Pressable>
              );
            })}

            <Text style={styles.label}>More details (optional)</Text>
            <TextInput
              style={styles.input}
              value={details}
              onChangeText={(t) => setDetails(t.slice(0, DETAILS_MAX))}
              placeholder="What happened?"
              placeholderTextColor={COLORS.muted}
              multiline
            />
            <Text style={styles.counter}>
              {details.length}/{DETAILS_MAX}
            </Text>

            {/* Proof photo (optional) */}
            <Text style={styles.label}>Proof (optional)</Text>
            {proof ? (
              <View style={styles.proofWrap}>
                <Image source={{ uri: proof }} style={styles.proofImg} />
                <Pressable onPress={() => setProof(null)} hitSlop={10} style={styles.proofRemove}>
                  <Ionicons name="close" size={16} color="#FFFFFF" />
                </Pressable>
              </View>
            ) : (
              <Pressable style={styles.proofBtn} onPress={pickProof}>
                <Ionicons name="image-outline" size={20} color={C.accent} />
                <Text style={styles.proofText}>Add a screenshot</Text>
              </Pressable>
            )}
            <Text style={styles.proofHint}>Only the SafeMate safety team can see it.</Text>

            {error ? <Text style={styles.error}>{error}</Text> : null}
          </ScrollView>

          <Pressable style={[styles.sendBtn, (sending || !reason) && { opacity: 0.6 }]} onPress={send} disabled={sending}>
            {sending ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.sendText}>Send Report</Text>}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.4)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.border, alignSelf: 'center', marginBottom: 12 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  titleIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: C.dangerSoft, alignItems: 'center', justifyContent: 'center' },
  closeBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.muted, marginTop: 10, marginBottom: 6, lineHeight: 17 },
  reason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    marginTop: 8,
  },
  reasonActive: { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg },
  reasonText: { flex: 1, fontSize: 14, fontWeight: '600', color: COLORS.text },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.text, marginTop: 14, marginBottom: 6 },
  input: {
    backgroundColor: C.field,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 70,
    textAlignVertical: 'top',
    fontSize: 14,
    color: COLORS.text,
  },
  counter: { textAlign: 'right', fontSize: 11, color: COLORS.muted, marginTop: 4 },
  proofBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: 18, borderWidth: 2, borderStyle: 'dashed', borderColor: '#D9CFF0', backgroundColor: '#F6F3FF' },
  proofText: { fontSize: 14, fontWeight: '700', color: C.accent },
  proofWrap: { alignSelf: 'flex-start' },
  proofImg: { width: 120, height: 160, borderRadius: 16, backgroundColor: C.field },
  proofRemove: { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(27,26,46,0.7)', alignItems: 'center', justifyContent: 'center' },
  proofHint: { fontSize: 11, color: COLORS.muted, marginTop: 6 },
  error: { color: COLORS.danger, fontSize: 13, marginTop: 6 },
  sendBtn: {
    height: 50,
    borderRadius: 999,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  sendText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});