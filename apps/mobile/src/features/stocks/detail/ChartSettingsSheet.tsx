import * as Haptics from 'expo-haptics';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useT, type Key } from '@/lib/i18n';
import { colors, fonts, tracking } from '@/theme';

import type { ChartSettings, ChartType } from './chartSettings';
import { GlassChip, GlassGroup, GlassSurface, SHEET_GLASS } from '@/components/Glass';

const TYPES: { id: ChartType; label: Key }[] = [
  { id: 'area', label: 'stocks.chartSettings.area' },
  { id: 'line', label: 'stocks.chartSettings.line' },
  { id: 'candles', label: 'stocks.chartSettings.candles' },
];

const TOGGLES: { id: keyof ChartSettings; label: Key; hint: Key; dot?: string }[] = [
  { id: 'sma', label: 'stocks.chartSettings.sma', hint: 'stocks.chartSettings.sma.hint', dot: '#FFC857' },
  { id: 'ema', label: 'stocks.chartSettings.ema', hint: 'stocks.chartSettings.ema.hint', dot: '#B58CFF' },
  { id: 'bollinger', label: 'stocks.chartSettings.bollinger', hint: 'stocks.chartSettings.bollinger.hint', dot: '#7CC4FF' },
  { id: 'rsi', label: 'stocks.chartSettings.rsi', hint: 'stocks.chartSettings.rsi.hint', dot: '#B58CFF' },
  { id: 'previousClose', label: 'stocks.chartSettings.previousClose', hint: 'stocks.chartSettings.previousClose.hint' },
  { id: 'grid', label: 'stocks.chartSettings.grid', hint: 'stocks.chartSettings.grid.hint' },
  { id: 'percent', label: 'stocks.chartSettings.percent', hint: 'stocks.chartSettings.percent.hint' },
];

export function ChartSettingsSheet({
  visible,
  settings,
  onChange,
  onClose,
}: {
  visible: boolean;
  settings: ChartSettings;
  onChange: (s: ChartSettings) => void;
  onClose: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <GlassSurface tint={SHEET_GLASS} style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
        <View style={styles.grab} />
        <Text style={styles.title}>{t('stocks.chartSettings.title')}</Text>

        <Text style={styles.label}>{t('stocks.chartSettings.style')}</Text>
        <GlassGroup style={styles.segment}>
          {TYPES.map((ty) => (
            <GlassChip
              key={ty.id}
              flex
              height={38}
              label={t(ty.label)}
              selected={settings.type === ty.id}
              onPress={() => onChange({ ...settings, type: ty.id })}
              textStyle={{ fontSize: 14.5 }}
            />
          ))}
        </GlassGroup>

        <Text style={styles.label}>{t('stocks.chartSettings.indicators')}</Text>
        {TOGGLES.map((tg) => (
          <View key={tg.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <View style={styles.rowTitle}>
                {tg.dot && <View style={[styles.dot, { backgroundColor: tg.dot }]} />}
                <Text style={styles.rowText}>{t(tg.label)}</Text>
              </View>
              <Text style={styles.hint}>{t(tg.hint)}</Text>
            </View>
            <Switch
              value={Boolean(settings[tg.id])}
              onValueChange={(v) => {
                Haptics.selectionAsync();
                onChange({ ...settings, [tg.id]: v });
              }}
              trackColor={{ true: colors.up, false: 'rgba(255,255,255,0.14)' }}
            />
          </View>
        ))}
        <Text style={styles.fine}>{t('stocks.chartSettings.note')}</Text>
      </GlassSurface>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { paddingHorizontal: 20, paddingTop: 10, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  grab: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  title: { marginTop: 16, fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.fg },
  label: { marginTop: 20, marginBottom: 8, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  segment: { flexDirection: 'row', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 12 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowText: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
  hint: { marginTop: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  fine: { marginTop: 10, fontFamily: fonts.medium, fontSize: 12, color: colors.dim },
});
