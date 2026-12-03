import { compareFaces } from '@/lib/face-match';
import { readMyKad } from '@/lib/mykad';
import { supabase } from '@/lib/supabase';
import {
  Bar, Breathe, Btn, C, Card, Chip, IconCircle, Loader, Logo, Notice, PairIcons, PopIn, ResultBadge, ScanLine, Sky, Steps, T,
} from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import FaceDetection from '@react-native-ml-kit/face-detection';
import TextRecognition from '@react-native-ml-kit/text-recognition';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const DARK = '#1B1A2E';
const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const LIVENESS_SECONDS = 40;
const RELIGIONS = ['Islam', 'Buddhism', 'Christianity', 'Hinduism', 'Sikhism', 'Other'];

type Step =
  | 'expoGo' | 'loading' | 'intro' | 'id' | 'idCheck' | 'idOk'
  | 'liveness' | 'livenessFailed' | 'livenessDone' | 'matching' | 'uploading'
  | 'approved' | 'pending' | 'rejected';
type Challenge = 'straight' | 'blink' | 'turn' | 'smile';
type IconName = keyof typeof Ionicons.glyphMap;
type BasicInfo = { name: string; age: number; gender: string; religion: string | null };

const CHALLENGE_TEXT: Record<Challenge, string> = {
  straight: 'Look straight at the camera',
  blink: 'Close your eyes until the phone vibrates, then open them',
  turn: 'Slowly turn your head to the side',
  smile: 'Give a big smile',
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Age from a birth date (YYYY-MM-DD)
function ageFrom(birthDate: string) {
  const b = new Date(birthDate);
  const now = new Date();
  let a = now.getFullYear() - b.getFullYear();
  if (now < new Date(now.getFullYear(), b.getMonth(), b.getDate())) a--;
  return a;
}

// ---------- Small layout helpers ----------
function Page({ children, center }: { children: ReactNode; center?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{
        flexGrow: 1, padding: 24, paddingTop: insets.top + 60, paddingBottom: insets.bottom + 40,
        justifyContent: center ? 'center' : 'flex-start',
      }}
      showsVerticalScrollIndicator={false}
    >
      {children}
    </ScrollView>
  );
}

const Title = ({ children }: { children: ReactNode }) => (
  <T size={26} bold center style={{ marginTop: 20 }}>{children}</T>
);
const Body = ({ children }: { children: ReactNode }) => (
  <T color={C.muted} center style={{ marginTop: 8, marginBottom: 22, lineHeight: 21 }}>{children}</T>
);
const Link = ({ text, onPress, color = C.accent, icon }: { text: string; onPress: () => void; color?: string; icon?: IconName }) => (
  <Pressable onPress={onPress} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'center', marginTop: 18 }}>
    {icon && <Ionicons name={icon} size={18} color={color} />}
    <Text style={{ color, fontSize: 15, fontWeight: '600' }}>{text}</Text>
  </Pressable>
);
const LogoutLink = () => <Link text="Log out" icon="log-out-outline" onPress={() => supabase.auth.signOut()} />;

function ScoreCard({ score, color }: { score: number; color: string }) {
  return (
    <Card style={{ alignSelf: 'stretch', marginBottom: 22 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T bold color={C.muted}>Similarity</T>
        <T bold color={color}>{score}%</T>
      </View>
      <View style={{ marginTop: 10 }}><Bar value={score / 100} color={color} height={10} delay={900} /></View>
      <T size={12} color={C.muted} style={{ marginTop: 8, textAlign: 'right' }}>Pass mark 80%</T>
    </Card>
  );
}

// "Skip for now" pill (top right). Same look as the one in _layout.tsx
function SkipPill({ onPress }: { onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Pressable onPress={onPress} hitSlop={8} style={[st.skip, { top: insets.top + 8 }]}>
      <Text style={{ color: C.primary, fontWeight: '700', fontSize: 13 }}>Skip for now</Text>
    </Pressable>
  );
}

export default function VerificationScreen({ onVerified, onSkip }: { onVerified: () => void; onSkip?: () => void }) {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [step, setStep] = useState<Step>(isExpoGo ? 'expoGo' : 'loading');
  const [idUri, setIdUri] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [matchScore, setMatchScore] = useState<number | null>(null);

  // Basic Info read from the MyKad (shown after the scan)
  const [basicInfo, setBasicInfo] = useState<BasicInfo | null>(null);
  const [religionChoice, setReligionChoice] = useState('');
  const [savingInfo, setSavingInfo] = useState(false);

  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [current, setCurrent] = useState(0);
  const [hint, setHint] = useState('');
  const [timeLeft, setTimeLeft] = useState(LIVENESS_SECONDS);
  const selfieRef = useRef<string | null>(null);

  // Sizes of the camera screen and the ID frame (for cropping)
  const viewSize = useRef<{ width: number; height: number } | null>(null);
  const frameRect = useRef<{ x: number; y: number; width: number; height: number } | null>(null);

  // ---------- Crop the ID photo to the frame ----------
  const cropToFrame = async (uri: string) => {
    const view = viewSize.current;
    const frame = frameRect.current;
    if (!view || !frame) return uri;

    const original = await ImageManipulator.manipulate(uri).renderAsync();
    const photoW = original.width;
    const photoH = original.height;

    const scale = Math.max(view.width / photoW, view.height / photoH);
    const offsetX = (photoW * scale - view.width) / 2;
    const offsetY = (photoH * scale - view.height) / 2;

    const pad = 0.03;
    let x = (frame.x - frame.width * pad + offsetX) / scale;
    let y = (frame.y - frame.height * pad + offsetY) / scale;
    let w = (frame.width * (1 + pad * 2)) / scale;
    let h = (frame.height * (1 + pad * 2)) / scale;

    x = Math.max(0, x);
    y = Math.max(0, y);
    w = Math.min(w, photoW - x);
    h = Math.min(h, photoH - y);

    const context = ImageManipulator.manipulate(uri);
    context.crop({ originX: Math.round(x), originY: Math.round(y), width: Math.round(w), height: Math.round(h) });
    const image = await context.renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 });
    return saved.uri;
  };

  // ---------- Check current verification status ----------
  const checkStatus = async () => {
    setStep('loading');
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data: u } = await supabase.from('users').select('is_verified').eq('user_id', user.id).single();
    if (u?.is_verified) {
      onVerified();
      return;
    }

    const { data: v } = await supabase
      .from('verifications')
      .select('status, rejection_reason, match_score')
      .eq('user_id', user.id)
      .order('submitted_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (v?.status === 'pending') {
      setMatchScore(v.match_score);
      setStep('pending');
    } else if (v?.status === 'rejected') {
      setRejectReason(v.rejection_reason ?? '');
      setStep('rejected');
    } else setStep('intro');
  };

  useEffect(() => {
    if (!isExpoGo) checkStatus();
  }, []);

  // Start the whole verification again (from the ID scan)
  const restartVerification = () => {
    setIdUri(null);
    setMatchScore(null);
    setBasicInfo(null);
    setReligionChoice('');
    setError('');
    setStep('intro');
  };

  // ---------- Step 1: Scan MyKad ----------
  const captureId = async () => {
    if (!cameraRef.current || busy) return;
    setBusy(true);
    setError('');
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 1 });
      setStep('idCheck');
      const idPhoto = await cropToFrame(photo.uri);
      setIdUri(idPhoto);

      const [text, faces] = await Promise.all([
        TextRecognition.recognize(idPhoto),
        FaceDetection.detect(idPhoto, { performanceMode: 'accurate' }),
      ]);

      // Read + validate the MyKad directly from the scan (citizen, IC number, birth date, 18+)
      const result = await readMyKad(text);
      if (result.error || !result.info) {
        setError(result.error ?? "We couldn't read your MyKad. Please scan again.");
        setStep('id');
        return;
      }
      if (faces.length === 0) {
        setError("We couldn't find the photo on your MyKad. Please retake it closer and clearer.");
        setStep('id');
        return;
      }

      const info = result.info;
      const age = ageFrom(info.birthDate);

      // Save the Basic Info right away (the IC number itself is NOT saved)
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const updates: Record<string, any> = {
          ic_name: info.name,
          ic_birth_date: info.birthDate,
          ic_gender: info.gender,
          ic_religion: info.religion,
          name: info.name,
          age,
          gender: info.gender,
        };
        if (info.religion) updates.religion = info.religion;
        const { error: icError } = await supabase.from('users').update(updates).eq('user_id', user.id);
        if (icError) console.log('Save IC info error:', icError);
      }

      setBasicInfo({ name: info.name ?? '-', age, gender: info.gender, religion: info.religion });
      setReligionChoice('');
      setStep('idOk');
    } catch (e: any) {
      setError(e?.message ?? 'Something went wrong. Please try again.');
      setStep('id');
    } finally {
      setBusy(false);
    }
  };

  // Continue from Basic Info: save religion if the user had to choose it
  const continueFromBasicInfo = async () => {
    setError('');
    if (basicInfo && !basicInfo.religion) {
      if (!religionChoice) {
        setError('Please choose your religion.');
        return;
      }
      setSavingInfo(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { error: rErr } = await supabase.from('users').update({ religion: religionChoice }).eq('user_id', user.id);
        if (rErr) console.log('Save religion error:', rErr);
      }
      setSavingInfo(false);
    }
    // Liveness was already done (user skipped MyKad first): go straight to face match
    if (selfieRef.current) submit();
    else startLiveness();
  };

  // ---------- Step 2: Liveness ----------
  const startLiveness = () => {
    const shuffled = (['blink', 'turn', 'smile'] as Challenge[]).sort(() => Math.random() - 0.5);
    setChallenges(['straight', ...shuffled]);
    setCurrent(0);
    setHint('');
    setError('');
    setTimeLeft(LIVENESS_SECONDS);
    selfieRef.current = null;
    setStep('liveness');
  };

  const failLiveness = (message: string) => {
    setError(message);
    setStep('livenessFailed');
  };

  useEffect(() => {
    if (step !== 'liveness' || challenges.length === 0) return;
    let active = true;
    let index = 0;
    let eyesWereClosed = false;
    const deadline = Date.now() + LIVENESS_SECONDS * 1000;

    const run = async () => {
      await wait(1000);
      while (active && index < challenges.length) {
        if (Date.now() > deadline) {
          failLiveness('Time is up. Please try again in good lighting.');
          return;
        }
        setTimeLeft(Math.ceil((deadline - Date.now()) / 1000));

        try {
          const photo = await cameraRef.current?.takePictureAsync({ quality: 0.3, shutterSound: false });
          if (!photo || !active) continue;

          const faces = await FaceDetection.detect(photo.uri, { classificationMode: 'all', performanceMode: 'fast' });

          if (faces.length === 0) {
            setHint('No face found. Keep your face inside the circle.');
            continue;
          }
          if (faces.length > 1) {
            setHint('Only one person should be in the camera.');
            continue;
          }

          const f = faces[0];
          const leftEye = f.leftEyeOpenProbability ?? 1;
          const rightEye = f.rightEyeOpenProbability ?? 1;
          const eyesOpen = leftEye > 0.6 && rightEye > 0.6;
          const eyesClosed = leftEye < 0.3 && rightEye < 0.3;
          const headTurn = Math.abs(f.rotationY ?? 0);
          const smile = f.smilingProbability ?? 0;

          let passed = false;
          switch (challenges[index]) {
            case 'straight':
              if (headTurn < 12 && eyesOpen) {
                const clear = await cameraRef.current?.takePictureAsync({ quality: 0.8, shutterSound: false });
                selfieRef.current = clear?.uri ?? photo.uri;
                passed = true;
              } else setHint('Look straight with your eyes open.');
              break;
            case 'blink':
              if (!eyesWereClosed) {
                if (eyesClosed) {
                  eyesWereClosed = true;
                  Vibration.vibrate(400); // extra feedback (some phones turn vibration off)
                  setHint('Good! Now open your eyes.');
                }
              } else if (eyesOpen) passed = true;
              break;
            case 'turn':
              if (headTurn > 20) passed = true;
              break;
            case 'smile':
              if (smile > 0.7) passed = true;
              break;
          }

          if (passed) {
            index += 1;
            setCurrent(index);
            setHint('');
            Vibration.vibrate(120);
          }
        } catch {
          // ignore a single failed frame and try again
        }
      }
      if (active && index >= challenges.length) {
        // No MyKad yet (user skipped it): keep the selfie and ask for the MyKad
        if (idUri) submit();
        else setStep('livenessDone');
      }
    };

    run();
    return () => {
      active = false;
    };
  }, [step, challenges]);

  // ---------- Step 3: Face match + upload + rules ----------
  const uploadPhoto = async (userId: string, uri: string, name: string) => {
    const path = `${userId}/${name}-${Date.now()}.jpg`;
    const res = await fetch(uri);
    const body = await res.arrayBuffer();
    const { error } = await supabase.storage.from('verifications').upload(path, body, { contentType: 'image/jpeg' });
    if (error) throw error;
    return path;
  };

  const submit = async () => {
    try {
      if (!idUri || !selfieRef.current) throw new Error('Missing photos. Please try again.');

      setStep('matching');
      let score = 0;
      try {
        const result = await compareFaces(idUri, selfieRef.current);
        score = result.score;
      } catch (e) {
        console.log('Face match error:', e);
        score = 0;
      }
      setMatchScore(score);

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not logged in.');

      setStep('uploading');
      const idPath = await uploadPhoto(user.id, idUri, 'id');
      const selfiePath = await uploadPhoto(user.id, selfieRef.current, 'selfie');

      // Forward chaining rules run in the database
      // (older pending requests are closed automatically)
      const { data: status, error } = await supabase.rpc('submit_verification', {
        p_id_photo_url: idPath,
        p_selfie_photo_url: selfiePath,
        p_match_score: score,
        p_liveness_challenges: challenges.join(', '),
      });
      if (error) throw error;

      setStep(status === 'approved' ? 'approved' : 'pending');
    } catch (e: any) {
      failLiveness(e?.message ?? 'Upload failed. Please try again.');
    }
  };

  // ---------- Skip for now ----------
  // MyKad pages -> skip to the liveness check
  // Liveness pages (and the rest) -> leave verification, go to the vibe quiz
  const skipNow = () => {
    if (step === 'intro' || step === 'id') {
      setError('');
      startLiveness();
    } else onSkip?.();
  };
  const showSkip =
    !!onSkip && !['loading', 'idCheck', 'matching', 'uploading', 'approved'].includes(step);

  // ================= SCREENS =================
  const screen = (() => {

  if (step === 'expoGo') {
    return (
      <Page center>
        <IconCircle name="phone-portrait-outline" />
        <Title>Verify on Android</Title>
        <Body>
          Identity verification is available in the full SafeMate app on Android. Please verify your account there,
          then log in here again.
        </Body>
        <LogoutLink />
      </Page>
    );
  }

  if (step === 'loading' || step === 'idCheck' || step === 'matching' || step === 'uploading') {
    const msg =
      step === 'idCheck' ? 'Reading your MyKad...'
      : step === 'matching' ? 'Comparing your face with your MyKad...'
      : step === 'uploading' ? 'Submitting your verification...'
      : '';
    return <Loader text={msg} pair={step === 'matching' || step === 'uploading'} />;
  }

  if (step === 'intro') {
    const rows: [IconName, string, string, string, string][] = [
      ['card-outline', 'Scan your MyKad', 'Malaysian MyKad, in good lighting', C.skySoft, C.skyText],
      ['eye-outline', 'Liveness check', 'Look straight, blink, turn and smile', C.peachSoft, '#C2410C'],
      ['person-circle-outline', 'Face match', 'We compare your face with your MyKad', C.accentSoft, '#5B21B6'],
    ];
    return (
      <Page>
        <Steps total={5} current={2} />
        <PopIn style={{ alignItems: 'center', marginTop: 26 }}>
          <Breathe>
            <Sky style={{ width: 112, height: 112, borderRadius: 36, alignItems: 'center', justifyContent: 'center' }}>
              <Logo size={58} />
            </Sky>
          </Breathe>
          <Title>Let's verify it's you</Title>
          <Body>To keep everyone safe, every SafeMate traveller verifies who they are. It takes about 1 minute.</Body>
        </PopIn>

        <PopIn delay={120}>
          <Card style={{ paddingVertical: 6 }}>
            {rows.map(([icon, t, d, bg, fg], i) => (
              <View key={t} style={[st.row, i > 0 && { borderTopWidth: 1.5, borderTopColor: C.border }]}>
                <View style={[st.tile, { backgroundColor: bg }]}><Ionicons name={icon} size={22} color={fg} /></View>
                <View style={{ flex: 1 }}>
                  <T bold>{t}</T>
                  <T size={13} color={C.muted}>{d}</T>
                </View>
                {/* Step number inside a circle (1, 2, 3) */}
                <View style={st.stepCircle}>
                  <Text style={st.stepCircleText}>{i + 1}</Text>
                </View>
              </View>
            ))}
          </Card>
        </PopIn>

        <PopIn delay={220} style={st.privacy}>
          <Ionicons name="lock-closed-outline" size={18} color="#14532D" />
          <T size={13} color="#14532D" style={{ flex: 1, lineHeight: 19 }}>
            Your photos are stored privately and only used for verification. Your IC number is never saved.
          </T>
        </PopIn>

        <Btn title="Start verification" onPress={() => { setError(''); setStep('id'); }} style={{ marginTop: 22 }} />
        <LogoutLink />
      </Page>
    );
  }

  if ((step === 'id' || step === 'liveness') && !permission?.granted) {
    return (
      <Page center>
        <IconCircle name="camera-outline" />
        <Title>Camera access needed</Title>
        <Body>SafeMate needs your camera to scan your MyKad and check your face.</Body>
        <Btn title="Allow camera" icon="camera-outline" onPress={requestPermission} />
      </Page>
    );
  }

  if (step === 'id') {
    return (
      <View style={{ flex: 1, backgroundColor: DARK }} onLayout={(e) => (viewSize.current = e.nativeEvent.layout)}>
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" animateShutter={false} />
        <View style={[st.overlay, { paddingTop: insets.top + 56 }]}>
          <View style={{ alignSelf: 'stretch' }}><Steps total={5} current={3} dark /></View>
          <T size={24} bold color="#fff" style={{ marginTop: 20 }}>Scan your MyKad</T>
          <T color="#ffffffb3" center style={{ marginTop: 6 }}>Place the front of your MyKad inside the frame</T>

          {/* The frame must stay a direct child of the overlay (used for cropping) */}
          <View style={st.idFrame} onLayout={(e) => (frameRect.current = e.nativeEvent.layout)}>
            <View style={[st.corner, { top: -3, left: -3, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 18 }]} />
            <View style={[st.corner, { top: -3, right: -3, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 18 }]} />
            <View style={[st.corner, { bottom: -3, left: -3, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 18 }]} />
            <View style={[st.corner, { bottom: -3, right: -3, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 18 }]} />
            <ScanLine />
          </View>

          {error ? <View style={{ alignSelf: 'stretch', marginBottom: 14 }}><Notice text={error} /></View> : null}
          <Btn title="Capture MyKad" icon="camera-outline" onPress={captureId} loading={busy} style={{ alignSelf: 'stretch' }} />
          <Link text="Back" icon="arrow-back" color="#fff" onPress={() => setStep('intro')} />
        </View>
      </View>
    );
  }

  if (step === 'idOk') {
    const tips: [IconName, string][] = [
      ['sunny-outline', 'Use good lighting, face a window or lamp'],
      ['glasses-outline', 'Remove sunglasses, mask or cap'],
      ['phone-portrait-outline', 'Hold the phone at eye level'],
    ];
    const rows: [string, string][] = basicInfo
      ? [['Name', basicInfo.name], ['Age', `${basicInfo.age}`], ['Gender', basicInfo.gender]]
      : [];
    if (basicInfo?.religion) rows.push(['Religion', basicInfo.religion]);

    return (
      <Page>
        <Steps total={5} current={3} />
        <View style={{ marginTop: 26 }}>
          <IconCircle name="checkmark" color={C.success} bg={C.successSoft} />
          <Title>Looks good!</Title>
          <Body>Here's what we got from your card.</Body>
        </View>

        {/* Basic Info from the MyKad */}
        <PopIn delay={100}>
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <T bold>Personal details</T>
              <View style={st.lockChip}>
                <Ionicons name="lock-closed" size={12} color={C.muted} />
                <T size={11} bold color={C.muted}>From MyKad</T>
              </View>
            </View>
            {rows.map(([label, value]) => (
              <View key={label} style={st.infoRow}>
                <T color={C.muted}>{label}</T>
                <T bold style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T>
              </View>
            ))}

            {basicInfo && !basicInfo.religion && (
              <View style={{ marginTop: 12 }}>
                <T color={C.muted}>Religion</T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  {RELIGIONS.map((r) => (
                    <Chip key={r} label={r} icon={religionChoice === r ? 'checkmark' : undefined} active={religionChoice === r} onPress={() => setReligionChoice(r)} />
                  ))}
                </View>
              </View>
            )}
          </Card>
        </PopIn>

        <PopIn delay={200}>
          <Card style={{ marginTop: 14, gap: 14 }}>
            <T bold>{selfieRef.current ? 'Next: we match your face with your MyKad' : 'Next: quick face check'}</T>
            {!selfieRef.current && tips.map(([icon, t]) => (
              <View key={t} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={[st.tile, { width: 38, height: 38, backgroundColor: C.accentSoft }]}><Ionicons name={icon} size={18} color="#5B21B6" /></View>
                <T size={14} style={{ flex: 1 }}>{t}</T>
              </View>
            ))}
          </Card>
        </PopIn>

        {error ? <Notice text={error} /> : null}

        <Btn title="Continue" onPress={continueFromBasicInfo} loading={savingInfo} style={{ marginTop: 22 }} />
        <Link text="Scan MyKad again" onPress={() => setStep('id')} />
      </Page>
    );
  }

  if (step === 'liveness') {
    const challenge = challenges[current];
    return (
      <View style={{ flex: 1, backgroundColor: DARK }}>
        <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="front" animateShutter={false} />
        <View style={[st.overlay, { paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24 }]}>
          <View style={{ alignSelf: 'stretch' }}><Steps total={5} current={4} dark /></View>
          <T size={24} bold color="#fff" style={{ marginTop: 20 }}>Liveness check</T>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
            {challenges.map((_, i) => (
              <View key={i} style={{ width: 30, height: 6, borderRadius: 3, backgroundColor: i < current ? '#86EFAC' : i === current ? '#fff' : '#ffffff40' }} />
            ))}
          </View>

          <View style={{ marginTop: 28 }}>
            <Breathe><View style={st.faceCircle} /></Breathe>
          </View>

          <View style={st.instruction}>
            <T size={19} bold color="#fff" center>{challenge ? CHALLENGE_TEXT[challenge] : 'Done!'}</T>
            {hint ? <T size={14} color="#FDE68A" center style={{ marginTop: 6 }}>{hint}</T> : null}
          </View>
          <View style={st.timer}>
            <Ionicons name="time-outline" size={14} color="#fff" />
            <T size={13} color="#fff">{timeLeft}s left</T>
          </View>
        </View>
      </View>
    );
  }

  if (step === 'livenessFailed') {
    return (
      <Page center>
        <IconCircle name="alert-circle-outline" color="#B45309" bg={C.warningSoft} />
        <Title>Check not completed</Title>
        <Body>{error}</Body>
        <Btn title="Try again" icon="refresh" onPress={startLiveness} />
        <Link text="Rescan MyKad" onPress={() => setStep('id')} />
      </Page>
    );
  }

  if (step === 'livenessDone') {
    return (
      <Page center>
        <IconCircle name="checkmark" color={C.success} bg={C.successSoft} />
        <Title>Liveness check done</Title>
        <Body>
          One more step: scan your MyKad so we can match your face with your card. You can do it now or later from your
          profile.
        </Body>
        <Btn title="Scan MyKad now" icon="card-outline" onPress={() => { setError(''); setStep('id'); }} />
        <LogoutLink />
      </Page>
    );
  }

  if (step === 'approved') {
    return (
      <Page center>
        <PairIcons dot={C.success} />
        <View style={{ marginTop: 26 }}><ResultBadge type="ok" /></View>
        <Title>Face matched</Title>
        <Body>Your identity has been confirmed. Welcome to SafeMate Trip!</Body>
        {matchScore !== null && <ScoreCard score={matchScore} color={C.success} />}
        <Btn title="Continue" onPress={onVerified} />
      </Page>
    );
  }

  if (step === 'pending') {
    return (
      <Page center>
        <PairIcons dot={C.warning} />
        <View style={{ marginTop: 26 }}><ResultBadge type="wait" /></View>
        <Title>Waiting for admin</Title>
        <Body>We couldn't confirm your face automatically, so our team will review it. You'll be notified once it's done.</Body>

        <Card style={{ alignSelf: 'stretch', paddingVertical: 4, marginBottom: 22 }}>
          <View style={st.row}><Ionicons name="checkmark-circle" size={20} color={C.success} /><T bold>Submitted</T></View>
          <View style={[st.row, { borderTopWidth: 1.5, borderTopColor: C.border }]}><Ionicons name="hourglass-outline" size={20} color={C.warning} /><T bold>Admin reviewing</T></View>
          <View style={[st.row, { borderTopWidth: 1.5, borderTopColor: C.border }]}><Ionicons name="ellipse-outline" size={20} color={C.faint} /><T bold color={C.faint}>Result</T></View>
        </Card>

        <Btn title="Check status" icon="refresh" onPress={checkStatus} />

        <View style={st.divider}>
          <View style={st.line} /><T size={13} color={C.muted}>Don't want to wait?</T><View style={st.line} />
        </View>

        <Btn title="Verify again" variant="outline" icon="scan-outline" onPress={restartVerification} />
        <T size={13} color={C.muted} center style={{ marginTop: 12 }}>
          Tip: use bright lighting, fill the frame with your MyKad, and look straight at the camera.
        </T>
        <LogoutLink />
      </Page>
    );
  }

  // rejected
  return (
    <Page center>
      <PairIcons dot={C.danger} />
      <View style={{ marginTop: 26 }}><ResultBadge type="fail" /></View>
      <Title>Verification not approved</Title>
      <Body>{rejectReason || 'Please try again with a clearer MyKad photo and good lighting.'}</Body>
      <Btn title="Try again" icon="refresh" onPress={restartVerification} />
      <LogoutLink />
    </Page>
  );
  })();

  return (
    <View style={{ flex: 1 }}>
      {screen}
      {showSkip && <SkipPill onPress={skipNow} />}
    </View>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  tile: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  privacy: { flexDirection: 'row', gap: 10, backgroundColor: C.successSoft, borderRadius: 16, padding: 14, marginTop: 14 },
  lockChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: C.field, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 11, borderTopWidth: 1.5, borderTopColor: C.border },
  overlay: { flex: 1, padding: 24, alignItems: 'center' },
  idFrame: { width: '100%', aspectRatio: 1.586, borderWidth: 1.5, borderColor: '#ffffff66', borderStyle: 'dashed', borderRadius: 18, marginVertical: 28 },
  corner: { position: 'absolute', width: 34, height: 34, borderColor: '#B9A7F5' },
  faceCircle: { width: 250, height: 310, borderRadius: 155, borderWidth: 4, borderColor: '#B9A7F5' },
  instruction: { marginTop: 'auto', backgroundColor: 'rgba(27,26,46,0.78)', borderRadius: 22, padding: 18, alignSelf: 'stretch' },
  timer: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 12, backgroundColor: '#ffffff26', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999 },
  divider: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 18, alignSelf: 'stretch' },
  line: { flex: 1, height: 1, backgroundColor: C.border },
  stepCircle: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: C.accentSoft,
    alignItems: 'center', justifyContent: 'center',
  },
  stepCircleText: { color: C.primary, fontSize: 13, fontWeight: '800' },
  skip: {
    position: 'absolute', right: 16, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 20,
    paddingVertical: 7, paddingHorizontal: 14, borderWidth: 1, borderColor: C.border,
  },
});