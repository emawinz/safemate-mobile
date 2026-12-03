import { supabase } from '@/lib/supabase';
import * as Location from 'expo-location';

// Get the phone's current position and area name
export async function getCurrentArea() {
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  let area = 'Current location';
  try {
    const [place] = await Location.reverseGeocodeAsync({
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
    });
    area = place?.district || place?.city || place?.subregion || place?.region || area;
  } catch {
    // keep default name
  }
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude, area };
}

// Save my latest location (private, used for finding nearby travellers)
export async function saveMyLocation(latitude: number, longitude: number, area: string) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  const { error } = await supabase.from('user_locations').upsert({
    user_id: user.id,
    latitude,
    longitude,
    area_name: area,
    updated_at: new Date().toISOString(),
  });
  if (error) console.log('Save location error:', error.message);
}