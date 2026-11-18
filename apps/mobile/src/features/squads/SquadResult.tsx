import { router, useLocalSearchParams } from 'expo-router';
import { useStockNames } from '@/lib/stockNames';
import { Alert, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Person } from '@/features/avatars/Person';
import { shortAddress, tickerOf } from '@/features/home/format';
import { dollars, formatShares } from '@/features/home/numbers';
import { useQuery } from '@/lib/cache';
import { t as tr, useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

function useSquad() {
  useStockNames();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(queries.squad(String(id)));
  return { data: q.data ?? null, error: !!q.error };
}

function Shell({ icon, title, body, children, footer, tint }: { icon: IconName; title: string; body: string; children?: React.ReactNode; footer: React.ReactNode; tint: string }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={[styles.tint, { backgroundImage: `linear-gradient(180deg, ${tint}, rgba(0,0,0,0))` }]} />
      <View style={[styles.top, { paddingTop: insets.top + 90 }]}>
        <View style={styles.badge}>
          <Icon name={icon} size={30} color={colors.ink} strokeWidth={2.2} />
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>{body}</Text>
        {children}
      </View>
      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>
    </View>
  );
}

/** The squad hit its last seat and bought. */
export function SquadFilled() {
  const t = useT();
  const { data } = useSquad();
  if (!data) return <Shell icon="check" title={t('squads.result.filledTitle')} body=" " tint="rgba(184,150,80,0.3)" footer={null} />;
  const { squad, members } = data;
  const ticker = tickerOf(squad);
  const bought = members.reduce((sum, m) => sum + BigInt(m.shares ?? '0'), 0n);
  return (
    <Shell
      icon="check"
      tint="rgba(184,150,80,0.3)"
      title={t('squads.result.filledTitle')}
      body={t('squads.result.filledBody', { n: members.length, name: squad.stock.name ?? `${ticker}c` })}
      footer={
        <>
          <PrimaryButton
            label={t('squads.result.shareProof')}
            layout="center"
            leading={<Icon name="share" size={20} color={colors.ink} strokeWidth={1.9} />}
            onPress={() => Share.share({ message: t('squads.result.shareMessage', { name: squad.stock.name ?? ticker }) })}
          />
          <PrimaryButton
            label={t('squads.result.makeWeekly')}
            layout="center"
            leading={<Icon name="undo" size={20} color={colors.ink} strokeWidth={1.9} />}
            // TODO(api): turn this squad into a weekly one (see Weekly squad).
            onPress={() => Alert.alert(tr('squads.result.comingSoon'), tr('squads.result.weeklySoon'))}
          />
        </>
      }
    >
      <View style={styles.card}>
        <Text style={styles.brand}>stokd</Text>
        <Text style={styles.proof}>{t('squads.result.proof', { name: squad.stock.name?.split(' ')[0] ?? ticker })}</Text>
        <View style={styles.cardFoot}>
          <View style={styles.faces}>
            {members.slice(0, 5).map((m, i) => (
              <View key={m.address} style={i > 0 && { marginLeft: -10 }}>
                <Person avatar={m.avatar} size={30} />
              </View>
            ))}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.shares}>{formatShares(bought.toString(), squad.stock.decimals)} {ticker}c</Text>
            <Text style={styles.cardSub}>{t('squads.nOfM', { n: members.length, m: squad.seats })}</Text>
          </View>
        </View>
      </View>
    </Shell>
  );
}

/** The timer ran out before the squad filled, so every seat was refunded. */
export function SquadRefunded() {
  const t = useT();
  const { data } = useSquad();
  if (!data) return <Shell icon="undo" title={t('squads.result.refundedTitle')} body=" " tint="rgba(150,120,90,0.3)" footer={null} />;
  const { squad, members } = data;
  const ticker = tickerOf(squad);
  const mine = members[0];
  return (
    <Shell
      icon="undo"
      tint="rgba(150,120,90,0.3)"
      title={t('squads.result.back', { amount: dollars(squad.seatPrice).replace(/\.00$/, '') })}
      body={t('squads.result.refundedBody', { ticker, taken: squad.seatsTaken, seats: squad.seats })}
      footer={
        <>
          <PrimaryButton
            label={t('squads.result.reopen')}
            layout="center"
            // TODO(api): create a fresh squad with the same settings.
            onPress={() => router.push('/squad/new')}
          />
          <PrimaryButton label={t('squads.result.browse')} layout="center" onPress={() => router.replace('/squads')} />
        </>
      }
    >
      <View style={styles.rows}>
        <Row label={t('squads.detail.refunded')} value={`${dollars(squad.seatPrice)} USDC`} />
        {mine && <Row label={t('squads.result.to')} value={shortAddress(mine.payer)} last />}
      </View>
    </Shell>
  );
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[styles.row, !last && styles.rule]}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  tint: { position: 'absolute', top: 0, left: 0, right: 0, height: 420 },
  top: { flex: 1, paddingHorizontal: 20, alignItems: 'center' },
  badge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pill },
  title: { marginTop: 18, textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 36, letterSpacing: tracking(-4, 36), color: colors.fg },
  body: { marginTop: 10, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.mute },
  card: { alignSelf: 'stretch', marginTop: 26, padding: 20, borderRadius: 28, backgroundColor: colors.card },
  brand: { fontFamily: fonts.extrabold, fontSize: 15, color: colors.goldSoft },
  proof: { marginTop: 14, fontFamily: fonts.extrabold, fontSize: 40, letterSpacing: tracking(-5, 40), color: colors.fg },
  cardFoot: { marginTop: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  faces: { flexDirection: 'row' },
  shares: { fontFamily: fonts.bold, fontSize: 17, color: colors.fg },
  cardSub: { marginTop: 2, fontFamily: fonts.medium, fontSize: 12, color: colors.mute },
  rows: { alignSelf: 'stretch', marginTop: 24, paddingHorizontal: 18, borderRadius: 22, backgroundColor: colors.card },
  row: { height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  rowLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute },
  rowValue: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg },
  footer: { paddingHorizontal: 20, gap: 10 },
});
