import { supabase } from '@/lib/supabase';
import { BackBtn, Btn, C, Cloud, Input, LogoBox, Notice, PopIn, Sky, T } from '@/lib/ui';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

// Closes the Google browser window properly when it comes back to the app
WebBrowser.maybeCompleteAuthSession();

// 3-20 characters: letters, numbers, dot and underscore
const USERNAME_RULE = /^[a-zA-Z0-9._]{3,20}$/;
const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_LENGTH = 6;
const RESEND_WAIT = 60; // seconds before the code can be sent again

type Props = {
  initialMode?: 'login' | 'signup';
  onBack?: () => void;
};

// Google "G" in its real colours
function GoogleG({ size = 18 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

// Sky header used by both screens
function Header({ title, sub, icon, onBack }: { title: string; sub: string; icon?: keyof typeof Ionicons.glyphMap; onBack?: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <Sky style={{ paddingTop: insets.top + 10, paddingHorizontal: 22, paddingBottom: 34, borderBottomLeftRadius: 40, borderBottomRightRadius: 40, overflow: 'hidden' }}>
      <Cloud top={insets.top + 30} size={50} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        {onBack ? <BackBtn onPress={onBack} /> : <View />}
        {icon ? (
          <View style={{ width: 58, height: 58, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={icon} size={28} color={C.accent} />
          </View>
        ) : (
          <LogoBox size={58} />
        )}
      </View>
      <T size={28} bold style={{ marginTop: 26 }}>{title}</T>
      <T color={C.muted} style={{ marginTop: 4 }}>{sub}</T>
    </Sky>
  );
}

export default function LoginScreen({ initialMode = 'login', onBack }: Props) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Email verification (6-digit code)
  const [verifyEmail, setVerifyEmail] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [info, setInfo] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);
  const codeRef = useRef<TextInput>(null);
  const insets = useSafeAreaInsets();

  // Forgot password: 'email' = ask for email, 'code' = enter code + new password
  const [resetStage, setResetStage] = useState<null | 'email' | 'code'>(null);
  const [resetEmail, setResetEmail] = useState('');
  const [newPass, setNewPass] = useState('');
  const [newPass2, setNewPass2] = useState('');
  const [resetting, setResetting] = useState(false);

  const isSignup = mode === 'signup';

  // Count down the "Resend code" timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const openVerify = (addr: string) => {
    setVerifyEmail(addr);
    setCode('');
    setError('');
    setCooldown(RESEND_WAIT);
    setTimeout(() => codeRef.current?.focus(), 300);
  };

  const verifyCode = async (value: string = code) => {
    if (!verifyEmail) return;
    if (value.length !== CODE_LENGTH) {
      setError(`Please enter the ${CODE_LENGTH}-digit code.`);
      return;
    }
    setError('');
    setInfo('');
    setVerifying(true);
    const { error } = await supabase.auth.verifyOtp({ email: verifyEmail, token: value, type: 'signup' });
    setVerifying(false);
    if (error) {
      setCode('');
      setError(
        error.message.toLowerCase().includes('expired')
          ? 'This code has expired. Tap "Resend code" to get a new one.'
          : 'Wrong code. Please check your email and try again.'
      );
      return;
    }
    // Success: Supabase logs the user in, and the app moves on by itself
  };

  const resendCode = async () => {
    if (!verifyEmail || cooldown > 0) return;
    setError('');
    setInfo('');
    const { error } = await supabase.auth.resend({ type: 'signup', email: verifyEmail });
    if (error) {
      setError(error.message);
      return;
    }
    setInfo('A new code has been sent to your email.');
    setCooldown(RESEND_WAIT);
  };

  const submit = async () => {
    setError('');
    const uname = username.trim().toLowerCase();

    if (!email || !password || (isSignup && !uname)) {
      setError('Please fill in all fields.');
      return;
    }
    if (!EMAIL_RULE.test(email.trim())) {
      setError('Please enter a valid email address.');
      return;
    }
    if (isSignup && !USERNAME_RULE.test(uname)) {
      setError('Username must be 3-20 characters, using only letters, numbers, . or _');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    if (isSignup) {
      // Check the username is not taken
      const { data: available, error: checkErr } = await supabase.rpc('username_available', {
        p_username: uname,
      });
      if (checkErr) {
        setError('Could not check the username. Please try again.');
        setLoading(false);
        return;
      }
      if (!available) {
        setError('This username is already taken. Please choose another one.');
        setLoading(false);
        return;
      }

      const addr = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.signUp({
        email: addr,
        password,
        options: { data: { username: uname, name: '' } },
      });
      if (error) {
        setError(error.message);
      } else if (data.user && data.user.identities?.length === 0) {
        // Supabase returns no identities when this email is already registered
        setError('This email is already registered. Please log in instead.');
      } else if (!data.session) {
        // Email confirmation is on: ask for the 6-digit code
        openVerify(addr);
      }
    } else {
      const addr = email.trim().toLowerCase();
      const { error } = await supabase.auth.signInWithPassword({ email: addr, password });
      if (error) {
        if (error.message.toLowerCase().includes('not confirmed')) {
          // Signed up before but never verified: send a new code
          await supabase.auth.resend({ type: 'signup', email: addr });
          openVerify(addr);
        } else {
          setError(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);
        }
      }
    }
    setLoading(false);
  };

  // ---------- Continue with Google ----------
  // Opens Google in a browser window -> Supabase -> back to the app with a one-time code.
  // New Google users have no verification yet, so the app opens the Verification page by itself.
  const signInWithGoogle = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      const redirectTo = Linking.createURL('auth-callback'); // safematemobile://auth-callback (or exp://... in Expo Go)
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: true,
          queryParams: { prompt: 'select_account' }, // always let the user pick which Google account
        },
      });
      if (error) throw error;

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type !== 'success') return; // user closed the window

      const { queryParams } = Linking.parse(result.url);
      if (queryParams?.error_description) throw new Error(String(queryParams.error_description));
      const authCode = queryParams?.code;
      if (!authCode) throw new Error('Google sign-in did not finish. Please try again.');

      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(String(authCode));
      if (exchangeError) throw exchangeError;
      // Success: the app sees the new session and moves on by itself
    } catch (e: any) {
      console.log('Google sign-in error:', e);
      setError(e?.message ?? 'Could not sign in with Google. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  };

  // ---------- Forgot password ----------
  const openForgot = () => {
    setResetEmail(email.trim().toLowerCase());
    setCode('');
    setNewPass('');
    setNewPass2('');
    setError('');
    setInfo('');
    setResetStage('email');
  };

  const closeForgot = () => {
    setResetStage(null);
    setError('');
    setInfo('');
  };

  // Step 1: send a 6-digit code to the email
  const sendResetCode = async () => {
    const addr = resetEmail.trim().toLowerCase();
    if (!EMAIL_RULE.test(addr)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (resetStage === 'code' && cooldown > 0) return;
    setError('');
    setInfo('');
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(addr);
    setLoading(false);
    if (error) {
      setError(
        error.message.toLowerCase().includes('rate') || error.status === 429
          ? 'Too many tries. Please wait a minute and try again.'
          : error.message
      );
      return;
    }
    setResetEmail(addr);
    setCode('');
    setCooldown(RESEND_WAIT);
    if (resetStage === 'code') setInfo('A new code has been sent to your email.');
    setResetStage('code');
    setTimeout(() => codeRef.current?.focus(), 300);
  };

  // Step 2: check the code, then save the new password
  const resetPassword = async () => {
    if (code.length !== CODE_LENGTH) {
      setError(`Please enter the ${CODE_LENGTH}-digit code.`);
      return;
    }
    if (newPass.length < 6) {
      setError('New password must be at least 6 characters.');
      return;
    }
    if (newPass !== newPass2) {
      setError('The two passwords do not match.');
      return;
    }
    setError('');
    setInfo('');
    setResetting(true);

    const { error: otpError } = await supabase.auth.verifyOtp({ email: resetEmail, token: code, type: 'recovery' });
    if (otpError) {
      setResetting(false);
      setCode('');
      setError(
        otpError.message.toLowerCase().includes('expired')
          ? 'This code has expired. Tap "Resend code" to get a new one.'
          : 'Wrong code. Please check your email and try again.'
      );
      return;
    }

    // The code logs the user in, so the app moves on by itself.
    // Save the new password right away (an Alert still shows even after this screen closes).
    const { error: passError } = await supabase.auth.updateUser({ password: newPass });
    setResetting(false);
    if (passError) {
      // Password was NOT changed: log out again so the user cannot get in without a new password
      await supabase.auth.signOut();
      const same =
        (passError as any).code === 'same_password' || passError.message.toLowerCase().includes('different');
      Alert.alert(
        'Password not changed',
        same
          ? 'Your new password must be different from your old password. Please tap "Forgot password?" again and choose a new one.'
          : `${passError.message} Please tap "Forgot password?" and try again.`
      );
      return;
    }
    // Old password no longer works from now on. Only the new one can log in.
    Alert.alert('Password changed', 'Your new password is saved. Your old password will no longer work.');
  };

  const switchMode = () => {
    setMode(isSignup ? 'login' : 'signup');
    setError('');
  };

  // ---------- Forgot password screens ----------
  if (resetStage) {
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 40 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          automaticallyAdjustKeyboardInsets
        >
          <Header
            title={resetStage === 'email' ? 'Forgot password?' : 'Reset password'}
            sub={resetStage === 'email' ? "We'll email you a code to reset it" : `Enter the ${CODE_LENGTH}-digit code and a new password`}
            icon="key-outline"
            onBack={resetStage === 'email' ? closeForgot : () => { setResetStage('email'); setError(''); setInfo(''); }}
          />

          {resetStage === 'email' ? (
            <PopIn style={{ paddingHorizontal: 24, paddingTop: 10 }}>
              <Input
                label="Email"
                icon="mail-outline"
                placeholder="you@example.com"
                value={resetEmail}
                onChangeText={setResetEmail}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
              />
              <T size={12} color={C.muted} style={{ marginTop: 6 }}>Use the email you signed up with.</T>

              {error ? <Notice text={error} /> : null}

              <Btn title="Send code" icon="mail-outline" onPress={sendResetCode} loading={loading} style={{ marginTop: 24 }} />

              <View style={styles.switchRow}>
                <T size={14} color={C.muted}>Remember it?</T>
                <Pressable onPress={closeForgot} hitSlop={10}>
                  <Text style={styles.link}> Back to log in</Text>
                </Pressable>
              </View>
            </PopIn>
          ) : (
            <PopIn style={{ paddingHorizontal: 24, paddingTop: 16 }}>
              <T color={C.muted} center>
                Code sent to <Text style={{ fontWeight: '700', color: C.text }}>{resetEmail}</Text>
              </T>

              {/* 6 boxes (one hidden input behind them) */}
              <Pressable style={styles.codeRow} onPress={() => codeRef.current?.focus()}>
                {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                  const filled = i < code.length;
                  const active = i === code.length;
                  return (
                    <View key={i} style={[styles.codeBox, filled && styles.codeBoxFilled, active && styles.codeBoxActive]}>
                      <Text style={[styles.codeDigit, filled && { color: '#fff' }]}>{code[i] ?? ''}</Text>
                    </View>
                  );
                })}
              </Pressable>
              <TextInput
                ref={codeRef}
                value={code}
                onChangeText={(t) => {
                  setCode(t.replace(/\D/g, '').slice(0, CODE_LENGTH));
                  setError('');
                }}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                maxLength={CODE_LENGTH}
                style={styles.hiddenInput}
              />

              <Input
                label="New password"
                icon="lock-closed-outline"
                placeholder="At least 6 characters"
                value={newPass}
                onChangeText={setNewPass}
                secureTextEntry={!showPass}
                autoCapitalize="none"
                right={
                  <Pressable onPress={() => setShowPass(!showPass)} hitSlop={10}>
                    <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.faint} />
                  </Pressable>
                }
              />
              <Input
                label="Confirm new password"
                icon="lock-closed-outline"
                placeholder="Type it again"
                value={newPass2}
                onChangeText={setNewPass2}
                secureTextEntry={!showPass}
                autoCapitalize="none"
              />

              {error ? <Notice text={error} /> : null}
              {info ? <Notice text={info} type="info" /> : null}

              <Btn title="Reset password" onPress={resetPassword} loading={resetting} style={{ marginTop: 24 }} />

              <View style={styles.switchRow}>
                <T size={14} color={C.muted}>Didn't get the code?</T>
                <Pressable onPress={sendResetCode} hitSlop={10} disabled={cooldown > 0 || loading}>
                  <Text style={[styles.link, cooldown > 0 && { color: C.faint }]}>
                    {cooldown > 0 ? ` Resend in ${cooldown}s` : ' Resend code'}
                  </Text>
                </Pressable>
              </View>
              <T size={12} color={C.muted} center style={{ marginTop: 8 }}>Check your spam or junk folder too.</T>
            </PopIn>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------- Verify email screen ----------
  if (verifyEmail) {
    return (
      <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 40 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Header
            title="Verify your email"
            sub={`We sent a ${CODE_LENGTH}-digit code to your email`}
            icon="mail-open-outline"
            onBack={() => { setVerifyEmail(null); setError(''); setInfo(''); }}
          />

          <PopIn style={{ padding: 24 }}>
            <T color={C.muted} center>
              Code sent to <Text style={{ fontWeight: '700', color: C.text }}>{verifyEmail}</Text>
            </T>

            {/* 6 boxes (one hidden input behind them) */}
            <Pressable style={styles.codeRow} onPress={() => codeRef.current?.focus()}>
              {Array.from({ length: CODE_LENGTH }).map((_, i) => {
                const filled = i < code.length;
                const active = i === code.length;
                return (
                  <View key={i} style={[styles.codeBox, filled && styles.codeBoxFilled, active && styles.codeBoxActive]}>
                    <Text style={[styles.codeDigit, filled && { color: '#fff' }]}>{code[i] ?? ''}</Text>
                  </View>
                );
              })}
            </Pressable>
            <TextInput
              ref={codeRef}
              value={code}
              onChangeText={(t) => {
                const digits = t.replace(/\D/g, '').slice(0, CODE_LENGTH);
                setCode(digits);
                setError('');
                if (digits.length === CODE_LENGTH) verifyCode(digits);
              }}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={CODE_LENGTH}
              style={styles.hiddenInput}
            />

            {error ? <Notice text={error} /> : null}
            {info ? <Notice text={info} type="info" /> : null}

            <Btn title="Verify" onPress={() => verifyCode()} loading={verifying} style={{ marginTop: 20 }} />

            <View style={styles.switchRow}>
              <T size={14} color={C.muted}>Didn't get the code?</T>
              <Pressable onPress={resendCode} hitSlop={10} disabled={cooldown > 0}>
                <Text style={[styles.link, cooldown > 0 && { color: C.faint }]}>
                  {cooldown > 0 ? ` Resend in ${cooldown}s` : ' Resend code'}
                </Text>
              </Pressable>
            </View>
            <T size={12} color={C.muted} center style={{ marginTop: 8 }}>Check your spam or junk folder too.</T>
          </PopIn>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ---------- Login / sign up screen ----------
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: '#fff' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 40 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
      >
        <Header
          title={isSignup ? 'Create account' : 'Welcome back'}
          sub={isSignup ? 'Sign up to start finding travel buddies' : 'Your next trip starts here'}
          onBack={onBack}
        />

        <PopIn style={{ paddingHorizontal: 24, paddingTop: 10 }}>
          {isSignup && (
            <>
              <Input
                label="Username"
                icon="at-outline"
                placeholder="ema_travels"
                value={username}
                onChangeText={(t) => setUsername(t.replace(/\s/g, ''))}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={20}
              />
              <T size={12} color={C.muted} style={{ marginTop: 6 }}>3-20 characters. Letters, numbers, . or _</T>
            </>
          )}

          <Input
            label="Email"
            icon="mail-outline"
            placeholder="you@example.com"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />

          <Input
            label="Password"
            icon="lock-closed-outline"
            placeholder="At least 6 characters"
            value={password}
            onChangeText={setPassword}
            secureTextEntry={!showPass}
            autoCapitalize="none"
            right={
              <Pressable onPress={() => setShowPass(!showPass)} hitSlop={10}>
                <Ionicons name={showPass ? 'eye-off-outline' : 'eye-outline'} size={22} color={C.faint} />
              </Pressable>
            }
          />

          {!isSignup && (
            <Pressable onPress={openForgot} hitSlop={10} style={styles.forgot}>
              <Text style={styles.link}>Forgot password?</Text>
            </Pressable>
          )}

          {error ? <Notice text={error} /> : null}

          <Btn title={isSignup ? 'Sign up' : 'Log in'} onPress={submit} loading={loading} style={{ marginTop: 24 }} />

          {/* ---------- or Google ---------- */}
          <View style={styles.orRow}>
            <View style={styles.orLine} />
            <T size={12} color={C.faint} bold>or</T>
            <View style={styles.orLine} />
          </View>
          <Pressable
            style={({ pressed }) => [styles.googleBtn, (pressed || googleLoading) && styles.googleBtnPressed]}
            onPress={signInWithGoogle}
            disabled={googleLoading || loading}
          >
            {({ pressed }) =>
              googleLoading ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <View style={styles.googleIcon}>
                    <GoogleG size={16} />
                  </View>
                  <Text style={[styles.googleText, pressed && { color: '#fff' }]}>Continue with Google</Text>
                </>
              )
            }
          </Pressable>

          <View style={styles.switchRow}>
            <T size={14} color={C.muted}>{isSignup ? 'Already have an account?' : "Don't have an account?"}</T>
            <Pressable onPress={switchMode} hitSlop={10}>
              <Text style={styles.link}>{isSignup ? ' Log in' : ' Sign up'}</Text>
            </Pressable>
          </View>
        </PopIn>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', justifyContent: 'center', marginTop: 20 },
  link: { color: C.accent, fontSize: 14, fontWeight: '700' },
  forgot: { alignSelf: 'flex-end', marginTop: 12 },
  codeRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 22 },
  codeBox: { flex: 1, height: 56, borderRadius: 14, backgroundColor: C.field, alignItems: 'center', justifyContent: 'center' },
  codeBoxFilled: { backgroundColor: C.primary },
  codeBoxActive: { borderWidth: 2, borderColor: C.accent },
  codeDigit: { fontSize: 22, fontWeight: '800', color: C.text },
  hiddenInput: { position: 'absolute', opacity: 0, height: 1, width: 1 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  orLine: { flex: 1, height: 1.5, backgroundColor: C.border },
  googleBtn: {
    height: 46,
    marginTop: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#DAD7E8',
    backgroundColor: '#fff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  googleBtnPressed: { backgroundColor: C.primary, borderColor: C.primary },
  googleIcon: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  googleText: { fontSize: 15, fontWeight: '600', color: C.text },
});