import AsyncStorage from '@react-native-async-storage/async-storage';

import type { PublicUser } from '@/lib/api';

const KEY = 'stokd.recentSearches';
const MAX = 8;

export async function loadRecent(): Promise<PublicUser[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as PublicUser[]) : [];
  } catch {
    return [];
  }
}

export async function rememberSearch(user: PublicUser) {
  try {
    const next = [user, ...(await loadRecent()).filter((u) => u.address !== user.address)].slice(0, MAX);
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // History is a convenience; losing it is fine.
  }
}

export async function clearRecent() {
  try {
    await AsyncStorage.setItem(KEY, '[]');
  } catch {
    // Same.
  }
}
