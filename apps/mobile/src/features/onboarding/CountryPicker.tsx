import { useMemo, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { countries, flagOf, isRestricted, type Country } from '@/lib/countries';
import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

type Props = {
  visible: boolean;
  selected?: string;
  onSelect: (country: Country) => void;
  onClose: () => void;
};

function Row({ country, selected, onPress }: { country: Country; selected: boolean; onPress: () => void }) {
  const t = useT();
  const restricted = isRestricted(country.code);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={[styles.code, selected && styles.codeSelected]}>
        <Text style={styles.flag}>{flagOf(country.code)}</Text>
      </View>
      <View style={styles.rowText}>
        <Text style={[styles.name, restricted && styles.nameRestricted]} numberOfLines={1}>
          {country.name}
        </Text>
        {restricted && <Text style={styles.restricted}>{t('onboarding.country.notAvailable')}</Text>}
      </View>
      {selected && <Icon name="check" size={18} color={colors.goldSoft} strokeWidth={2.6} />}
    </Pressable>
  );
}

/** Full-height sheet listing every country, searchable by name or code. */
export function CountryPicker({ visible, selected, onSelect, onClose }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return countries;
    return countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q);
  }, [query]);

  // iOS page sheets bring their own top inset.
  const top = Platform.OS === 'ios' ? 18 : insets.top + 12;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
      onDismiss={() => setQuery('')}
    >
      <View style={[styles.sheet, { paddingTop: top }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('onboarding.country.title')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10} onPress={onClose} style={styles.close}>
            <Icon name="close" size={18} color={colors.subtle} />
          </Pressable>
        </View>

        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.mute} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('onboarding.country.search')}
            placeholderTextColor={colors.dim}
            autoCorrect={false}
            returnKeyType="search"
            style={styles.searchInput}
          />
        </View>

        <FlatList
          data={results}
          keyExtractor={(c) => c.code}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          renderItem={({ item }) => (
            <Row country={item} selected={item.code === selected} onPress={() => onSelect(item)} />
          )}
          ListEmptyComponent={<Text style={styles.empty}>{t('onboarding.country.empty', { query: query.trim() })}</Text>}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 18 },
  title: {
    fontFamily: fonts.extrabold,
    fontSize: 26,
    letterSpacing: tracking(-3, 26),
    color: colors.fg,
  },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  search: {
    height: 52,
    borderRadius: 18,
    backgroundColor: colors.card,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: fonts.semibold,
    fontSize: 16,
    letterSpacing: tracking(-0.5, 16),
    color: colors.fg,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, borderRadius: 14 },
  rowPressed: { opacity: 0.6 },
  code: {
    width: 40,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card2,
  },
  codeSelected: { backgroundColor: 'rgba(217,208,174,0.16)' },
  flag: { fontSize: 22, lineHeight: 28 },
  codeText: { fontFamily: fonts.bold, fontSize: 12, letterSpacing: tracking(4, 12), color: colors.mute },
  codeTextSelected: { color: colors.goldSoft },
  rowText: { flex: 1, gap: 1 },
  name: { fontFamily: fonts.semibold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  nameRestricted: { color: colors.mute },
  restricted: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.dim },
  empty: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute, textAlign: 'center', paddingTop: 40 },
});
