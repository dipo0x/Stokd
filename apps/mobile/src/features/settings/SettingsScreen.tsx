import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassPill } from '@/components/GlassPill';
import { Icon, type IconName } from '@/components/Icon';
import { LogoMark } from '@/components/LogoMark';
import { OptionSheet } from '@/components/OptionSheet';
import { dollars } from '@/features/home/numbers';
import { requestAccountDeletion } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { countryByCode, flagOf } from '@/lib/countries';
import { CURRENCIES, localMoneyUnits, setCurrency, useCurrency } from '@/lib/currency';
import { setViewNetwork, useCash } from '@/lib/network';
import { queries } from '@/lib/queries';
import { signOut } from '@/lib/wallet';
import { colors, fonts, tracking, vivid } from '@/theme';

import { CurrencyPicker } from './CurrencyPicker';
import { RecoveryPhrase } from './RecoveryPhrase';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const PREFS_KEY = 'stokd.prefs';

type Prefs = { squadAlerts: boolean; boostAlerts: boolean };

// Tile colours: saturated, one per row, white glyph on top.
const tint = {
  green: '#34C77B',
  orange: '#F5A04A',
  purple: '#C05CF0',
  indigo: '#7C86F5',
  teal: '#3DBFC0',
  blue: '#3B8EF0',
} as const;

function Tile({ icon, color }: { icon: IconName; color: string }) {
  return (
    <View style={[styles.tile, { backgroundColor: color }]}>
      <View style={styles.tileSheen} />
      <Icon name={icon} size={20} color="#FFFFFF" strokeWidth={2.1} />
    </View>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <Text style={styles.groupTitle}>{title}</Text>
      <View style={styles.group}>{children}</View>
    </>
  );
}

function Row({
  icon,
  color,
  title,
  note,
  value,
  onPress,
  right,
  last,
}: {
  icon: IconName;
  color: string;
  title: string;
  note?: string;
  value?: string;
  onPress?: () => void;
  right?: ReactNode;
  last?: boolean;
}) {
  const body = (
    <View style={styles.row}>
      <Tile icon={icon} color={color} />
      <View style={[styles.rowBody, !last && styles.rowRule]}>
        <View style={styles.rowText}>
          <Text style={styles.rowTitle}>{title}</Text>
          {note ? <Text style={styles.rowNote}>{note}</Text> : null}
        </View>
        {value ? <Text style={styles.rowValue}>{value}</Text> : null}
        {right ?? (onPress ? <Icon name="chevronRight" size={18} color={colors.dim} strokeWidth={2.2} /> : null)}
      </View>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        Haptics.selectionAsync();
        onPress();
      }}
      style={({ pressed }) => pressed && styles.rowPressed}
    >
      {body}
    </Pressable>
  );
}

const TRACK = { true: tint.green, false: 'rgba(255,255,255,0.14)' };

export function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const user = useQuery(queries.me()).data ?? null;
  const { network, cash } = useCash();
  const portfolio = useQuery(user?.handle ? queries.portfolio(user.handle) : null);
  const cashUnits = cash !== null ? cash.toString() : null;
  // Stock is only held on mainnet; the testnet view shows faucet cash alone.
  const stockUnits = network === 'testnet' ? '0' : (portfolio.data?.performance?.value ?? null);
  const [prefs, setPrefs] = useState<Prefs>({ squadAlerts: true, boostAlerts: true });
  const [copied, setCopied] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [showPhrase, setShowPhrase] = useState(false);
  const currency = useCurrency();
  const activeCurrency = CURRENCIES.find((c) => c.code === currency);

  useEffect(() => {
    AsyncStorage.getItem(PREFS_KEY)
      .then((raw) => raw && setPrefs((prev) => ({ ...prev, ...(JSON.parse(raw) as Partial<Prefs>) })))
      .catch(() => {});
  }, []);

  const setPref = (key: keyof Prefs, value: boolean) => {
    Haptics.selectionAsync();
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const copy = async () => {
    if (!user) return;
    await Clipboard.setStringAsync(user.address);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const leave = () =>
    Alert.alert(
      'Sign out?',
      'Your wallet is removed from this phone. To sign back in you need your email and your 12-word recovery phrase. If you haven’t saved it, back it up first.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Sign out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            router.dismissAll();
            router.replace('/');
          },
        },
      ],
    );

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'We’ll email you to confirm. Nothing is deleted until you reply, and your wallet and anything in it stay yours.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Email me',
          onPress: async () => {
            try {
              const res = await requestAccountDeletion();
              Alert.alert('Check your email', `We sent a note to ${res.to}. Your account is untouched.`);
            } catch (err) {
              Alert.alert('Couldn’t send it', err instanceof Error ? err.message : 'Check your connection and try again.');
            }
          },
        },
      ],
    );

  // The installed build's own version and build number, not the number written in app.json.
  const appVersion = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
  const build = Application.nativeBuildVersion;
  const version = build && build !== appVersion ? `${appVersion} (${build})` : appVersion;

  const walletLine =
    cashUnits === null
      ? 'Loading balance…'
      : [`${dollars(cashUnits)} cash`, stockUnits !== null ? `${dollars(stockUnits)} in stocks` : null].filter(Boolean).join('  ·  ');

  const country = user?.country ? [flagOf(user.country), countryByCode(user.country)?.name].filter(Boolean).join(' ') : '';

  return (
    <View style={styles.root}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <View style={styles.headerSide} />
        <Text style={styles.title}>Settings</Text>
        <View style={[styles.headerSide, { alignItems: 'flex-end' }]}>
          <GlassPill label="Done" onPress={() => router.back()} />
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        <View style={styles.wallet}>
          <View style={styles.walletIcon}>
            <Icon name="faceId" size={28} color={vivid.violet} strokeWidth={1.9} />
          </View>
          <View style={styles.walletText}>
            <Text style={styles.walletLabel}>ACTIVE WALLET</Text>
            <Text style={styles.walletAddress}>{user ? short(user.address) : '…'}</Text>
            <Text style={styles.walletNote} numberOfLines={1}>
              {walletLine}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Copy address" onPress={copy} hitSlop={12} style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <Icon name={copied ? 'check' : 'copy'} size={22} color={copied ? colors.up : colors.subtle} strokeWidth={1.9} />
          </Pressable>
        </View>

        <Group title="FUNDS">
          <Row
            icon="dollar"
            color={tint.green}
            title="USDC balance"
            note="Add money by bank, card or USDC"
            value={cashUnits !== null ? `${dollars(cashUnits)}${currency !== 'USD' ? ` · ${localMoneyUnits(cashUnits)}` : ''}` : undefined}
            onPress={() => router.push('/add-money')}
          />
          <Row icon="gift" color={tint.purple} title="Fund someone" note="Set USDC aside for a person to invest, with your rules" onPress={() => router.push('/sponsor/new')} />
          <Row icon="arrowUp" color={tint.orange} title="Withdraw" note="Opens once cash-out is connected" value="Soon" last />
        </Group>

        <Group title="IDENTITY">
          <Row
            icon="at"
            color={tint.purple}
            title={user?.handle ? `@${user.handle}` : 'Your handle'}
            note={[country, 'View your public portfolio'].filter(Boolean).join('  ·  ')}
            onPress={user?.handle ? () => router.push({ pathname: '/u/[handle]', params: { handle: user.handle! } }) : undefined}
            last
          />
        </Group>

        <Group title="PREFERENCES">
          <Row
            icon="coins"
            color={tint.green}
            title="Currency"
            note="Balances and profit"
            value={`${flagOf(activeCurrency?.country)} ${currency}`}
            onPress={() => setCurrencyOpen(true)}
          />
          <Row
            icon="users"
            color={tint.purple}
            title="Squad alerts"
            note="When a squad is one seat from filling"
            right={<Switch value={prefs.squadAlerts} onValueChange={(v) => setPref('squadAlerts', v)} trackColor={TRACK} />}
          />
          <Row
            icon="bell"
            color={tint.green}
            title="Boost alerts"
            note="When your bonus unlocks"
            right={<Switch value={prefs.boostAlerts} onValueChange={(v) => setPref('boostAlerts', v)} trackColor={TRACK} />}
          />
          <Row
            icon="globe"
            color={tint.purple}
            title="Network"
            note={network === 'testnet' ? 'Test money, no real value' : 'Real money on Base'}
            value={network === 'testnet' ? 'Base Sepolia' : 'Base'}
            onPress={() => setNetworkOpen(true)}
            last
          />
        </Group>

        <Group title="SECURITY">
          <Row icon="key" color={tint.indigo} title="Recovery phrase" note="The 12 words that restore your wallet on a new phone" onPress={() => setShowPhrase(true)} />
          <Row icon="shield" color={tint.orange} title="No custody" note="Stokd never holds your money or your stock" last />
        </Group>

        <Pressable accessibilityRole="button" onPress={leave} style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.8 }]}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
        <Text accessibilityRole="button" onPress={confirmDelete} style={styles.delete}>
          Delete account
        </Text>

        <View style={styles.footer}>
          <LogoMark size={36} />
          <Text style={styles.version}>Stokd {version ? `v${version}` : ''}</Text>
          <Text style={styles.tagline}>Real stocks, on Base.</Text>
        </View>
      </ScrollView>

      <RecoveryPhrase visible={showPhrase} onClose={() => setShowPhrase(false)} />

      <OptionSheet
        visible={networkOpen}
        title="Network"
        options={[
          { id: 'mainnet', label: 'Base · real money' },
          { id: 'testnet', label: 'Base Sepolia · test money' },
        ]}
        selected={network}
        onSelect={(id) => setViewNetwork(id === 'testnet' ? 'testnet' : 'mainnet')}
        onClose={() => setNetworkOpen(false)}
      />

      <CurrencyPicker
        visible={currencyOpen}
        selected={currency}
        onClose={() => setCurrencyOpen(false)}
        onSelect={(c) => {
          Haptics.selectionAsync();
          setCurrency(c.code);
          setCurrencyOpen(false);
        }}
      />
    </View>
  );
}

const RULE = 'rgba(255,255,255,0.08)';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  grabber: { alignSelf: 'center', marginTop: 8, width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerSide: { width: 84 },
  title: { fontFamily: fonts.bold, fontSize: 19, letterSpacing: tracking(-2, 19), color: colors.fg },

  wallet: {
    marginHorizontal: 20,
    paddingVertical: 16,
    paddingLeft: 16,
    paddingRight: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 26,
    backgroundColor: colors.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  walletIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(139,124,255,0.16)' },
  walletText: { flex: 1, gap: 2 },
  walletLabel: { fontFamily: fonts.bold, fontSize: 11.5, letterSpacing: tracking(12, 11.5), color: colors.mute },
  walletAddress: { fontFamily: fonts.extrabold, fontSize: 21, letterSpacing: tracking(-1.5, 21), color: colors.fg },
  walletNote: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.body },

  groupTitle: { marginHorizontal: 28, marginTop: 26, marginBottom: 8, fontFamily: fonts.bold, fontSize: 12, letterSpacing: tracking(14, 12), color: colors.mute },
  group: { marginHorizontal: 20, borderRadius: 24, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  row: { paddingLeft: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowPressed: { backgroundColor: 'rgba(255,255,255,0.04)' },
  // The rule starts after the tile, so the icons read as one column.
  rowBody: { flex: 1, minHeight: 68, paddingVertical: 12, paddingRight: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: RULE },
  tile: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tileSheen: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.22), rgba(255,255,255,0) 60%)' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  rowNote: { fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 13.5 * 1.3, color: colors.mute },
  rowValue: { fontFamily: fonts.semibold, fontSize: 15, color: colors.subtle },

  signOut: { marginHorizontal: 20, marginTop: 30, height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,77,79,0.14)' },
  signOutText: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1, 17), color: '#FF6B6B' },
  delete: { marginTop: 18, textAlign: 'center', fontFamily: fonts.semibold, fontSize: 15, color: '#FF6B6B' },

  footer: { marginTop: 28, alignItems: 'center', gap: 6 },
  version: { marginTop: 6, fontFamily: fonts.semibold, fontSize: 13.5, color: colors.mute },
  tagline: { fontFamily: fonts.medium, fontSize: 13, color: colors.dim },
});
