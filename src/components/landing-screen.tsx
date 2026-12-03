import { Ionicons } from '@expo/vector-icons';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Btn, C, Cloud, Mountains, Orbit, PopIn, Sky, T } from '@/lib/ui';

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; label: string; bg: string; color: string }[] = [
  { icon: 'shield-checkmark-outline', label: 'Verified', bg: C.successSoft, color: '#15803D' },
  { icon: 'compass-outline', label: 'Match by vibe', bg: C.accentSoft, color: '#5B21B6' },
  { icon: 'location-outline', label: 'Safe meetups', bg: C.skySoft, color: C.skyText },
];

type Props = {
  onGetStarted: () => void;
  onLogin: () => void;
  onGuest: () => void;
};

export default function LandingScreen({ onGetStarted, onLogin, onGuest }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <Sky style={{ flex: 1 }}>
      <Cloud top={insets.top + 20} size={56} />
      <Cloud top={insets.top + 240} size={40} delay={7000} />

      {/* Top: orbiting logo */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 10 }}>
        <Orbit size={210} />
      </View>

      <Mountains />

      {/* Bottom white panel */}
      <View style={{ backgroundColor: '#fff', borderTopLeftRadius: 36, borderTopRightRadius: 36, marginTop: -1, padding: 24, paddingBottom: insets.bottom + 18 }}>
        <PopIn>
          <T size={30} bold style={{ lineHeight: 36 }}>Travel solo,{'\n'}never alone</T>
          <T color={C.muted} style={{ marginTop: 8, lineHeight: 21 }}>
            Find safe, verified travel buddies who share your vibe.
          </T>
        </PopIn>

        <PopIn delay={120} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
          {FEATURES.map((f) => (
            <View key={f.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: f.bg, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 999 }}>
              <Ionicons name={f.icon} size={15} color={f.color} />
              <T size={12} bold color={f.color}>{f.label}</T>
            </View>
          ))}
        </PopIn>

        <PopIn delay={240} style={{ marginTop: 22, gap: 10 }}>
          <Btn title="Get started" onPress={onGetStarted} />
          <Btn title="I already have an account" variant="outline" onPress={onLogin} />
          <Pressable onPress={onGuest} hitSlop={8} style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 8 }}>
            <T size={14} bold color={C.muted}>Explore as guest</T>
            <Ionicons name="arrow-forward" size={16} color={C.muted} />
          </Pressable>
        </PopIn>
      </View>
    </Sky>
  );
}