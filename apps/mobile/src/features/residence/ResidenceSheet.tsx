import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassSurface, SHEET_GLASS } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { PrimaryButton } from '@/components/PrimaryButton';
import { CountryPicker } from '@/features/onboarding/CountryPicker';
import { ApiError, saveResidence, type User } from '@/lib/api';
import { getCached, useQuery } from '@/lib/cache';
import { countryByCode, deviceCountry, flagOf, isRestricted, type Country } from '@/lib/countries';
import { blockedText, closeResidence, eligibilityQuery, reasonFor, isBlocked, useResidenceSheet } from '@/lib/eligibility';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import { NotUsPersonCheck } from './NotUsPersonCheck';

/**
 * Where do you live, and "I am not a US person". Mounted once at the root (ResidenceHost) and opened from
 * anywhere with openResidence(): a Buy button, a 451 from the server, or Settings.
 */
export function ResidenceSheet() {
  const { open, then } = useResidenceSheet();
  const eligibility = useQuery(open ? eligibilityQuery() : null).data;
  // A fresh form each time the sheet opens, starting from what's saved.
  const [opened, setOpened] = useState(false);
  const [country, setCountry] = useState<Country | undefined>(undefined);
  const [checked, setChecked] = useState(false);
  if (open !== opened) {
    setOpened(open);
    if (open) {
      const saved = eligibility?.country ?? getCached<User>('me')?.country;
      setCountry(countryByCode(saved) ?? deviceCountry());
      setChecked(false);
    }
  }
  return <Sheet visible={open} country={country} setCountry={setCountry} checked={checked} setChecked={setChecked} then={then} />;
}

function Sheet({
  visible,
  country,
  setCountry,
  checked,
  setChecked,
  then,
}: {
  visible: boolean;
  country: Country | undefined;
  setCountry: (c: Country) => void;
  checked: boolean;
  setChecked: (v: boolean) => void;
  then?: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restricted = country ? isRestricted(country.code) : false;

  const close = () => {
    setError(null);
    closeResidence();
  };

  const save = async () => {
    if (!country || !checked || restricted) return;
    setSaving(true);
    setError(null);
    try {
      const next = await saveResidence(country.code);
      const r = reasonFor(next, 'base');
      if (isBlocked(r)) {
        setError(blockedText(r));
        return;
      }
      closeResidence();
      then?.();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t('residence.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable accessibilityLabel={t('common.close')} style={styles.scrim} onPress={close} />
      <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={styles.grab} />
        <Text style={styles.title}>{t('residence.title')}</Text>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={country ? t('onboarding.profile.countryA11y', { name: country.name }) : t('onboarding.profile.countryA11yNone')}
          onPress={() => setPicking(true)}
          style={({ pressed }) => [styles.region, pressed && { opacity: 0.8 }]}
        >
          <View style={styles.regionIcon}>
            {country ? <Text style={{ fontSize: 24 }}>{flagOf(country.code)}</Text> : <Icon name="globe" size={22} color={colors.goldSoft} />}
          </View>
          <View style={styles.regionText}>
            <Text style={styles.regionLabel}>{t('residence.country')}</Text>
            <Text style={styles.regionName} numberOfLines={1}>
              {country?.name ?? t('residence.choose')}
            </Text>
            {restricted && <Text style={styles.regionDown}>{t('residence.countryBlocked')}</Text>}
          </View>
          <Icon name="chevronDown" size={18} color={colors.mute} />
        </Pressable>

        <NotUsPersonCheck checked={checked} onChange={setChecked} />

        {error && <Text style={styles.error}>{error}</Text>}
        <PrimaryButton label={t('residence.save')} disabled={!country || !checked || restricted} loading={saving} onPress={save} />

        <CountryPicker
          visible={picking}
          selected={country?.code}
          onClose={() => setPicking(false)}
          onSelect={(c) => {
            setCountry(c);
            setError(null);
            setPicking(false);
          }}
        />
      </GlassSurface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { paddingHorizontal: 16, paddingTop: 8, gap: 12, borderTopLeftRadius: 32, borderTopRightRadius: 32 },
  grab: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.18)' },
  title: { marginTop: 14, marginBottom: 2, paddingHorizontal: 4, fontFamily: fonts.extrabold, fontSize: 24, letterSpacing: tracking(-3, 24), color: colors.fg },
  region: { borderRadius: 22, backgroundColor: colors.card, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14 },
  regionIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.07)' },
  regionText: { flex: 1, gap: 2 },
  regionLabel: { fontFamily: fonts.semibold, fontSize: 12.5, letterSpacing: tracking(-0.3, 12.5), color: colors.mute },
  regionName: { fontFamily: fonts.bold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  regionDown: { fontFamily: fonts.medium, fontSize: 13, color: colors.down },
  error: { fontFamily: fonts.semibold, fontSize: 14, color: colors.down, textAlign: 'center' },
});
