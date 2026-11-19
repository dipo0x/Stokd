import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

type Props = {
  title: string;
  icon: IconName;
  from: string;
  to: string;
  headline: string;
  body: string;
  /** Storage key for the "tell me when it's live" choice. */
  storageKey: string;
};

/**
 * Honest placeholder for an on-ramp that isn't connected yet: says so plainly, points at the one
 * that works, and remembers whether the person wants to hear when this one goes live.
 */
export function NotifyMe({ title, icon, from, to, headline, body, storageKey }: Props) {
  const t = useT();
  const [wanted, setWanted] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(storageKey)
      .then((v) => setWanted(v === '1'))
      .catch(() => {});
  }, [storageKey]);

  const toggle = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const next = !wanted;
    setWanted(next);
    AsyncStorage.setItem(storageKey, next ? '1' : '0').catch(() => {});
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title={title} />
      <View style={styles.body}>
        <View style={[styles.hero, { backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }]}>
          <View style={styles.iconWrap}>
            <Icon name={icon} size={36} color="#FFFFFF" strokeWidth={1.8} />
          </View>
          <Text style={styles.headline}>{headline}</Text>
          <Text style={styles.text}>{body}</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: wanted }}
          onPress={toggle}
          style={({ pressed }) => [styles.notify, wanted && styles.notifyOn, pressed && { opacity: 0.88 }]}
        >
          <Icon name={wanted ? 'check' : 'bell'} size={18} color={wanted ? colors.ink : colors.fg} />
          <Text style={[styles.notifyText, wanted && { color: colors.ink }]}>{wanted ? t('money.notify.on') : t('money.notify.off')}</Text>
        </Pressable>

        <Pressable accessibilityRole="button" onPress={() => router.replace('/add-money/receive')} style={styles.alt}>
          <Text style={styles.altText}>{t('money.notify.usdcNow')}</Text>
          <Icon name="chevronRight" size={18} color="#9B8CFF" />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B0A12' },
  body: { padding: 20, gap: 14 },
  hero: { padding: 24, gap: 10, alignItems: 'flex-start', borderRadius: 30 },
  iconWrap: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.2)' },
  headline: { marginTop: 8, fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-3, 26), color: '#FFFFFF' },
  text: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 15 * 1.45, color: 'rgba(255,255,255,0.88)' },
  notify: {
    height: 56,
    borderRadius: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  notifyOn: { backgroundColor: '#6EE7B7', borderColor: '#6EE7B7' },
  notifyText: { fontFamily: fonts.bold, fontSize: 16, color: colors.fg },
  alt: { padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  altText: { fontFamily: fonts.bold, fontSize: 15, color: '#9B8CFF' },
});
