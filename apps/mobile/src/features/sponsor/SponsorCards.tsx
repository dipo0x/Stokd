import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { dollars } from '@/features/home/numbers';
import type { AllowanceView } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { colors, fonts } from '@/theme';

import { nameOf, toInvestNow, useAllowances } from './allowance';

/**
 * Home cards for sponsored squads: what someone set aside for you to invest this week, and the people
 * you fund with how many buys wait on you. Renders nothing while there are no open grants.
 */
export function SponsorCards() {
  const t = useT();
  const { received, sponsored } = useAllowances();
  if (received.length === 0 && sponsored.length === 0) return null;
  return (
    <View style={styles.wrap}>
      {received.map((g) => (
        <Card
          key={g.grantId}
          grant={g}
          who={g.sponsor}
          title={t('sponsor.card.from', { name: nameOf(g.sponsor) })}
          note={t('sponsor.card.toInvest', { amount: dollars(toInvestNow(g)) })}
        />
      ))}
      {sponsored.map((g) => (
        <Card
          key={g.grantId}
          grant={g}
          who={g.member}
          title={t('sponsor.card.youFund', { name: nameOf(g.member) })}
          note={
            g.pendingRequests === 0
              ? t('sponsor.card.noRequests', { amount: dollars(g.balance) })
              : t(g.pendingRequests === 1 ? 'sponsor.card.requests.one' : 'sponsor.card.requests.other', { n: g.pendingRequests })
          }
          attention={g.pendingRequests > 0}
        />
      ))}
    </View>
  );
}

function Card({ grant, who, title, note, attention }: { grant: AllowanceView; who: AllowanceView['sponsor']; title: string; note: string; attention?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        Haptics.selectionAsync();
        router.push({ pathname: '/sponsor/[grantId]', params: { grantId: grant.grantId } });
      }}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.8 }]}
    >
      <Person avatar={who.avatar} size={36} />
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[styles.note, attention && { color: colors.goldSoft }]} numberOfLines={1}>
          {note}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={colors.dim} strokeWidth={2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: 20, marginTop: 18, gap: 8 },
  card: {
    minHeight: 60,
    paddingLeft: 10,
    paddingRight: 14,
    paddingVertical: 10,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  text: { flex: 1, gap: 1 },
  title: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  note: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute, fontVariant: ['tabular-nums'] },
});
