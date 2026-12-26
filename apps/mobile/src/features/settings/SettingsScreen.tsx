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
import { requestAccountDeletion, setPortfolioPublic } from '@/lib/api';
import { setCached, useQuery } from '@/lib/cache';
import { countryByCode, flagOf } from '@/lib/countries';
import { openResidence, useTradeGate } from '@/lib/eligibility';
import { CURRENCIES, localMoneyUnits, setCurrency, useCurrency } from '@/lib/currency';
import { isChosen, LOCALES, needsRelaunch, setLocale, t as tr, useLocale, useT } from '@/lib/i18n';
import { setViewNetwork, useCash } from '@/lib/network';
import { queries } from '@/lib/queries';
import { DEFAULT_PREFS, readAlertPrefs, saveAlertPrefs, syncPush, type AlertPrefs } from '@/lib/push';
import { hasWallet, signOut } from '@/lib/wallet';
import { openPinSetup } from '@/lib/appLock';
import { colors, fonts, tracking, vivid } from '@/theme';

import { CurrencyPicker } from './CurrencyPicker';
import { LanguagePicker } from './LanguagePicker';
import { AddWallet } from './AddWallet';
import { RecoveryPhrase } from './RecoveryPhrase';

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
type Prefs = AlertPrefs;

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
  const t = useT();
  const locale = useLocale();
  const activeLanguage = LOCALES.find((l) => l.code === locale);
  const [languageOpen, setLanguageOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const user = useQuery(queries.me()).data ?? null;
  const { network, cash } = useCash();
  const portfolio = useQuery(user?.handle ? queries.portfolio(user.handle) : null);
  const cashUnits = cash !== null ? cash.toString() : null;
  // Stock is only held on mainnet; the testnet view shows faucet cash alone.
  const stockUnits = network === 'testnet' ? '0' : (portfolio.data?.performance?.value ?? null);
  const [prefs, setPrefs] = useState<Prefs>(DEFAULT_PREFS);
  const [copied, setCopied] = useState(false);
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [showPhrase, setShowPhrase] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [walletHere, setWalletHere] = useState(true);
  const currency = useCurrency();
  const activeCurrency = CURRENCIES.find((c) => c.code === currency);

  useEffect(() => {
    void hasWallet().then(setWalletHere);
    readAlertPrefs().then(setPrefs);
  }, []);

  const setPref = (key: keyof Prefs, value: boolean) => {
    Haptics.selectionAsync();
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    // Saved here, then on the server (best effort). Turning an alert on may show the notification
    // prompt (only if never answered); both off stops pushes to this phone.
    void saveAlertPrefs(next, { [key]: value }).then(() => syncPush({ ask: value }));
  };

  // Shown at once, saved on the server, and put back if that fails.
  const portfolioPublic = user?.portfolioPublic ?? true;
  const setPublic = (value: boolean) => {
    if (!user) return;
    Haptics.selectionAsync();
    setCached('me', { ...user, portfolioPublic: value });
    setPortfolioPublic(value)
      .then(() => portfolio.refresh())
      .catch((err) => {
        setCached('me', { ...user, portfolioPublic: !value });
        Alert.alert(tr('settings.publicPortfolio'), err instanceof Error ? err.message : tr('settings.tryAgain'));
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
      tr('settings.signOut.title'),
      tr('settings.signOut.body'),
      [
        { text: tr('settings.cancel'), style: 'cancel' },
        {
          text: tr('settings.signOut'),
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
      tr('settings.delete.title'),
      tr('settings.delete.body'),
      [
        { text: tr('settings.cancel'), style: 'cancel' },
        {
          text: tr('settings.delete.emailMe'),
          onPress: async () => {
            try {
              const res = await requestAccountDeletion();
              Alert.alert(tr('settings.delete.sentTitle'), tr('settings.delete.sentBody', { to: res.to }));
            } catch (err) {
              Alert.alert(tr('settings.delete.failTitle'), err instanceof Error ? err.message : tr('settings.tryAgain'));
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
      ? t('settings.loadingBalance')
      : [t('settings.cash', { amount: dollars(cashUnits) }), stockUnits !== null ? t('settings.inStocks', { amount: dollars(stockUnits) }) : null].filter(Boolean).join('  ·  ');

  const country = user?.country ? [flagOf(user.country), countryByCode(user.country)?.name].filter(Boolean).join(' ') : '';
  const residence = useTradeGate('base');
  const residenceNote =
    residence.blocked === 'connection'
      ? t('residence.settings.connection')
      : residence.blocked
        ? t('residence.settings.blocked')
        : residence.reason === 'declare'
          ? t('residence.settings.needed')
          : residence.eligibility
            ? t('residence.settings.confirmed')
            : undefined;

  return (
    <View style={styles.root}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <View style={styles.headerSide} />
        <Text style={styles.title}>{t('settings.title')}</Text>
        <View style={[styles.headerSide, { alignItems: 'flex-end' }]}>
          <GlassPill label={t('settings.done')} onPress={() => router.back()} />
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
        <View style={styles.wallet}>
          <View style={styles.walletIcon}>
            <Icon name="faceId" size={28} color={vivid.violet} strokeWidth={1.9} />
          </View>
          <View style={styles.walletText}>
            <Text style={styles.walletLabel}>{t('settings.activeWallet')}</Text>
            <Text style={styles.walletAddress}>{user ? short(user.address) : '…'}</Text>
            <Text style={styles.walletNote} numberOfLines={1}>
              {walletLine}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('settings.copyAddress')} onPress={copy} hitSlop={12} style={({ pressed }) => pressed && { opacity: 0.6 }}>
            <Icon name={copied ? 'check' : 'copy'} size={22} color={copied ? colors.up : colors.subtle} strokeWidth={1.9} />
          </Pressable>
        </View>

        <Group title={t('settings.group.funds')}>
          <Row
            icon="dollar"
            color={tint.green}
            title={t('settings.usdc')}
            note={t('settings.usdc.note')}
            value={cashUnits !== null ? `${dollars(cashUnits)}${currency !== 'USD' ? ` · ${localMoneyUnits(cashUnits)}` : ''}` : undefined}
            onPress={() => router.push('/add-money')}
          />
          <Row icon="gift" color={tint.purple} title={t('settings.fund')} note={t('settings.fund.note')} onPress={() => router.push('/sponsor/new')} />
          <Row icon="arrowUp" color={tint.orange} title={t('settings.withdraw')} note={t('settings.withdraw.note')} onPress={() => router.push('/withdraw')} last />
        </Group>

        <Group title={t('settings.group.identity')}>
          <Row
            icon="at"
            color={tint.purple}
            title={user?.handle ? `@${user.handle}` : t('settings.handle')}
            note={[country, t('settings.handle.note')].filter(Boolean).join('  ·  ')}
            onPress={user?.handle ? () => router.push({ pathname: '/u/[handle]', params: { handle: user.handle! } }) : undefined}
          />
          <Row
            icon="globe"
            color={tint.teal}
            title={t('residence.country')}
            note={residenceNote}
            value={residence.eligibility?.country ? (countryByCode(residence.eligibility.country)?.name ?? residence.eligibility.country) : undefined}
            onPress={() => openResidence()}
          />
          <Row
            icon="users"
            color={tint.indigo}
            title={t('settings.publicPortfolio')}
            note={t(portfolioPublic ? 'settings.publicPortfolio.on' : 'settings.publicPortfolio.off')}
            right={<Switch value={portfolioPublic} disabled={!user} onValueChange={setPublic} trackColor={TRACK} />}
            last
          />
        </Group>

        <Group title={t('settings.group.preferences')}>
          <Row
            icon="languages"
            color={tint.blue}
            title={t('settings.language')}
            note={needsRelaunch() ? t('settings.language.restart') : t('settings.language.note')}
            value={activeLanguage?.label}
            onPress={() => setLanguageOpen(true)}
          />
          <Row
            icon="coins"
            color={tint.green}
            title={t('settings.currency')}
            note={t('settings.currency.note')}
            value={`${flagOf(activeCurrency?.country)} ${currency}`}
            onPress={() => setCurrencyOpen(true)}
          />
          <Row
            icon="users"
            color={tint.purple}
            title={t('settings.squadAlerts')}
            note={t('settings.squadAlerts.note')}
            right={<Switch value={prefs.squadAlerts} onValueChange={(v) => setPref('squadAlerts', v)} trackColor={TRACK} />}
          />
          <Row
            icon="bell"
            color={tint.green}
            title={t('settings.boostAlerts')}
            note={t('settings.boostAlerts.note')}
            right={<Switch value={prefs.boostAlerts} onValueChange={(v) => setPref('boostAlerts', v)} trackColor={TRACK} />}
          />
          <Row
            icon="globe"
            color={tint.purple}
            title={t('settings.network')}
            note={network === 'testnet' ? t('settings.network.test') : t('settings.network.real')}
            value={network === 'testnet' ? 'Base Sepolia' : 'Base'}
            onPress={() => setNetworkOpen(true)}
            last
          />
        </Group>

        <Group title={t('settings.group.security')}>
          {walletHere ? (
            <Row icon="key" color={tint.indigo} title={t('settings.phrase')} note={t('settings.phrase.note')} onPress={() => setShowPhrase(true)} />
          ) : (
            <Row icon="key" color={tint.indigo} title={t('settings.addWallet')} note={t('settings.addWallet.note')} onPress={() => setShowAdd(true)} />
          )}
          <Row
            icon="lock"
            color={tint.green}
            title={t('settings.pin')}
            note={t('settings.pin.note')}
            onPress={openPinSetup}
          />
          <Row icon="shield" color={tint.indigo} title={t('security.title')} note={t('security.note')} onPress={() => router.push('/security')} />
          <Row icon="shield" color={tint.orange} title={t('settings.custody')} note={t('settings.custody.note')} />
          <Row icon="bolt" color={tint.green} title={t('status.title')} note={t('status.note')} onPress={() => router.push('/status')} last />
        </Group>

        <Pressable accessibilityRole="button" onPress={leave} style={({ pressed }) => [styles.signOut, pressed && { opacity: 0.8 }]}>
          <Text style={styles.signOutText}>{t('settings.signOut')}</Text>
        </Pressable>
        <Text accessibilityRole="button" onPress={confirmDelete} style={styles.delete}>
          {t('settings.delete')}
        </Text>

        <View style={styles.footer}>
          <LogoMark size={36} />
          <Text style={styles.version}>Stokd {version ? `v${version}` : ''}</Text>
          <Text style={styles.tagline}>{t('settings.tagline')}</Text>
        </View>
      </ScrollView>

      <RecoveryPhrase visible={showPhrase} onClose={() => setShowPhrase(false)} />
      <AddWallet visible={showAdd} onClose={() => setShowAdd(false)} onAdded={() => setWalletHere(true)} />

      <OptionSheet
        visible={networkOpen}
        title={t('settings.network')}
        options={[
          { id: 'mainnet', label: t('settings.network.optReal') },
          { id: 'testnet', label: t('settings.network.optTest') },
        ]}
        selected={network}
        onSelect={(id) => setViewNetwork(id === 'testnet' ? 'testnet' : 'mainnet')}
        onClose={() => setNetworkOpen(false)}
      />

      <LanguagePicker
        visible={languageOpen}
        selected={locale}
        followingPhone={!isChosen()}
        onClose={() => setLanguageOpen(false)}
        onSelect={(code) => {
          Haptics.selectionAsync();
          setLocale(code);
          setLanguageOpen(false);
        }}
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
