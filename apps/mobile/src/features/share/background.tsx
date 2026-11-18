import { Alert, Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSyncExternalStore } from 'react';

import { t, type Key } from '@/lib/i18n';

/** `name` is a translation key; translate it at render time. */
export type Preset = { name: Key; card: string; glow: string; page: string };

/** The colour backgrounds every share card offers. */
export const presets: Preset[] = [
  { name: 'share.bg.midnight', card: 'linear-gradient(160deg, #2B1F73, #120D33 60%, #0B0A12)', glow: 'rgba(120,90,255,0.45)', page: '#0B0A12' },
  { name: 'share.bg.emerald', card: 'linear-gradient(160deg, #0F6B4D, #08301F 60%, #06120D)', glow: 'rgba(40,200,130,0.4)', page: '#06120D' },
  { name: 'share.bg.sunset', card: 'linear-gradient(160deg, #A8325A, #4B1530 60%, #170710)', glow: 'rgba(255,110,120,0.38)', page: '#170710' },
  { name: 'share.bg.ocean', card: 'linear-gradient(160deg, #124E9C, #0A2250 60%, #060C1C)', glow: 'rgba(70,150,255,0.4)', page: '#060C1C' },
  { name: 'share.bg.amber', card: 'linear-gradient(160deg, #A8631A, #4A2A08 60%, #180D03)', glow: 'rgba(255,170,50,0.38)', page: '#180D03' },
  { name: 'share.bg.mono', card: 'linear-gradient(160deg, #2A2A2E, #141416 60%, #0A0A0B)', glow: 'rgba(255,255,255,0.12)', page: '#0A0A0B' },
];

type Choice = { preset: number; photo: string | null; usePhoto: boolean };

/**
 * One choice shared by every share card, so the background picked on a portfolio card is still
 * there on a stock or squad card. Held in memory for the session.
 */
let choice: Choice = { preset: 0, photo: null, usePhoto: false };
const listeners = new Set<() => void>();
const set = (next: Partial<Choice>) => {
  choice = { ...choice, ...next };
  listeners.forEach((l) => l());
};

export function useShareBackground() {
  const c = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => choice,
  );
  return {
    ...c,
    presetIndex: c.preset,
    preset: presets[c.preset]!,
    /** The photo, when one is chosen and in use. */
    photoUri: c.usePhoto ? c.photo : null,
    choosePreset: (index: number) => set({ preset: index, usePhoto: false }),
    /** Opens the photo library. Picking again replaces the photo. */
    async pickPhoto() {
      let Picker: typeof import('expo-image-picker');
      try {
        Picker = require('expo-image-picker');
      } catch {
        Alert.alert(t('share.updateNeeded'), t('share.updateNeededBody'));
        return;
      }
      try {
        const res = await Picker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsEditing: true,
          aspect: [4, 5],
          quality: 0.85,
        });
        const uri = res.canceled ? null : res.assets[0]?.uri;
        if (uri) set({ photo: uri, usePhoto: true });
      } catch (err) {
        console.warn('[share] could not open the photo library:', err);
        Alert.alert(t('share.photosFailed'), t('share.photosFailedBody'));
      }
    },
    /** Switches back to the photo picked earlier without opening the library. */
    reusePhoto: () => set({ usePhoto: true }),
  };
}

/** Fills the card behind its content: a colour gradient, or the chosen photo under a soft shade so text stays readable. */
export function CardBackground({ style }: { style?: StyleProp<ViewStyle> }) {
  const { preset, photoUri } = useShareBackground();
  if (!photoUri) return <View pointerEvents="none" style={[styles.fill, { backgroundImage: preset.card }, style]} />;
  return (
    <View pointerEvents="none" style={[styles.fill, style]}>
      <Image source={{ uri: photoUri }} resizeMode="cover" style={styles.fill} />
      <View style={[styles.fill, { backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0.38), rgba(0,0,0,0.12) 38%, rgba(0,0,0,0.66))' }]} />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 } });
