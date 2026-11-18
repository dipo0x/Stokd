import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import { GlassIconButton } from './GlassIconButton';

type Props = {
  title?: string;
  /** Goes back by default; pass `close` for sheets. */
  close?: boolean;
  right?: ReactNode;
  onBack?: () => void;
};

/** Back (or close) button, centred title and an optional right slot. */
export function ScreenHeader({ title, close, right, onBack }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/home')));
  return (
    <View style={[styles.row, { paddingTop: insets.top + 8 }]}>
      <GlassIconButton icon={close ? 'close' : 'chevronLeft'} accessibilityLabel={close ? t('common.close') : t('common.back')} onPress={back} />
      <Text style={styles.title} numberOfLines={1}>
        {title}
      </Text>
      <View style={styles.right}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 8 },
  title: {
    flex: 1,
    textAlign: 'center',
    fontFamily: fonts.bold,
    fontSize: 17,
    letterSpacing: tracking(-2, 17),
    color: colors.fg,
    marginHorizontal: 8,
  },
  right: { minWidth: 46, alignItems: 'flex-end' },
});
