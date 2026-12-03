import { supabase } from '@/lib/supabase';
import { useEffect } from 'react';
import { AppState } from 'react-native';

// Tells the server "I am using the app" every minute while the app is open.
// Other users then see "Online now" (used the app in the last 5 minutes).
export function usePresence() {
  useEffect(() => {
    const ping = async () => {
      const { error } = await supabase.rpc('ping_active');
      if (error) console.log('Presence error:', error.message);
    };

    ping();
    let timer: ReturnType<typeof setInterval> | null = setInterval(ping, 60 * 1000);

    // Stop when the app goes to the background, start again when it comes back
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        ping();
        if (!timer) timer = setInterval(ping, 60 * 1000);
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    });

    return () => {
      if (timer) clearInterval(timer);
      sub.remove();
    };
  }, []);
}