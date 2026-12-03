// lib/ui.tsx  —  ALL design in one file (colours, components, animations)
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ReactNode, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Image,
    PanResponder,
    Pressable,
    StyleProp,
    StyleSheet,
    Text,
    TextInput,
    TextInputProps,
    TextStyle,
    View,
    ViewStyle,
} from 'react-native';
import Animated, {
    Easing,
    FadeInDown,
    interpolate,
    useAnimatedProps,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withRepeat,
    withSequence,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

/* ───────────── 1. COLOURS ───────────── */
export const C = {
  sky: ['#FFE1D6', '#E8DDFB', '#D6ECFB'] as const, // header gradient
  primary: '#3B2559',   // dark plum buttons
  accent: '#6E6AD8',    // icons, links
  accentSoft: '#E8DDFB',
  bg: '#FBFAFF', card: '#FFFFFF', border: '#EEEDF5', field: '#F1EFF8',
  text: '#26233A', muted: '#6F6B85', faint: '#A9A6BC',
  success: '#16A34A', successSoft: '#DCFCE7',
  danger: '#E5484D', dangerSoft: '#FCE4E4',
  warning: '#F59E0B', warningSoft: '#FEF3C7',
  peachSoft: '#FFEFE9', peachText: '#7A3B26',
  skySoft: '#E9F4FD', skyText: '#1E4A6B',
};

export const vibeColors: Record<string, { bg: string; text: string; icon: keyof typeof Ionicons.glyphMap }> = {
  nature:    { bg: '#ECFCCB', text: '#3F6212', icon: 'leaf-outline' },
  food:      { bg: '#FFE4E6', text: '#9F1239', icon: 'restaurant-outline' },
  culture:   { bg: '#EDE9FE', text: '#5B21B6', icon: 'business-outline' },
  adventure: { bg: '#E0F2FE', text: '#075985', icon: 'compass-outline' },
};

export const shadow: ViewStyle = {
  shadowColor: C.primary, shadowOpacity: 0.08, shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 }, elevation: 2,
};

type IconName = keyof typeof Ionicons.glyphMap;

/* ───────────── 2. TEXT ───────────── */
export function T({ children, size = 15, bold, color = C.text, center, style }: {
  children: ReactNode; size?: number; bold?: boolean; color?: string; center?: boolean; style?: StyleProp<TextStyle>;
}) {
  return (
    <Text style={[{ fontSize: size, color, fontWeight: bold ? '700' : '400', textAlign: center ? 'center' : 'left' }, style]}>
      {children}
    </Text>
  );
}

/* ───────────── 3. LOGO + PLANE (your original shield-check) ───────────── */
export function Logo({ size = 32, color = C.accent }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06" />
      <Path d="M15 19l2 2l4 -4" />
    </Svg>
  );
}

export function LogoBox({ size = 64 }: { size?: number }) {
  return (
    <Breathe>
      <View style={{ width: size, height: size, borderRadius: size * 0.31, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <Logo size={size * 0.52} />
      </View>
    </Breathe>
  );
}

export function PlaneIcon({ size = 28, color = C.accent }: { size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M16 10h4a2 2 0 0 1 0 4h-4l-4 7h-3l2 -7h-4l-2 2h-3l2 -4l-2 -4h3l2 2h4l-2 -7h3z" />
    </Svg>
  );
}

/* ───────────── 4. BACKGROUNDS ───────────── */
export function Sky({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <LinearGradient colors={C.sky} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={style}>
      {children}
    </LinearGradient>
  );
}

// white cloud that drifts across forever
export function Cloud({ top = 40, size = 46, delay = 0, duration = 16000 }: { top?: number; size?: number; delay?: number; duration?: number }) {
  const x = useSharedValue(0);
  useEffect(() => {
    x.value = withDelay(delay, withRepeat(withTiming(1, { duration, easing: Easing.linear }), -1));
  }, []);
  const st = useAnimatedStyle(() => ({ transform: [{ translateX: interpolate(x.value, [0, 1], [-80, 440]) }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', top }, st]}>
      <Ionicons name="cloud" size={size} color="#fff" />
    </Animated.View>
  );
}

/* ───────────── 5. SMALL ANIMATION WRAPPERS ───────────── */
// card "pops in" from below with a slow, soft bounce (use delay to stagger: 0, 100, 200...)
export function PopIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View entering={FadeInDown.delay(delay).springify().damping(18).stiffness(70).mass(1)} style={style}>
      {children}
    </Animated.View>
  );
}

// gently grows and shrinks (logo)
export function Breathe({ children }: { children: ReactNode }) {
  const sc = useSharedValue(1);
  useEffect(() => {
    sc.value = withRepeat(withSequence(withTiming(1.05, { duration: 1500 }), withTiming(1, { duration: 1500 })), -1);
  }, []);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: sc.value }] }));
  return <Animated.View style={st}>{children}</Animated.View>;
}

/* ───────────── 6. BUTTON (bounces when pressed) ───────────── */
const APress = Animated.createAnimatedComponent(Pressable);

export function Btn({ title, onPress, icon, variant = 'primary', small, loading, disabled, style }: {
  title: string; onPress?: () => void; icon?: IconName;
  variant?: 'primary' | 'light' | 'outline' | 'success' | 'danger';
  small?: boolean; loading?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const sc = useSharedValue(1);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: sc.value }] }));
  const look = {
    primary: { bg: C.primary, fg: '#fff', bd: C.primary },
    light:   { bg: C.field, fg: C.text, bd: C.field },
    outline: { bg: '#fff', fg: C.text, bd: '#DAD7E8' },
    success: { bg: C.success, fg: '#fff', bd: C.success },
    danger:  { bg: '#D92D20', fg: '#fff', bd: '#D92D20' },
  }[variant];
  return (
    <APress
      onPress={onPress}
      disabled={disabled || loading}
      onPressIn={() => (sc.value = withSpring(0.95))}
      onPressOut={() => (sc.value = withSpring(1))}
      style={[
        st,
        {
          height: small ? 42 : 56, borderRadius: small ? 14 : 20, paddingHorizontal: 18,
          backgroundColor: look.bg, borderWidth: 1.5, borderColor: look.bd,
          flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={look.fg} /> : (
        <>
          {icon && <Ionicons name={icon} size={small ? 18 : 20} color={look.fg} />}
          <Text style={{ color: look.fg, fontSize: small ? 14 : 16, fontWeight: '600' }}>{title}</Text>
        </>
      )}
    </APress>
  );
}

/* ───────────── 7. CARD, INPUT, CHIP, AVATAR ───────────── */
export function Card({ children, style, tint }: { children: ReactNode; style?: StyleProp<ViewStyle>; tint?: string }) {
  return (
    <View style={[{ backgroundColor: tint ?? C.card, borderRadius: 20, borderWidth: tint ? 0 : 1.5, borderColor: C.border, padding: 16 }, style]}>
      {children}
    </View>
  );
}

export function Input({ label, icon, right, ...props }: TextInputProps & { label?: string; icon?: IconName; right?: ReactNode }) {
  return (
    <View style={{ marginTop: 14 }}>
      {label && <T size={13} bold color={C.muted} style={{ marginBottom: 6 }}>{label}</T>}
      <View style={s.input}>
        {icon && <Ionicons name={icon} size={20} color={C.accent} />}
        <TextInput placeholderTextColor={C.faint} {...props} style={[{ flex: 1, fontSize: 15, color: C.text }, props.style]} />
        {right}
      </View>
    </View>
  );
}

export function Chip({ label, icon, vibe, bg, color, active, onPress }: {
  label: string; icon?: IconName; vibe?: string; bg?: string; color?: string; active?: boolean; onPress?: () => void;
}) {
  const v = vibe ? vibeColors[vibe] : undefined;
  const b = active ? C.primary : bg ?? v?.bg ?? C.field;
  const c = active ? '#fff' : color ?? v?.text ?? '#4B4766';
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: b, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 }}>
      {(icon || v) && <Ionicons name={icon ?? v!.icon} size={14} color={c} />}
      <Text style={{ fontSize: 12, fontWeight: '600', color: c }}>{label}</Text>
    </Pressable>
  );
}

export function Avatar({ name = '?', uri, size = 48, bg = C.accentSoft, color = '#5B21B6' }: {
  name?: string; uri?: string | null; size?: number; bg?: string; color?: string;
}) {
  if (uri) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  const ini = name.replace('@', '').slice(0, 2).toUpperCase();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color, fontWeight: '700', fontSize: size * 0.32 }}>{ini}</Text>
    </View>
  );
}

/* ───────────── 8. PROGRESS ───────────── */
// bar that fills up (value 0–1)
export function Bar({ value, color = C.success, height = 8, delay = 300 }: { value: number; color?: string; height?: number; delay?: number }) {
  const w = useSharedValue(0);
  useEffect(() => { w.value = withDelay(delay, withTiming(Math.max(0, Math.min(1, value)), { duration: 1100 })); }, [value]);
  const st = useAnimatedStyle(() => ({ width: `${w.value * 100}%` as `${number}%` }));
  return (
    <View style={{ height, borderRadius: height, backgroundColor: C.border, overflow: 'hidden' }}>
      <Animated.View style={[{ height, borderRadius: height, backgroundColor: color }, st]} />
    </View>
  );
}

// onboarding step bar (e.g. step 2 of 5)
export function Steps({ total = 5, current = 1, dark }: { total?: number; current?: number; dark?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 6, marginTop: 12 }}>
      {Array.from({ length: total }).map((_, i) => (
        <View key={i} style={{ flex: 1, height: 6, borderRadius: 6, backgroundColor: i < current ? (dark ? '#B9A7F5' : C.accent) : dark ? '#ffffff26' : C.border }} />
      ))}
    </View>
  );
}

/* ───────────── 9. LOADING (bouncing dots + flying plane) ───────────── */
function Dot({ delay, color }: { delay: number; color: string }) {
  const y = useSharedValue(0);
  useEffect(() => {
    y.value = withDelay(delay, withRepeat(withSequence(withTiming(-6, { duration: 300 }), withTiming(0, { duration: 300 })), -1));
  }, []);
  const st = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }], opacity: interpolate(y.value, [-6, 0], [1, 0.35]) }));
  return <Animated.View style={[{ width: 10, height: 10, borderRadius: 5, backgroundColor: color, marginHorizontal: 4 }, st]} />;
}

export function Dots({ color = C.accent }: { color?: string }) {
  return <View style={{ flexDirection: 'row' }}>{[0, 150, 300].map((d) => <Dot key={d} delay={d} color={color} />)}</View>;
}

// plane flies along a dotted arc (splash / loading screens)
export function FlyingPlane({ width = 320, height = 170 }: { width?: number; height?: number }) {
  const t = useSharedValue(0);
  const p0 = { x: 10, y: height - 20 }, p1 = { x: width / 2, y: -height * 0.45 }, p2 = { x: width - 10, y: height - 20 };
  useEffect(() => { t.value = withRepeat(withTiming(1, { duration: 3400, easing: Easing.inOut(Easing.ease) }), -1); }, []);
  const st = useAnimatedStyle(() => {
    const u = t.value, m = 1 - u;
    const x = m * m * p0.x + 2 * m * u * p1.x + u * u * p2.x;
    const y = m * m * p0.y + 2 * m * u * p1.y + u * u * p2.y;
    const dx = 2 * m * (p1.x - p0.x) + 2 * u * (p2.x - p1.x);
    const dy = 2 * m * (p1.y - p0.y) + 2 * u * (p2.y - p1.y);
    const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
    return {
      opacity: interpolate(u, [0, 0.08, 0.92, 1], [0, 1, 1, 0]),
      transform: [{ translateX: x - 16 }, { translateY: y - 16 }, { rotate: `${deg}deg` }],
    };
  });
  return (
    <View style={{ width, height }}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        <Path d={`M${p0.x} ${p0.y} Q ${p1.x} ${p1.y} ${p2.x} ${p2.y}`} stroke="#6E6AD866" strokeWidth={2.5} strokeDasharray="6 8" fill="none" />
      </Svg>
      <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, st]}>
        <PlaneIcon size={32} />
      </Animated.View>
    </View>
  );
}

/* ───────────── 10. RESULT BADGE (tick / cross / waiting clock) ───────────── */
const APath = Animated.createAnimatedComponent(Path);

export function ResultBadge({ type, size = 92 }: { type: 'ok' | 'fail' | 'wait'; size?: number }) {
  const pop = useSharedValue(0), draw = useSharedValue(1), ring = useSharedValue(0), shake = useSharedValue(0), spin = useSharedValue(0);
  const color = type === 'ok' ? C.success : type === 'fail' ? C.danger : C.warning;

  useEffect(() => {
    pop.value = withDelay(200, withSpring(1, { damping: 9 }));
    draw.value = withDelay(600, withTiming(0, { duration: 450 }));
    if (type === 'ok') ring.value = withDelay(700, withRepeat(withTiming(1, { duration: 1100 }), 2, false));
    if (type === 'fail') shake.value = withDelay(1000, withSequence(...[-10, 10, -6, 6, 0].map((v) => withTiming(v, { duration: 70 }))));
    if (type === 'wait') {
      ring.value = withRepeat(withTiming(1, { duration: 1800 }), -1, false);
      spin.value = withRepeat(withTiming(1, { duration: 3000, easing: Easing.linear }), -1, false);
    }
  }, [type]);

  const circle = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }, { translateX: shake.value }] }));
  const ripple = useAnimatedStyle(() => ({ opacity: interpolate(ring.value, [0, 1], [0.6, 0]), transform: [{ scale: interpolate(ring.value, [0, 1], [0.9, 1.8]) }] }));
  const hand = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const line = useAnimatedProps(() => ({ strokeDashoffset: draw.value * 24 }));

  return (
    <View style={{ width: size, height: size, alignSelf: 'center' }}>
      {type !== 'fail' && <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: size, backgroundColor: color + '55' }, ripple]} />}
      <Animated.View style={[StyleSheet.absoluteFill, { borderRadius: size, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }, circle]}>
        {type === 'wait' ? (
          <View style={{ width: size * 0.55, height: size * 0.55 }}>
            <Svg width="100%" height="100%" viewBox="0 0 32 32"><Circle cx={16} cy={16} r={13} stroke="#fff" strokeWidth={2.5} fill="none" /></Svg>
            <Animated.View style={[StyleSheet.absoluteFill, { alignItems: 'center' }, hand]}>
              <View style={{ width: 3, height: size * 0.2, marginTop: size * 0.07, borderRadius: 2, backgroundColor: '#fff' }} />
            </Animated.View>
          </View>
        ) : (
          <Svg width={size * 0.55} height={size * 0.55} viewBox="0 0 28 28">
            {type === 'ok'
              ? <APath d="M7 14.5 L12 19.5 L21 9" stroke="#fff" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={24} animatedProps={line} />
              : <>
                  <APath d="M9 9 L19 19" stroke="#fff" strokeWidth={3.5} strokeLinecap="round" fill="none" strokeDasharray={24} animatedProps={line} />
                  <APath d="M19 9 L9 19" stroke="#fff" strokeWidth={3.5} strokeLinecap="round" fill="none" strokeDasharray={24} animatedProps={line} />
                </>}
          </Svg>
        )}
      </Animated.View>
    </View>
  );
}

/* ───────────── 11. SHARED STYLES ───────────── */
export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  pad: { paddingHorizontal: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.field, borderRadius: 16, height: 52, paddingHorizontal: 14 },
  title: { fontSize: 26, fontWeight: '700', color: C.text },
  sub: { fontSize: 14, color: C.muted, marginTop: 4, lineHeight: 20 },
});

/* ───────────── 12. MORE PIECES ───────────── */

// Full splash / loading screen (plane + logo + dots)
export function Splash({ text = 'Finding travel buddies near you' }: { text?: string }) {
  return (
    <Sky style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Cloud top={90} size={64} />
      <Cloud top={640} size={44} delay={6000} />
      <FlyingPlane />
      <View style={{ marginTop: -70 }}><LogoBox size={116} /></View>
      <T size={30} bold style={{ marginTop: 28 }}>SafeMate Trip</T>
      <T color={C.muted} style={{ marginTop: 6, marginBottom: 46 }}>Travel solo, never alone</T>
      <Dots />
      <T size={13} color={C.muted} style={{ marginTop: 14 }}>{text}</T>
    </Sky>
  );
}

// Logo with plane, pin and compass slowly orbiting around it (landing page)
export function Orbit({ size = 220 }: { size?: number }) {
  const r = useSharedValue(0);
  useEffect(() => { r.value = withRepeat(withTiming(1, { duration: 18000, easing: Easing.linear }), -1); }, []);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value * 360}deg` }] }));
  const keepUp = useAnimatedStyle(() => ({ transform: [{ rotate: `${-r.value * 360}deg` }] }));
  const item = 54, c = size / 2;
  const at = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return { left: c + c * Math.cos(a) - item / 2, top: c + c * Math.sin(a) - item / 2 };
  };
  const icons = [
    { pos: at(-90), icon: <PlaneIcon size={26} /> },
    { pos: at(150), icon: <Ionicons name="location" size={26} color="#C2410C" /> },
    { pos: at(30), icon: <Ionicons name="compass-outline" size={26} color={C.skyText} /> },
  ];
  return (
    <View style={{ width: size, height: size }}>
      <View style={[StyleSheet.absoluteFill, { borderRadius: c, borderWidth: 2, borderColor: '#6E6AD855', borderStyle: 'dashed' }]} />
      <Animated.View style={[StyleSheet.absoluteFill, spin]}>
        {icons.map((it, i) => (
          <Animated.View key={i} style={[{ position: 'absolute', width: item, height: item, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }, it.pos, keepUp]}>
            {it.icon}
          </Animated.View>
        ))}
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <LogoBox size={size * 0.46} />
      </View>
    </View>
  );
}

// Soft white mountains (sits on top of a white panel)
export function Mountains({ height = 120 }: { height?: number }) {
  return (
    <Svg width="100%" height={height} viewBox="0 0 390 160" preserveAspectRatio="none">
      <Path d="M0 160 L84 70 L128 108 L200 30 L270 102 L312 76 L390 136 L390 160 Z" fill="#ffffff88" />
      <Path d="M0 160 L62 116 L146 138 L230 98 L312 130 L390 116 L390 160 Z" fill="#ffffffcc" />
    </Svg>
  );
}

// Red error box or green info box
export function Notice({ text, type = 'error' }: { text: string; type?: 'error' | 'info' }) {
  const err = type === 'error';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: err ? C.dangerSoft : C.successSoft, borderRadius: 14, padding: 12, marginTop: 14 }}>
      <Ionicons name={err ? 'alert-circle-outline' : 'checkmark-circle-outline'} size={18} color={err ? '#B42318' : '#15803D'} />
      <T size={14} color={err ? '#B42318' : '#15803D'} style={{ flex: 1 }}>{text}</T>
    </View>
  );
}

// Round white back button
export function BackBtn({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={10} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#ffffffcc', alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="arrow-back" size={22} color={C.text} />
    </Pressable>
  );
}

/* ───────────── 13. VERIFICATION + FORM PIECES ───────────── */

// Big round icon (e.g. camera, warning)
export function IconCircle({ name, color = C.accent, bg = C.accentSoft, size = 88 }: {
  name: IconName; color?: string; bg?: string; size?: number;
}) {
  return (
    <PopIn style={{ alignSelf: 'center' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={name} size={size * 0.48} color={color} />
      </View>
    </PopIn>
  );
}

// MyKad  •••  face  (dots colour shows the result)
export function PairIcons({ dot = C.accent }: { dot?: string }) {
  const box = { width: 84, height: 84, borderRadius: 42, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
      <View style={[box, { backgroundColor: C.skySoft }]}><Ionicons name="card-outline" size={38} color={C.skyText} /></View>
      <Dots color={dot} />
      <View style={[box, { backgroundColor: C.accentSoft }]}><Ionicons name="happy-outline" size={38} color="#5B21B6" /></View>
    </View>
  );
}

// Full screen loading with a message
export function Loader({ text, pair }: { text?: string; pair?: boolean }) {
  return (
    <Sky style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Cloud top={110} size={56} />
      <Cloud top={600} size={40} delay={6000} />
      {pair ? <PairIcons /> : <LogoBox size={96} />}
      {!pair && <View style={{ marginTop: 34 }}><Dots /></View>}
      {text ? <T color={C.muted} center style={{ marginTop: 24 }}>{text}</T> : null}
    </Sky>
  );
}

// Line that moves up and down inside the MyKad frame
export function ScanLine({ color = '#B9A7F5' }: { color?: string }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withRepeat(withSequence(withTiming(1, { duration: 1200 }), withTiming(0, { duration: 1200 })), -1);
  }, []);
  const st = useAnimatedStyle(() => ({ top: `${4 + v.value * 90}%` as `${number}%` }));
  return <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 14, right: 14, height: 3, borderRadius: 3, backgroundColor: color }, st]} />;
}

// Form label with optional red *
export function Label({ text, required }: { text: string; required?: boolean }) {
  return (
    <T size={13} bold color={C.muted} style={{ marginTop: 16, marginBottom: 8 }}>
      {text}
      {required ? <Text style={{ color: C.danger }}> *</Text> : null}
    </T>
  );
}

/* ───────────── 14. SLIDING TABS (tap or drag, like the bottom nav) ───────────── */
const TAB_PAD = 4;
const TAB_SPRING = { damping: 18, stiffness: 190, mass: 0.8 };

export function SlideTabs<K extends string>({ tabs, value, onChange, style, small }: {
  tabs: { key: K; label: string; icon?: IconName }[];
  value: K;
  onChange: (v: K) => void;
  style?: StyleProp<ViewStyle>;
  small?: boolean; // thinner version (e.g. Explore header)
}) {
  const [w, setW] = useState(0);
  const pad = small ? 4 : TAB_PAD;
  const itemW = w > 0 ? (w - pad * 2) / tabs.length : 0;
  const index = Math.max(0, tabs.findIndex((t) => t.key === value));
  const x = useSharedValue(0); // oval position
  const stretch = useSharedValue(1); // oval gets a bit wider while dragging
  const startX = useRef(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (itemW > 0) x.value = withSpring(index * itemW, TAB_SPRING);
  }, [index, itemW]);

  const live = useRef({ itemW, index, onChange, tabs });
  live.current = { itemW, index, onChange, tabs };

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 8 && Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderGrant: () => {
        startX.current = live.current.index * live.current.itemW;
        stretch.value = withSpring(1.1, TAB_SPRING);
      },
      onPanResponderMove: (_e, g) => {
        const iw = live.current.itemW;
        const nx = Math.min(iw * (live.current.tabs.length - 1), Math.max(0, startX.current + g.dx));
        x.value = nx;
        setHover(Math.round(nx / iw));
      },
      onPanResponderRelease: () => {
        const iw = live.current.itemW;
        const i = Math.round(x.value / iw);
        stretch.value = withSpring(1, TAB_SPRING);
        x.value = withSpring(i * iw, TAB_SPRING);
        setHover(null);
        live.current.onChange(live.current.tabs[i].key);
      },
      onPanResponderTerminate: () => {
        stretch.value = withSpring(1, TAB_SPRING);
        x.value = withSpring(live.current.index * live.current.itemW, TAB_SPRING);
        setHover(null);
      },
    }),
  ).current;

  const pill = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scaleX: stretch.value }, { scaleY: 1 + (stretch.value - 1) * 0.4 }],
  }));
  const shown = hover ?? index;

  return (
    <View
      style={[{ flexDirection: 'row', backgroundColor: C.field, borderRadius: 999, padding: pad }, style]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      {...pan.panHandlers}
    >
      {itemW > 0 && (
        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', top: pad, bottom: pad, left: pad, width: itemW, borderRadius: 999, backgroundColor: '#fff', borderWidth: 1, borderColor: '#E2D8F1' }, pill]}
        />
      )}
      {tabs.map((t, i) => {
        const active = shown === i;
        const color = active ? C.primary : C.muted;
        return (
          <Pressable key={t.key} onPress={() => onChange(t.key)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: small ? 8 : 10 }}>
            {t.icon && <Ionicons name={t.icon} size={small ? 16 : 17} color={color} />}
            <Text style={{ fontSize: small ? 13.5 : 14, fontWeight: '700', color }}>{t.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}