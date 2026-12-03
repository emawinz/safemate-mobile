// components/confirm-dialog.tsx
// Small centre popup to confirm a risky action (e.g. "Delete post?")
import { C, PopIn } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

type IconName = keyof typeof Ionicons.glyphMap;

export default function ConfirmDialog({
  visible,
  title,
  message,
  confirmText = 'Delete',
  icon = 'trash-outline',
  busy = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmText?: string;
  icon?: IconName;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.overlay} onPress={busy ? undefined : onCancel}>
        <Pressable style={styles.dialog} onPress={() => {}}>
          <PopIn style={styles.iconWrap}>
            <Ionicons name={icon} size={28} color={C.danger} />
          </PopIn>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.row}>
            <Pressable style={[styles.btn, styles.cancel]} onPress={onCancel} disabled={busy}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable style={[styles.btn, styles.danger, busy && { opacity: 0.8 }]} onPress={onConfirm} disabled={busy}>
              {busy ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.dangerText}>{confirmText}</Text>}
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(27,26,46,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  dialog: { width: '100%', backgroundColor: '#FFFFFF', borderRadius: 28, padding: 22, alignItems: 'center' },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: C.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: { fontSize: 18, fontWeight: '800', color: C.text, textAlign: 'center' },
  message: { fontSize: 14, color: C.muted, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  row: { flexDirection: 'row', gap: 10, marginTop: 22, width: '100%' },
  btn: { flex: 1, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  cancel: { backgroundColor: C.field },
  cancelText: { fontSize: 15, fontWeight: '700', color: C.text },
  danger: { backgroundColor: C.danger },
  dangerText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF' },
});