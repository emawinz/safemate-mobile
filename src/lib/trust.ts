// Trust level shown to users, based on the 0-100 trust score
export function trustLevel(score: number) {
  if (score >= 70) return { label: 'High trust', color: '#166534', bg: '#DCFCE7' };
  if (score >= 40) return { label: 'Medium trust', color: '#92400E', bg: '#FEF3C7' };
  return { label: 'Low trust', color: '#991B1B', bg: '#FEE2E2' };
}

// How users can improve their score (shown on the profile page)
export const TRUST_TIPS = [
  { icon: 'shield-checkmark-outline', text: 'Verify your identity', points: '+40' },
  { icon: 'document-text-outline', text: 'Complete your profile details', points: '+10' },
  { icon: 'image-outline', text: 'Add a profile photo', points: '+10' },
  { icon: 'create-outline', text: 'Write a short bio', points: '+5' },
  { icon: 'star-outline', text: 'Get good ratings from travel buddies', points: 'up to +35' },
  { icon: 'warning-outline', text: 'Breaking community guidelines reduces your score', points: '−15 / −30' },
] as const;