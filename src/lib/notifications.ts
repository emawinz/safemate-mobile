// lib/notifications.ts
// Push notifications: ask permission, get this phone's Expo push token,
// save it in Supabase (push_tokens), and remove it when logging out.
import { supabase } from '@/lib/supabase';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

// Show the notification even when the app is open
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let myToken: string | null = null; // this phone's token (kept for logout)

async function getPushToken(): Promise<string | null> {
  // Push only works on a real phone, not an emulator
  if (!Device.isDevice) {
    console.log('Push: use a real phone to get notifications.');
    return null;
  }

  // Android needs a channel (sound + pop up)
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'SafeMate Trip',
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#0F766E',
    });
  }

  // Ask permission (Android 13+ shows a popup the first time)
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    status = (await Notifications.requestPermissionsAsync()).status;
  }
  if (status !== 'granted') {
    console.log('Push: permission not given.');
    return null;
  }

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) {
    console.log('Push: missing EAS projectId in app.json.');
    return null;
  }

  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return data;
}

// Call in MainTabs. enabled = false for guests (no account, so no push)
export function usePushNotifications(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    (async () => {
      try {
        const token = await getPushToken();
        if (!token) return;
        myToken = token;
        const { error } = await supabase.rpc('save_push_token', { p_token: token, p_platform: Platform.OS });
        if (error) console.log('Push: could not save token', error.message);
      } catch (e) {
        console.log('Push setup error:', e);
      }
    })();
  }, [enabled]);
}

// Call this BEFORE supabase.auth.signOut(), so this phone stops getting
// notifications for the account that logged out
export async function unregisterPush() {
  try {
    if (myToken) await supabase.rpc('remove_push_token', { p_token: myToken });
  } catch (e) {
    console.log('Push remove error:', e);
  }
  myToken = null;
}