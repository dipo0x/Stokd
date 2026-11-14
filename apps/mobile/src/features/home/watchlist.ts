import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'stokd.watchlist';

/** Stock addresses the user starred. Kept on the device; it isn't account data. */
export async function loadWatchlist(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export async function saveWatchlist(addresses: string[]) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(addresses));
  } catch {
    // The star just won't survive a relaunch.
  }
}
