import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import * as Clipboard from 'expo-clipboard';
import Constants from 'expo-constants';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/Icon';
import { dollars } from '@/features/home/numbers';
import { deleteAccount } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { setViewNetwork, useCash } from '@/lib/network';
import { CURRENCIES, localMoneyUnits, setCurrency, useCurrency } from '@/lib/currency';
import { CurrencyPicker } from './CurrencyPicker';
import { queries } from '@/lib/queries';
import { countryByCode, flagOf } from '@/lib/countries';
import { signOut } from '@/lib/wallet';
import { colors, fonts, tracking, vivid } from '@/theme';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const PREFS_KEY = 'stokd.prefs';

type Prefs = { squadAlerts: boolean; boostAlerts: boolean };

function Tile({ icon, tint }: { icon: IconName; tint: string }) {
  return (
    <View style={[styles.tile, { backgroundColor: tint }]}>
      <Icon name={icon} size={20} color="#FFFFFF" strokeWidth={2} />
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
  tint,
  title,
  note,
  value,
  onPress,
  right,
  last,
}: {
  icon: IconName;
  tint: string;
  title: string;
  note?: string;
  value?: string;
  onPress?: () => void;
  right?: ReactNode;
  last?: boolean;
}) {
  const body = (
    <View style={[styles.row, !last && styles.rowRule]}>
      <Tile icon={icon} tint={tint} />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{title}</Text>
        {note ? <Text style={styles.rowNote}>{note}</Text> : null}
      </View>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {right ?? (onPress ? <Icon name="chevronRight" size={18} color={colors.mute} /> : null)}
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
      style={({ pressed }) => pressed && { opacity: 0.7 }}
    >
      {body}
    </Pressable>
  );
}

export function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const user = useQuery(queries.me()).data ?? null;
  const { network, cash } = useCash();
  const balance = cash !== null ? cash.toString() : null;
  const [prefs, setPrefs] = useState<Prefs>({ squadAlerts: true, boostAlerts: true });
  const [copied, setCopied] = useState(false);
  const currency = useCurrency();

  const choose = (title: string, options: string[], onPick: (i: number) => void) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ title, options: [...options, 'Cancel'], cancelButtonIndex: options.length }, (i) => i < options.length && onPick(i));
    } else {
      Alert.alert(title, undefined, options.slice(0, 3).map((text, i) => ({ text, onPress: () => onPick(i) })));
    }
  };

  const [currencyOpen, setCurrencyOpen] = useState(false);
  const activeCurrency = CURRENCIES.find((c) => c.code === currency);

  const pickNetwork = () =>
    choose('Network', [`Testnet · Base Sepolia${network === 'testnet' ? '  ✓' : ''}`, `Mainnet · Base${network === 'mainnet' ? '  ✓' : ''}`], (i) => {
      Haptics.selectionAsync();
      setViewNetwork(i === 0 ? 'testnet' : 'mainnet');
    });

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

  const leave = async () => {
    await signOut();
    router.dismissAll();
    router.replace('/');
  };

  const confirmDelete = () =>
    Alert.alert(
      'Delete your account?',
      'This removes your handle and profile from Stokd. Your wallet and any stock in it stay yours.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await deleteAccount();
              await signOut();
              router.dismissAll();
              router.replace('/');
            } catch {
              Alert.alert('Couldn’t delete the account', 'Check your connection and try again.');
            }
          },
        },
      ],
    );

  // The installed build's own version and build number, not the number written in app.json.
  const appVersion = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? '';
  const build = Application.nativeBuildVersion;
  const version = build && build !== appVersion ? `${appVersion} (${build})` : appVersion;

  return (
    <View style={styles.root}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <View style={styles.headerSide} />
        <Text style={styles.title}>Settings</Text>
        <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.done}>
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <View style={styles.wallet}>
          <View style={styles.walletIcon}>
            <Icon name="faceId" size={30} color="#9B8CFF" strokeWidth={1.8} />
          </View>
          <View style={styles.walletText}>
            <Text style={styles.walletLabel}>ACTIVE WALLET</Text>
            <Text style={styles.walletAddress}>{user ? short(user.address) : '…'}</Text>
            <Text style={styles.walletNote}>{balance !== null ? `${dollars(balance)} USDC${currency !== 'USD' ? ` · ${localMoneyUnits(balance)}` : ''}` : 'Loading balance…'}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Copy address" onPress={copy} hitSlop={10}>
            <Icon name={copied ? 'check' : 'copy'} size={22} color={copied ? vivid.mint : colors.fg} />
          </Pressable>
        </View>

        <Group title="FUNDS">
          <Row icon="plus" tint="#2FBF71" title="Add money" note="Bank transfer, card or USDC" onPress={() => router.push('/add-money')} />
          <Row
            icon="arrowUp"
            tint="#F2994A"
            title="Withdraw"
            note="Opens once cash-out is connected"
            value="Soon"
            last
          />
        </Group>

        <Group title="IDENTITY">
          <Row
            icon="at"
            tint="#B24BF3"
            title={user?.handle ? `@${user.handle}` : 'Your handle'}
            note={[[flagOf(user?.country), countryByCode(user?.country)?.name].filter((x) => x && user?.country).join(' '), 'View your portfolio'].filter(Boolean).join('  ·  ')}
            onPress={user?.handle ? () => router.push({ pathname: '/u/[handle]', params: { handle: user.handle! } }) : undefined}
            last
          />
        </Group>

        <Group title="PREFERENCES">
          <Row icon="wallet" tint="#2FBF71" title="Currency" note="Balances and totals" value={`${flagOf(activeCurrency?.country)} ${currency}`} onPress={() => setCurrencyOpen(true)} />
          <Row
            icon="users"
            tint="#B24BF3"
            title="Squad alerts"
            note="When a squad is one seat from filling"
            right={<Switch value={prefs.squadAlerts} onValueChange={(v) => setPref('squadAlerts', v)} trackColor={{ true: '#34C77B', false: '#3A3A3F' }} />}
          />
          <Row
            icon="bell"
            tint="#2FBF71"
            title="Boost alerts"
            note="When your bonus unlocks"
            right={<Switch value={prefs.boostAlerts} onValueChange={(v) => setPref('boostAlerts', v)} trackColor={{ true: '#34C77B', false: '#3A3A3F' }} />}
          />
          <Row
            icon="globe"
            tint="#B24BF3"
            title="Network"
            note={network === 'testnet' ? 'Test money, no real value' : 'Real money'}
            value={network === 'testnet' ? 'Base Sepolia' : 'Base'}
            onPress={pickNetwork}
            last
          />
        </Group>

        <Group title="SECURITY">
          <Row
            icon="faceId"
            tint="#6C7BF2"
            title="Face ID passkey"
            note="Your key lives in iCloud Keychain and opens with your face"
          />
          <Row icon="shield" tint="#F2994A" title="No custody" note="Stokd never holds your money or your stock" last />
        </Group>

        <Group title="ABOUT STOKD">
          <Row icon="help" tint="#2D9CDB" title="Version" value={version} last />
        </Group>

        <Pressable accessibilityRole="button" onPress={leave} style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.8 }]}>
          <Icon name="logout" size={18} color="#FF6B5E" />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
        <Text accessibilityRole="button" onPress={confirmDelete} style={styles.delete}>
          Delete account
        </Text>
      </ScrollView>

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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#12101C' },
  grabber: { alignSelf: 'center', marginTop: 10, width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  header: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerSide: { width: 76 },
  title: { fontFamily: fonts.bold, fontSize: 19, color: colors.fg },
  done: { width: 76, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(155,140,255,0.2)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(155,140,255,0.5)' },
  doneText: { fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' },
  wallet: {
    marginHorizontal: 20,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 26,
    backgroundImage: 'linear-gradient(135deg, rgba(120,90,255,0.35), rgba(30,26,52,0.9))',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  walletIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(155,140,255,0.2)' },
  walletText: { flex: 1, gap: 2 },
  walletLabel: { fontFamily: fonts.bold, fontSize: 11.5, letterSpacing: 1.6, color: 'rgba(237,235,230,0.65)' },
  walletAddress: { fontFamily: fonts.extrabold, fontSize: 21, letterSpacing: tracking(-1.5, 21), color: colors.fg },
  walletNote: { fontFamily: fonts.medium, fontSize: 14, color: 'rgba(237,235,230,0.7)' },
  groupTitle: { marginHorizontal: 28, marginTop: 26, marginBottom: 8, fontFamily: fonts.bold, fontSize: 12.5, letterSpacing: 2, color: 'rgba(237,235,230,0.55)' },
  group: { marginHorizontal: 20, borderRadius: 24, backgroundColor: '#1B1829', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  row: { paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 14 },
  rowRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.1)' },
  tile: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1, 17), color: colors.fg },
  rowNote: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 14 * 1.3, color: 'rgba(237,235,230,0.62)' },
  rowValue: { fontFamily: fonts.bold, fontSize: 15, color: 'rgba(237,235,230,0.75)' },
  signOut: {
    marginHorizontal: 20,
    marginTop: 28,
    height: 56,
    borderRadius: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: 'rgba(255,107,94,0.12)',
  },
  signOutText: { fontFamily: fonts.bold, fontSize: 17, color: '#FF6B5E' },
  delete: { marginTop: 18, textAlign: 'center', fontFamily: fonts.semibold, fontSize: 15, color: '#FF6B5E' },
});
