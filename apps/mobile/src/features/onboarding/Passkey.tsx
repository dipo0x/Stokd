import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { colors, fonts, tracking } from '@/theme';

import { HEADER_HEIGHT } from './OnboardingHeader';
import { MemberCard } from './MemberCard';

type Props = {
  active: boolean;
  /** Creates the Base Account passkey, then advances. */
  onCreate: () => void;
  creating?: boolean;
  error?: string | null;
};

const perks = ['No seed phrase. Nothing to write down.', 'Only your face can move your stocks.'];

export function Passkey({ active, onCreate, creating, error }: Props) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 + HEADER_HEIGHT + 16, paddingBottom: insets.bottom + 6 }]}>
      <View style={styles.titleBlock}>
        <Text style={styles.title}>{'Lock it with\nyour face.'}</Text>
        <Text style={styles.body}>Sign in with just a glance. No password to remember.</Text>
      </View>

      <View style={styles.cardArea}>
        <MemberCard active={active} handle="dipo" />
      </View>

      <View style={styles.perks}>
        {perks.map((perk) => (
          <View key={perk} style={styles.perk}>
            <View style={styles.perkIcon}>
              <Icon name="check" size={14} color={colors.goldSoft} strokeWidth={2.6} />
            </View>
            <Text style={styles.perkText}>{perk}</Text>
          </View>
        ))}
      </View>

      <View style={styles.actions}>
        {error && <Text style={styles.error}>{error}</Text>}
        <PrimaryButton
          layout="center"
          label="Continue with passkey"
          onPress={onCreate}
          loading={creating}
          leading={<Icon name="faceId" color={colors.ink} />}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, gap: 16 },
  titleBlock: { gap: 12, paddingTop: 14 },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 40,
    lineHeight: 40 * 1.02,
    letterSpacing: tracking(-4.5, 40),
    color: colors.fg,
  },
  body: {
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 16 * 1.45,
    letterSpacing: tracking(-0.5, 16),
    color: colors.body,
  },
  cardArea: { flex: 1, minHeight: 260, justifyContent: 'center' },
  perks: { gap: 10 },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  perkIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  perkText: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    letterSpacing: tracking(-0.5, 15),
    color: colors.subtle,
  },
  actions: { gap: 14, paddingTop: 18, alignItems: 'center' },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.down,
    textAlign: 'center',
  },
});
