import { useEffect, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { Avatar, avatarName, isAvatarId, type AvatarId } from '@/features/avatars/Avatar';
import { AvatarPicker } from '@/features/avatars/AvatarPicker';
import { ApiError, checkHandle, saveProfile, type Session, type User } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { countryByCode, detectCountry, flagOf, deviceCountry, isRestricted, type Country } from '@/lib/countries';
import { ease, useKeyframes } from '@/motion';
import { colors, fonts, tracking } from '@/theme';

import { NotUsPersonCheck } from '@/features/residence/NotUsPersonCheck';

import { CountryPicker } from './CountryPicker';
import { HEADER_HEIGHT } from './OnboardingHeader';

const HANDLE = /^[a-z0-9_]{3,15}$/;
const AVATAR_SIZE = 104;
const DEFAULT_AVATAR: AvatarId = 'pfp-04';

const POP = { duration: 300, easing: ease.outBack };

/** The current pick, big, with a "Change" pill. Opens the full-screen picker. */
function AvatarButton({ id, active, onPress }: { id: AvatarId; active: boolean; onPress: () => void }) {
  const t = useT();
  const opacity = useKeyframes([[0, 0], [0.45, 1]], active);
  const y = useKeyframes([[0, 14], [0.45, 0]], active);
  const scale = useSharedValue(1);

  // Pop whenever a new face is set.
  useEffect(() => {
    scale.value = withSequence(withTiming(0.92, { duration: 90 }), withTiming(1, POP));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('onboarding.profile.avatarA11y', { name: avatarName(id) })}
      onPress={onPress}
      style={styles.avatarWrap}
    >
      <Animated.View style={style}>
        <View style={styles.avatarRing}>
          <Avatar id={id} size={AVATAR_SIZE} />
        </View>
        {/* A sibling of the ring, so the ring's outline never draws over it. */}
        <View style={styles.changePill}>
          <Text style={styles.changeText}>{t('onboarding.profile.change')}</Text>
        </View>
      </Animated.View>
    </Pressable>
  );
}

type HandleStatus = 'empty' | 'short' | 'checking' | 'available' | 'taken' | 'unknown';

/** Debounced availability check against GET /v1/handles/:handle. */
function useHandleStatus(handle: string, ownHandle: string | null | undefined): HandleStatus {
  // The server's answer, kept with the handle it was for so a stale one never shows.
  const [answer, setAnswer] = useState<{ handle: string; status: HandleStatus } | null>(null);
  const local: HandleStatus | null = !handle ? 'empty' : !HANDLE.test(handle) ? 'short' : handle === ownHandle ? 'available' : null;

  useEffect(() => {
    if (local) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      checkHandle(handle, controller.signal)
        .then((res) => setAnswer({ handle, status: res.available ? 'available' : 'taken' }))
        // Offline: let them try; saving reports the real answer.
        .catch((err) => err instanceof ApiError && err.code !== 'aborted' && setAnswer({ handle, status: 'unknown' }));
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [handle, local]);

  return local ?? (answer?.handle === handle ? answer.status : 'checking');
}

function HandleStatusView({ status }: { status: HandleStatus }) {
  const t = useT();
  if (status === 'checking') return <ActivityIndicator size="small" color={colors.mute} />;
  if (status === 'short') return <Text style={styles.hint}>{t('onboarding.profile.handleShort')}</Text>;
  if (status === 'taken') return <Text style={styles.taken}>{t('onboarding.profile.handleTaken')}</Text>;
  if (status !== 'available') return null;
  return (
    <View style={styles.status}>
      <Icon name="check" size={15} color={colors.up} strokeWidth={2.6} />
      <Text style={styles.available}>{t('onboarding.profile.handleAvailable')}</Text>
    </View>
  );
}

type Props = {
  active: boolean;
  /** From the sign-up step; a returning user's saved profile pre-fills the form. */
  session: Session | null;
  /** Proof the email was confirmed with a code; the server needs it to create the account. */
  emailProof?: string;
  onDone: (user: User) => void;
};

export function Profile({ active, session, emailProof, onDone }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const saved = session?.user;
  const [avatar, setAvatar] = useState<AvatarId>(DEFAULT_AVATAR);
  const [handle, setHandle] = useState('');
  const [country, setCountry] = useState<Country | undefined>(deviceCountry);
  const [picking, setPicking] = useState(false);
  const [countryTouched, setCountryTouched] = useState(false);
  // "I am not a US person": required to save, asked again whenever the country changes.
  const [notUsPerson, setNotUsPerson] = useState(false);
  const [choosingAvatar, setChoosingAvatar] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A saved profile fills the form in (while rendering, whenever a different one arrives).
  const [filledFrom, setFilledFrom] = useState<typeof saved>(undefined);
  if (saved && saved !== filledFrom) {
    setFilledFrom(saved);
    if (isAvatarId(saved.avatar)) setAvatar(saved.avatar);
    if (saved.handle) setHandle(saved.handle);
    if (saved.country) setCountry(countryByCode(saved.country));
  }

  // Prefer where they really are over the phone's region setting, unless they
  // already chose one or have a saved profile.
  useEffect(() => {
    if (saved?.country || countryTouched) return;
    let cancelled = false;
    detectCountry().then((found) => {
      if (!cancelled && found) setCountry(found);
    });
    return () => {
      cancelled = true;
    };
  }, [saved?.country, countryTouched]);

  const status = useHandleStatus(handle, saved?.handle);
  const restricted = country ? isRestricted(country.code) : false;
  const ready = (status === 'available' || status === 'unknown') && country && !restricted && notUsPerson;

  const submit = async () => {
    if (!country) return;
    Keyboard.dismiss();
    setSaving(true);
    setError(null);
    try {
      onDone(await saveProfile({ handle, avatar, country: country.code, emailProof, notUsPerson: true }));
    } catch (err) {
      if (err instanceof ApiError && err.code === 'handle_taken') setError(t('onboarding.profile.handleJustTaken'));
      else setError(err instanceof Error ? err.message : t('onboarding.profile.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Pressable
      accessible={false}
      onPress={Keyboard.dismiss}
      style={[styles.root, { paddingTop: insets.top + 8 + HEADER_HEIGHT + 16, paddingBottom: insets.bottom + 6 }]}
    >
      <View style={styles.titleBlock}>
        <Text style={styles.title}>{t('onboarding.profile.title')}</Text>
        <Text style={styles.body}>{t('onboarding.profile.body')}</Text>
      </View>

      <AvatarButton id={avatar} active={active} onPress={() => setChoosingAvatar(true)} />

      <View style={styles.field}>
        <Icon name="at" color={colors.mute} />
        <TextInput
          value={handle}
          onChangeText={(text) => {
            setHandle(text.toLowerCase().replace(/[^a-z0-9_]/g, ''));
            setError(null);
          }}
          placeholder={t('onboarding.profile.handlePlaceholder')}
          placeholderTextColor={colors.dim}
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={15}
          returnKeyType="done"
          style={styles.input}
        />
        <HandleStatusView status={status} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={country ? t('onboarding.profile.countryA11y', { name: country.name }) : t('onboarding.profile.countryA11yNone')}
        onPress={() => setPicking(true)}
        style={({ pressed }) => [styles.region, pressed && styles.regionPressed]}
      >
        <View style={styles.regionIcon}>
          {country ? <Text style={{ fontSize: 24 }}>{flagOf(country.code)}</Text> : <Icon name="globe" size={22} color={colors.goldSoft} />}
        </View>
        <View style={styles.regionText}>
          <Text style={styles.regionName} numberOfLines={1}>
            {country?.name ?? t('onboarding.profile.chooseCountry')}
          </Text>
          <Text style={[styles.regionNote, country && (restricted ? styles.noteDown : styles.noteUp)]}>
            {!country
              ? t('onboarding.profile.countryCheck')
              : restricted
                ? t('onboarding.profile.countryRestricted')
                : t('onboarding.profile.countryOk')}
          </Text>
        </View>
        <Icon name="chevronDown" size={18} color={colors.mute} />
      </Pressable>

      {!restricted && <NotUsPersonCheck checked={notUsPerson} onChange={setNotUsPerson} />}

      <View style={styles.flex} />

      {error && <Text style={styles.error}>{error}</Text>}
      <PrimaryButton
        label={t('onboarding.profile.start')}
        disabled={!ready}
        loading={saving}
        onPress={submit}
        trailing={<Icon name="arrowRight" color={colors.ink} />}
      />

      <AvatarPicker
        visible={choosingAvatar}
        selected={avatar}
        onSelect={setAvatar}
        onClose={() => setChoosingAvatar(false)}
      />
      <CountryPicker
        visible={picking}
        selected={country?.code}
        onClose={() => setPicking(false)}
        onSelect={(c) => {
          if (c.code !== country?.code) setNotUsPerson(false);
          setCountry(c);
          setCountryTouched(true);
          setError(null);
          setPicking(false);
        }}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20, gap: 16 },
  flex: { flex: 1 },
  titleBlock: { gap: 10, paddingTop: 14, paddingBottom: 2 },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 38,
    letterSpacing: tracking(-4, 38),
    color: colors.fg,
  },
  body: {
    fontFamily: fonts.medium,
    fontSize: 16,
    lineHeight: 16 * 1.45,
    letterSpacing: tracking(-0.5, 16),
    color: colors.body,
  },
  avatarWrap: { alignSelf: 'center', paddingVertical: 4, paddingBottom: 14 },
  avatarRing: {
    borderRadius: AVATAR_SIZE * 0.28,
    boxShadow: `0 0 0 3px ${colors.bg}, 0 0 0 5px ${colors.goldSoft}`,
  },
  changePill: {
    position: 'absolute',
    bottom: -13,
    alignSelf: 'center',
    height: 26,
    paddingHorizontal: 12,
    borderRadius: 13,
    justifyContent: 'center',
    backgroundColor: colors.pill,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  changeText: { fontFamily: fonts.bold, fontSize: 12.5, letterSpacing: tracking(-0.3, 12.5), color: colors.ink },
  field: {
    height: 62,
    borderRadius: 22,
    backgroundColor: colors.card,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: fonts.bold,
    fontSize: 18,
    letterSpacing: tracking(-0.5, 18),
    color: colors.fg,
  },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  available: { fontFamily: fonts.semibold, fontSize: 14, color: colors.up },
  taken: { fontFamily: fonts.semibold, fontSize: 14, color: colors.down },
  hint: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.dim },
  region: {
    borderRadius: 22,
    backgroundColor: colors.card,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  regionPressed: { opacity: 0.8 },
  regionIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
  },
  regionText: { flex: 1, gap: 2 },
  regionName: {
    fontFamily: fonts.bold,
    fontSize: 16,
    letterSpacing: tracking(-0.5, 16),
    color: colors.fg,
  },
  regionNote: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    letterSpacing: tracking(-0.5, 13.5),
    color: colors.mute,
  },
  noteUp: { color: colors.up },
  noteDown: { color: colors.down },
  error: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    color: colors.down,
    textAlign: 'center',
  },
});
