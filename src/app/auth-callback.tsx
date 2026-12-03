// app/auth-callback.tsx
// Google sends the user back here: safematemobile://auth-callback?code=...
// We swap the code for a login session, then go back to the start of the app.
// The main layout then sees the session and opens Verification (or Home if already verified).
import { supabase } from '@/lib/supabase';
import { Loader } from '@/lib/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

export default function AuthCallback() {
  const { code, error_description } = useLocalSearchParams<{ code?: string; error_description?: string }>();

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        // The login screen may have finished the login already; only swap the code if not
        if (!data.session && code && !error_description) {
          const { error } = await supabase.auth.exchangeCodeForSession(String(code));
          if (error) console.log('Google code exchange error:', error.message);
        }
      } catch (e) {
        console.log('Auth callback error:', e);
      } finally {
        router.replace('/');
      }
    })();
  }, [code, error_description]);

  return <Loader text="Signing you in..." />;
}