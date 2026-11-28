import * as Clipboard from 'expo-clipboard';
import { useStockNames } from '@/lib/stockNames';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Linking, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { ScreenHeader } from '@/components/ScreenHeader';
import { dollars } from '@/features/home/numbers';
import { tickerOf, timeLeft } from '@/features/home/format';
import { useQuery } from '@/lib/cache';
import { useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

/** After creating a squad: the card friends see, a link, and quick ways to send it. */
export function InviteSquad() {
  useStockNames();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const squad = useQuery(queries.squad(String(id))).data?.squad ?? null;
  const [copied, setCopied] = useState(false);
  const link = `https://stokdapp.xyz/s/${squad?.code ?? id}`;
  const left = squad?.seatsLeft ?? 0;
  const message = squad
    ? t(left === 1 ? 'squads.invite.message.one' : 'squads.invite.message.other', { ticker: tickerOf(squad), n: left, link })
    : link;

  const copy = async () => {
    await Clipboard.setStringAsync(link);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  const channels: { icon: IconName; label: string; onPress: () => void }[] = [
    { icon: 'share', label: 'WhatsApp', onPress: () => Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`) },
    { icon: 'arrowUp', label: 'Telegram', onPress: () => Linking.openURL(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(message)}`) },
    { icon: 'close', label: 'X', onPress: () => Linking.openURL(`https://twitter.com/intent/tweet?text=${encodeURIComponent(message)}`) },
    { icon: 'share', label: t('squads.invite.more'), onPress: () => Share.share({ message }) },
  ];

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.tint} />
      <ScreenHeader title={t('squads.invite.title')} close />
      <View style={styles.body}>
        <View style={styles.card}>
          <Text style={styles.brand}>stokd</Text>
          <Text style={styles.big}>{t(left === 1 ? 'squads.invite.left.one' : 'squads.invite.left.other', { n: left })}</Text>
          <Text style={styles.sub}>
            {squad ? t('squads.invite.sub', { ticker: tickerOf(squad), price: dollars(squad.seatPrice) }) : ' '}
          </Text>
          {squad && (
            <View style={styles.cardFoot}>
              <Text style={styles.sub}>{t('squads.invite.seats', { taken: squad.seatsTaken, seats: squad.seats })}</Text>
              <View style={styles.time}>
                <Icon name="clock" size={13} color={colors.mute} strokeWidth={2} />
                <Text style={styles.sub}>{timeLeft(squad.deadline)}</Text>
              </View>
            </View>
          )}
        </View>
        <Text style={styles.hint}>{t('squads.invite.hint')}</Text>
        <Pressable onPress={copy} style={styles.link}>
          <Text style={styles.linkText} numberOfLines={1}>{link.replace('https://', '')}</Text>
          <View style={styles.copy}>
            <Icon name={copied ? 'check' : 'copy'} size={15} color={colors.goldSoft} strokeWidth={2} />
            <Text style={styles.copyText}>{copied ? t('squads.invite.copied') : t('squads.invite.copy')}</Text>
          </View>
        </Pressable>
        <View style={styles.channels}>
          {channels.map((c) => (
            <Pressable key={c.label} onPress={c.onPress} style={styles.channel}>
              <View style={styles.channelIcon}>
                <Icon name={c.icon} size={20} color={colors.fg} strokeWidth={1.9} />
              </View>
              <Text style={styles.channelLabel}>{c.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <PrimaryButton label={t('squads.done')} layout="center" onPress={() => router.replace('/squads')} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { display: 'none' },
  body: { flex: 1, padding: 20 },
  card: { padding: 20, borderRadius: 28, backgroundColor: colors.card },
  brand: { fontFamily: fonts.extrabold, fontSize: 16, color: colors.goldSoft },
  big: { marginTop: 18, fontFamily: fonts.extrabold, fontSize: 44, letterSpacing: tracking(-5, 44), color: colors.fg },
  sub: { marginTop: 4, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  cardFoot: { marginTop: 14, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  time: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  hint: { marginVertical: 14, textAlign: 'center', fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  link: { height: 52, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderRadius: 20, backgroundColor: colors.card },
  linkText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  copyText: { fontFamily: fonts.bold, fontSize: 14, color: colors.goldSoft },
  channels: { marginTop: 18, flexDirection: 'row', justifyContent: 'space-around' },
  channel: { alignItems: 'center', gap: 8 },
  channelIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  channelLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  footer: { paddingHorizontal: 20 },
});
