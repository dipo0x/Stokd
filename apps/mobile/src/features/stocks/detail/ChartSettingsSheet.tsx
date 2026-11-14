import * as Haptics from 'expo-haptics';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, tracking } from '@/theme';

import type { ChartSettings, ChartType } from './chartSettings';

const TYPES: { id: ChartType; label: string }[] = [
  { id: 'area', label: 'Area' },
  { id: 'line', label: 'Line' },
  { id: 'candles', label: 'Candles' },
];

const TOGGLES: { id: keyof ChartSettings; label: string; hint: string; dot?: string }[] = [
  { id: 'sma', label: 'SMA 20', hint: 'Simple moving average', dot: '#FFC857' },
  { id: 'ema', label: 'EMA 50', hint: 'Exponential moving average', dot: '#B58CFF' },
  { id: 'bollinger', label: 'Bollinger bands', hint: '20 readings, 2 deviations', dot: '#7CC4FF' },
  { id: 'rsi', label: 'RSI 14', hint: 'Momentum, shown below the chart', dot: '#B58CFF' },
  { id: 'previousClose', label: 'Previous close line', hint: 'Dashed reference' },
  { id: 'grid', label: 'Grid', hint: 'Price and time lines' },
  { id: 'percent', label: 'Axis in percent', hint: 'Change from the left edge instead of dollars' },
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
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
        <View style={styles.grab} />
        <Text style={styles.title}>Chart settings</Text>

        <Text style={styles.label}>Style</Text>
        <View style={styles.segment}>
          {TYPES.map((t) => (
            <Text
              key={t.id}
              onPress={() => {
                Haptics.selectionAsync();
                onChange({ ...settings, type: t.id });
              }}
              style={[styles.seg, settings.type === t.id ? styles.segOn : styles.segOff]}
            >
              {t.label}
            </Text>
          ))}
        </View>

        <Text style={styles.label}>Indicators and display</Text>
        {TOGGLES.map((t) => (
          <View key={t.id} style={styles.row}>
            <View style={{ flex: 1 }}>
              <View style={styles.rowTitle}>
                {t.dot && <View style={[styles.dot, { backgroundColor: t.dot }]} />}
                <Text style={styles.rowText}>{t.label}</Text>
              </View>
              <Text style={styles.hint}>{t.hint}</Text>
            </View>
            <Switch
              value={Boolean(settings[t.id])}
              onValueChange={(v) => {
                Haptics.selectionAsync();
                onChange({ ...settings, [t.id]: v });
              }}
              trackColor={{ true: colors.up, false: 'rgba(255,255,255,0.14)' }}
            />
          </View>
        ))}
        <Text style={styles.fine}>Indicators are worked out from the NAV readings you see on the chart.</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { paddingHorizontal: 20, paddingTop: 10, backgroundColor: '#1A1917', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  grab: { alignSelf: 'center', width: 38, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)' },
  title: { marginTop: 16, fontFamily: fonts.extrabold, fontSize: 22, letterSpacing: tracking(-2, 22), color: colors.fg },
  label: { marginTop: 20, marginBottom: 8, fontFamily: fonts.semibold, fontSize: 12.5, color: colors.mute },
  segment: { flexDirection: 'row', gap: 8 },
  seg: { overflow: 'hidden', flex: 1, height: 38, lineHeight: 38, textAlign: 'center', borderRadius: 19, fontFamily: fonts.bold, fontSize: 14.5 },
  segOn: { backgroundColor: colors.pill, color: colors.ink },
  segOff: { backgroundColor: 'rgba(255,255,255,0.08)', color: colors.fg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, gap: 12 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  rowText: { fontFamily: fonts.bold, fontSize: 15.5, color: colors.fg },
  hint: { marginTop: 1, fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  fine: { marginTop: 10, fontFamily: fonts.medium, fontSize: 12, color: colors.dim },
});
