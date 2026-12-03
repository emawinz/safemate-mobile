import { Ionicons } from '@expo/vector-icons';
import { Session } from '@supabase/supabase-js';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { ReactNode, useEffect, useState } from 'react';
import { Pressable, Text, useColorScheme, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import LandingScreen from '@/components/landing-screen';
import LoginScreen from '@/components/login-screen';
import MainTabs, { Step } from '@/components/main-tabs';
import ProfileForm from '@/components/profile-form';
import VerificationScreen from '@/components/verification-screen';
import VibeQuiz from '@/components/vibe-quiz';
import { supabase } from '@/lib/supabase';
import { Btn, C, Splash, T } from '@/lib/ui';

SplashScreen.preventAutoHideAsync();

// Adds a "Skip for now" button on top of any setup screen
function SkipWrap({ children, onSkip }: { children: ReactNode; onSkip: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      {children}
      <Pressable
        onPress={onSkip}
        style={{
          position: 'absolute',
          top: insets.top + 8,
          right: 16,
          backgroundColor: 'rgba(255,255,255,0.92)',
          borderRadius: 20,
          paddingVertical: 7,
          paddingHorizontal: 14,
          borderWidth: 1,
          borderColor: C.border,
        }}
      >
        <Text style={{ color: C.primary, fontWeight: '700', fontSize: 13 }}>Skip for now</Text>
      </Pressable>
    </View>
  );
}

export default function TabLayout() {
  const colorScheme = useColorScheme();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [minTime, setMinTime] = useState(false); // show splash at least 1.8s
  const [authScreen, setAuthScreen] = useState<'landing' | 'login' | 'signup'>('landing');
  const [isVerified, setIsVerified] = useState<boolean | null>(null);
  const [hasVibe, setHasVibe] = useState<boolean | null>(null);
  const [profileComplete, setProfileComplete] = useState<boolean | null>(null);
  const [isActive, setIsActive] = useState<boolean | null>(null); // false = suspended by admin
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  // Guest mode + skip
  const [guest, setGuest] = useState(false);
  const [skippedSteps, setSkippedSteps] = useState<Step[]>([]);
  const [openStep, setOpenStep] = useState<Step | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setMinTime(true), 1800);
    return () => clearTimeout(t);
  }, []);

  // 1. Check login
  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .catch((e) => setLoadError(e?.message ?? 'Could not check login.'))
      .finally(() => setReady(true));

    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (s) {
        setGuest(false);
      } else {
        setAuthScreen('landing');
        setSkippedSteps([]);
        setOpenStep(null);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // 2. Check verification, vibe quiz and profile
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) {
      setIsVerified(null);
      setHasVibe(null);
      setProfileComplete(null);
      setIsActive(null);
      return;
    }
    const load = async () => {
      try {
        setLoadError('');
        const { data: u, error: e1 } = await supabase
          .from('users')
          .select('is_verified, is_active, age, gender, religion, language')
          .eq('user_id', userId)
          .single();
        if (e1) throw e1;
        const { data: v, error: e2 } = await supabase
          .from('vibe_quizzes')
          .select('quiz_id')
          .eq('user_id', userId)
          .maybeSingle();
        if (e2) throw e2;

        setIsActive(u?.is_active !== false);
        setIsVerified(!!u?.is_verified);
        setHasVibe(!!v);
        setProfileComplete(!!(u?.age && u?.gender && u?.religion && u?.language));
      } catch (e: any) {
        console.log('Layout load error:', e);
        setLoadError(e?.message ?? 'Could not load your account.');
      }
    };
    load();
  }, [userId, reloadKey]);

  const ErrorView = () => (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: C.bg }}>
      <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="cloud-offline-outline" size={40} color="#B45309" />
      </View>
      <T size={20} bold style={{ marginTop: 16 }}>Something went wrong</T>
      <T color={C.muted} center style={{ marginTop: 6 }}>{loadError}</T>
      <Btn title="Retry" icon="refresh" onPress={() => setReloadKey((k) => k + 1)} style={{ marginTop: 24, alignSelf: 'stretch' }} />
      <Pressable onPress={() => supabase.auth.signOut()} style={{ marginTop: 16 }}>
        <Text style={{ color: C.accent, fontWeight: '600' }}>Log out</Text>
      </Pressable>
    </View>
  );

  // Shown when an admin has suspended this account
  const SuspendedView = () => (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: C.bg }}>
      <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="ban-outline" size={40} color={C.danger} />
      </View>
      <T size={20} bold style={{ marginTop: 16 }}>Account suspended</T>
      <T color={C.muted} center style={{ marginTop: 6 }}>
        Your account was suspended after a safety review. If you think this is a mistake, please contact SafeMate support.
      </T>
      <Btn title="Log out" icon="log-out-outline" onPress={() => supabase.auth.signOut()} style={{ marginTop: 24, alignSelf: 'stretch' }} />
    </View>
  );

  let content = <Splash />;
  if (loadError) {
    content = <ErrorView />;
  } else if (ready && minTime) {
    if (session) {
      if (isActive === false) {
        content = <SuspendedView />;
      } else if (isVerified !== null && hasVibe !== null && profileComplete !== null) {
        // Steps the user still needs to do
        const missing: Step[] = [];
        if (!isVerified) missing.push('verify');
        if (!hasVibe) missing.push('quiz');
        if (!profileComplete) missing.push('profile');

        // Show the step they opened, or the next one they haven't skipped
        const step = openStep ?? missing.find((s) => !skippedSteps.includes(s)) ?? null;

        const skip = () => {
          if (step) setSkippedSteps((p) => (p.includes(step) ? p : [...p, step]));
          setOpenStep(null);
        };

        if (step === 'verify') {
          // Verification shows its own "Skip for now" (MyKad -> liveness -> quiz)
          content = (
            <VerificationScreen
              onVerified={() => { setIsVerified(true); setOpenStep(null); }}
              onSkip={skip}
            />
          );
        } else if (step === 'quiz') {
          content = (
            <SkipWrap onSkip={skip}>
              <VibeQuiz onDone={() => { setHasVibe(true); setOpenStep(null); }} />
            </SkipWrap>
          );
        } else if (step === 'profile') {
          content = (
            <SkipWrap onSkip={skip}>
              <ProfileForm mode="complete" onSaved={() => { setProfileComplete(true); setOpenStep(null); }} />
            </SkipWrap>
          );
        } else {
          content = (
            <MainTabs
              access={{ isGuest: false, isVerified, hasVibe, profileComplete }}
              onOpenStep={setOpenStep}
              onSignUp={() => {}}
              onLogin={() => {}}
            />
          );
        }
      }
    } else if (guest) {
      content = (
        <MainTabs
          access={{ isGuest: true, isVerified: false, hasVibe: false, profileComplete: false }}
          onOpenStep={() => {}}
          onSignUp={() => { setGuest(false); setAuthScreen('signup'); }}
          onLogin={() => { setGuest(false); setAuthScreen('login'); }}
        />
      );
    } else if (authScreen === 'landing') {
      content = (
        <LandingScreen
          onGetStarted={() => setAuthScreen('signup')}
          onLogin={() => setAuthScreen('login')}
          onGuest={() => setGuest(true)}
        />
      );
    } else {
      content = <LoginScreen key={authScreen} initialMode={authScreen} onBack={() => setAuthScreen('landing')} />;
    }
  }

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AnimatedSplashOverlay />
      {content}
    </ThemeProvider>
  );
}