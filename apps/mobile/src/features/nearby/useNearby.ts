import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';

import { fetchNearby, hideNearby, shareNearby, type NearbyPerson } from '@/lib/api';
import { t } from '@/lib/i18n';

const KEY = 'nearby:visible';
const REFRESH_MS = 60_000;

export type NearbyState = {
  people: NearbyPerson[];
  loading: boolean;
  visible: boolean;
  setVisible: (next: boolean) => void;
  /** 'denied' means the person said no in iOS settings; 'unknown' until we've asked. */
  permission: 'unknown' | 'granted' | 'denied';
  askPermission: () => Promise<void>;
  error: string | null;
};

/**
 * Where you are, who is around, and whether you are listed. Your position is only sent when you
 * switch "visible" on, and the server keeps a coarse grid cell, never the exact spot.
 */
export function useNearby(): NearbyState {
  const [people, setPeople] = useState<NearbyPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [visible, setVisibleState] = useState(false);
  const [permission, setPermission] = useState<NearbyState['permission']>('unknown');
  const [error, setError] = useState<string | null>(null);
  const visibleRef = useRef(false);

  const position = useCallback(async () => {
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return p.coords;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { coords } = { coords: await position() };
      if (visibleRef.current) await shareNearby(coords.latitude, coords.longitude);
      setPeople(await fetchNearby(coords.latitude, coords.longitude));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('nearby.checkFailed'));
    } finally {
      setLoading(false);
    }
  }, [position]);

  const askPermission = useCallback(async () => {
    const res = await Location.requestForegroundPermissionsAsync();
    setPermission(res.granted ? 'granted' : 'denied');
    if (res.granted) {
      setLoading(true);
      await refresh();
    }
  }, [refresh]);

  // Start: read the saved switch and the current permission, then load.
  useEffect(() => {
    let live = true;
    (async () => {
      const [saved, perm] = await Promise.all([AsyncStorage.getItem(KEY).catch(() => null), Location.getForegroundPermissionsAsync()]);
      if (!live) return;
      visibleRef.current = saved === '1' && perm.granted;
      setVisibleState(visibleRef.current);
      setPermission(perm.granted ? 'granted' : perm.canAskAgain ? 'unknown' : 'denied');
      if (perm.granted) await refresh();
      else setLoading(false);
    })();
    return () => {
      live = false;
    };
  }, [refresh]);

  // Keep the list (and your own spot, if visible) fresh while the screen is open.
  useEffect(() => {
    if (permission !== 'granted') return;
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [permission, refresh]);

  const setVisible = useCallback(
    async (next: boolean) => {
      setError(null);
      if (next) {
        const res = await Location.requestForegroundPermissionsAsync();
        setPermission(res.granted ? 'granted' : 'denied');
        if (!res.granted) return;
      }
      visibleRef.current = next;
      setVisibleState(next);
      AsyncStorage.setItem(KEY, next ? '1' : '0').catch(() => {});
      try {
        if (next) {
          const c = await position();
          await shareNearby(c.latitude, c.longitude);
          setPeople(await fetchNearby(c.latitude, c.longitude));
        } else {
          await hideNearby();
        }
      } catch (e) {
        visibleRef.current = !next;
        setVisibleState(!next);
        setError(e instanceof Error ? e.message : t('nearby.updateFailed'));
      }
    },
    [position],
  );

  return { people, loading, visible, setVisible, permission, askPermission, error };
}
