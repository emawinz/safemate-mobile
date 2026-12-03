import { supabase } from '@/lib/supabase';
import { BackBtn, Btn, C, Chip, Input, Label, Loader, Notice, PopIn, Sky, T } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const LANGUAGES = ['Malay', 'English', 'Mandarin', 'Tamil', 'Arabic', 'Other'];
const BIO_MAX = 200;
const USERNAME_RULE = /^[a-z0-9._]{3,20}$/; // 3-20 characters: letters, numbers, dot and underscore

type Props = {
  mode: 'complete' | 'edit';
  onSaved: () => void;
  onCancel?: () => void;
};

// Personal info only (photo, username, languages, bio).
// Basic Info (name, age, gender, religion) comes from the MyKad and is not edited here.
export default function ProfileForm({ mode, onSaved, onCancel }: Props) {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [username, setUsername] = useState('');
  const [oldUsername, setOldUsername] = useState(''); // to know if it changed
  const [languages, setLanguages] = useState<string[]>([]);
  const [bio, setBio] = useState('');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null); // already saved photo
  const [newPhoto, setNewPhoto] = useState<string | null>(null); // newly picked photo
  const [photoMenu, setPhotoMenu] = useState(false); // Change / Remove popup

  useEffect(() => {
    const load = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      const { data } = await supabase
        .from('users')
        .select('username, language, bio, profile_photo')
        .eq('user_id', user.id)
        .single();

      if (data) {
        setUsername(data.username ?? '');
        setOldUsername(data.username ?? '');
        setLanguages(
          data.language ? data.language.split(',').map((s: string) => s.trim()).filter(Boolean) : []
        );
        setBio(data.bio ?? '');
        setPhotoUrl(data.profile_photo ?? null);
      }
      setLoading(false);
    };
    load();
  }, []);

  const pickPhoto = async () => {
    try {
      // Loaded only when needed, so the app still opens if the picker isn't in this build yet
      const ImagePicker = require('expo-image-picker');
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
      });
      if (!result.canceled) setNewPhoto(result.assets[0].uri);
    } catch (e) {
      console.log('Image picker error:', e);
      setError('Photo upload needs the latest app version. Please install the newest build.');
    }
  };

  // Remove photo (saved as "no photo" when you press Save)
  const removePhoto = () => {
    setNewPhoto(null);
    setPhotoUrl(null);
    setPhotoMenu(false);
  };

  // Close the popup first, then open the gallery
  const changePhoto = () => {
    setPhotoMenu(false);
    setTimeout(pickPhoto, 250);
  };

  const toggleLanguage = (lang: string) => {
    setLanguages((prev) => (prev.includes(lang) ? prev.filter((l) => l !== lang) : [...prev, lang]));
  };

  const save = async () => {
    setError('');
    const uname = username.trim().toLowerCase();
    const isEdit = mode === 'edit';

    if (isEdit) {
      if (!uname) return setError('Please enter a username.');
      if (!USERNAME_RULE.test(uname)) {
        return setError('Username must be 3-20 characters, using only letters, numbers, . or _');
      }
    }
    if (languages.length === 0) return setError('Please select at least one spoken language.');

    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in.');

      // Username changed in Edit Profile: make sure nobody else has it
      const usernameChanged = isEdit && uname !== oldUsername.toLowerCase();
      if (usernameChanged) {
        const { data: available, error: checkErr } = await supabase.rpc('username_available', {
          p_username: uname,
        });
        if (checkErr) throw new Error('Could not check the username. Please try again.');
        if (!available) {
          setSaving(false);
          return setError('This username is already taken. Please choose another one.');
        }
      }

      // Upload new photo if one was picked
      let profilePhoto = photoUrl;
      if (newPhoto) {
        const path = `${user.id}/avatar-${Date.now()}.jpg`;
        const res = await fetch(newPhoto);
        const body = await res.arrayBuffer();
        const { error: upErr } = await supabase.storage
          .from('avatars')
          .upload(path, body, { contentType: 'image/jpeg' });
        if (upErr) throw upErr;
        profilePhoto = supabase.storage.from('avatars').getPublicUrl(path).data.publicUrl;
      }

      const updates: Record<string, any> = {
        language: languages.join(', '),
        bio: bio.trim() || null,
        profile_photo: profilePhoto,
      };
      if (usernameChanged) updates.username = uname;

      const { error: dbErr } = await supabase.from('users').update(updates).eq('user_id', user.id);
      if (dbErr) {
        // Someone took the username at the same moment
        if (dbErr.code === '23505') throw new Error('This username is already taken. Please choose another one.');
        throw dbErr;
      }

      setSaving(false);
      onSaved();
    } catch (e: any) {
      setSaving(false);
      setError(e?.message ?? 'Could not save your profile.');
    }
  };

  if (loading) return <Loader />;

  const shownPhoto = newPhoto ?? photoUrl;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 50 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
      >
        {/* Sky header */}
        <Sky style={{ paddingTop: insets.top + 12, paddingHorizontal: 22, paddingBottom: 78, borderBottomLeftRadius: 40, borderBottomRightRadius: 40 }}>
          <View style={{ height: 44, justifyContent: 'center' }}>
            {mode === 'edit' && onCancel ? <BackBtn onPress={onCancel} /> : null}
          </View>
          <T size={26} bold style={{ marginTop: 14 }}>{mode === 'complete' ? 'Set up your profile' : 'Edit profile'}</T>
          <T color={C.muted} style={{ marginTop: 4 }}>
            {mode === 'complete'
              ? 'Add a photo and tell other travellers a bit about you.'
              : 'Update your photo, username, languages and bio.'}
          </T>
        </Sky>

        {/* Photo */}
        <PopIn style={{ alignItems: 'center', marginTop: -60 }}>
          <Pressable onPress={() => (shownPhoto ? setPhotoMenu(true) : pickPhoto())}>
            {shownPhoto ? (
              <Image source={{ uri: shownPhoto }} style={st.photo} />
            ) : (
              <View style={[st.photo, { backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }]}>
                <Ionicons name="person" size={52} color="#5B21B6" />
              </View>
            )}
            <View style={st.cameraBadge}>
              <Ionicons name="camera" size={17} color="#fff" />
            </View>
          </Pressable>
          <T size={13} color={C.muted} style={{ marginTop: 10 }}>{shownPhoto ? 'Tap to change or remove photo' : 'Tap to upload a photo'}</T>
        </PopIn>

        <PopIn delay={120} style={{ paddingHorizontal: 22, marginTop: 18 }}>
          <View style={st.card}>
            {/* Username (only in Edit Profile, must be unique) */}
            {mode === 'edit' && (
              <>
                <Input
                  label="Username *"
                  icon="at-outline"
                  value={username}
                  onChangeText={(t) => setUsername(t.replace(/\s/g, '').toLowerCase())}
                  placeholder="ema_travels"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={20}
                />
                <T size={12} color={C.muted} style={{ marginTop: 6 }}>3-20 characters. Letters, numbers, . or _</T>
              </>
            )}

            {/* Languages */}
            <Label text="Spoken languages" required />
            <T size={12} color={C.muted} style={{ marginTop: -4, marginBottom: 10 }}>Select all that apply</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {LANGUAGES.map((l) => {
                const on = languages.includes(l);
                return <Chip key={l} label={l} icon={on ? 'checkmark' : undefined} active={on} onPress={() => toggleLanguage(l)} />;
              })}
            </View>

            {/* Bio */}
            <Label text="Bio" />
            <TextInput
              style={st.bio}
              value={bio}
              onChangeText={(t) => setBio(t.slice(0, BIO_MAX))}
              placeholder="A short introduction, e.g. what kind of trips you enjoy"
              placeholderTextColor={C.faint}
              multiline
              textAlignVertical="top"
            />
            <T size={12} color={C.muted} style={{ textAlign: 'right', marginTop: 6 }}>{bio.length}/{BIO_MAX}</T>
          </View>

          {error ? <Notice text={error} /> : null}

          <Btn
            title={mode === 'complete' ? 'Save and continue' : 'Save changes'}
            onPress={save}
            loading={saving}
            style={{ marginTop: 22 }}
          />
        </PopIn>
      </ScrollView>

      {/* ---------- Photo options (center popup) ---------- */}
      <Modal visible={photoMenu} transparent animationType="fade" onRequestClose={() => setPhotoMenu(false)}>
        <Pressable style={st.overlay} onPress={() => setPhotoMenu(false)}>
          <Pressable style={st.dialog} onPress={() => {}}>
            {shownPhoto ? <Image source={{ uri: shownPhoto }} style={st.preview} /> : null}
            <T size={17} bold center style={{ marginTop: 12 }}>Profile photo</T>

            <Pressable style={({ pressed }) => [st.option, pressed && { backgroundColor: '#F6F3FF' }]} onPress={changePhoto}>
              <View style={[st.optionIcon, { backgroundColor: C.accentSoft }]}>
                <Ionicons name="image-outline" size={19} color="#5B21B6" />
              </View>
              <Text style={st.optionText}>Change photo</Text>
              <Ionicons name="chevron-forward" size={18} color={C.faint} />
            </Pressable>

            <Pressable style={({ pressed }) => [st.option, pressed && { backgroundColor: C.dangerSoft }]} onPress={removePhoto}>
              <View style={[st.optionIcon, { backgroundColor: C.dangerSoft }]}>
                <Ionicons name="trash-outline" size={19} color={C.danger} />
              </View>
              <Text style={[st.optionText, { color: C.danger }]}>Remove photo</Text>
            </Pressable>

            <Pressable style={st.cancel} onPress={() => setPhotoMenu(false)}>
              <Text style={st.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const st = StyleSheet.create({
  photo: { width: 120, height: 120, borderRadius: 60 },
  cameraBadge: {
    position: 'absolute', right: 2, bottom: 2, width: 38, height: 38, borderRadius: 19,
    backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff',
  },
  card: { backgroundColor: C.card, borderRadius: 24, borderWidth: 1.5, borderColor: C.border, padding: 18, paddingTop: 4 },
  overlay: { flex: 1, backgroundColor: 'rgba(27,26,46,0.45)', justifyContent: 'center', paddingHorizontal: 28 },
  dialog: { backgroundColor: '#fff', borderRadius: 28, padding: 18 },
  preview: { width: 84, height: 84, borderRadius: 42, alignSelf: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 16, marginTop: 8 },
  optionIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  optionText: { flex: 1, fontSize: 15, fontWeight: '700', color: C.text },
  cancel: { marginTop: 12, height: 46, borderRadius: 999, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 15, fontWeight: '700', color: C.text },
  bio: { backgroundColor: C.field, borderRadius: 16, padding: 14, fontSize: 15, color: C.text, minHeight: 110 },
});