import { useMemo, useState } from 'react';
import { FlatList, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { LOCALES, type Locale, useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

type Props = {
  visible: boolean;
  selected: Locale;
  /** True while Stokd still follows the phone's language rather than a pick. */
  followingPhone: boolean;
  onSelect: (code: Locale) => void;
  onClose: () => void;
};

/** Full-height sheet of languages, each named in its own language with the English name under it. Same look as the currency picker. */
export function LanguagePicker({ visible, selected, followingPhone, onSelect, onClose }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return LOCALES;
    return LOCALES.filter((l) => l.label.toLowerCase().includes(q) || l.english.toLowerCase().includes(q) || l.code.toLowerCase().includes(q));
  }, [query]);

  const top = Platform.OS === 'ios' ? 18 : insets.top + 12;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onDismiss={() => setQuery('')}>
      <View style={[styles.sheet, { paddingTop: top }]}>
        <View style={styles.header}>
          <Text style={styles.title}>{t('settings.languagePicker.title')}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('settings.close')} hitSlop={10} onPress={onClose} style={styles.close}>
            <Icon name="close" size={18} color={colors.subtle} />
          </Pressable>
        </View>
        <Text style={styles.note}>{t('settings.languagePicker.note')}</Text>

        <View style={styles.search}>
          <Icon name="search" size={18} color={colors.mute} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('settings.languagePicker.search')}
            placeholderTextColor={colors.dim}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            style={styles.searchInput}
          />
        </View>

        <FlatList
          data={results}
          keyExtractor={(l) => l.code}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
          renderItem={({ item }) => {
            const on = item.code === selected;
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${item.label}, ${item.english}`}
                onPress={() => onSelect(item.code)}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
              >
                <View style={[styles.badge, on && styles.badgeOn]}>
                  <Text style={[styles.badgeText, on && styles.badgeTextOn]}>{item.code.slice(0, 2).toUpperCase()}</Text>
                </View>
                <View style={styles.rowText}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.label}
                  </Text>
                  <Text style={styles.code} numberOfLines={1}>
                    {on && followingPhone ? `${item.english} · ${t('settings.languagePicker.phone')}` : item.english}
                  </Text>
                </View>
                {on && <Icon name="check" size={18} color={colors.goldSoft} strokeWidth={2.6} />}
              </Pressable>
            );
          }}
          ListEmptyComponent={<Text style={styles.empty}>{t('settings.languagePicker.empty', { query: query.trim() })}</Text>}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 20 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 6 },
  title: { fontFamily: fonts.extrabold, fontSize: 26, letterSpacing: tracking(-3, 26), color: colors.fg },
  note: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute, paddingBottom: 14 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  search: { height: 52, borderRadius: 18, backgroundColor: colors.card, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  searchInput: { flex: 1, height: '100%', fontFamily: fonts.semibold, fontSize: 16, letterSpacing: tracking(-0.5, 16), color: colors.fg },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11, borderRadius: 14 },
  badge: { width: 40, height: 30, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card2 },
  badgeOn: { backgroundColor: 'rgba(217,208,174,0.16)' },
  badgeText: { fontFamily: fonts.bold, fontSize: 12.5, letterSpacing: tracking(6, 12.5), color: colors.subtle },
  badgeTextOn: { color: colors.goldSoft },
  rowText: { flex: 1, gap: 1 },
  name: { fontSize: 16, fontWeight: '600', letterSpacing: tracking(-0.5, 16), color: colors.fg },
  code: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.dim },
  empty: { fontFamily: fonts.medium, fontSize: 15, color: colors.mute, textAlign: 'center', paddingTop: 40 },
});
