import { useEffect, useState, type ReactNode } from 'react';
import { Modal, Pressable, StatusBar, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import type { ChartPoint } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { canRotate, lockLandscape, lockPortrait } from '@/lib/orientation';
import { colors, fonts } from '@/theme';

import { PriceChart } from './PriceChart';
import type { ChartSettings } from './chartSettings';

type Props = {
  visible: boolean;
  onClose: () => void;
  ticker: string;
  /** Formatted price line, e.g. "$212.40". */
  price: string;
  /** Formatted change line, coloured by the caller. */
  change?: ReactNode;
  /** The same formatting the stock page uses, so both read alike. */
  fmt: {
    usd: (v: number | null) => string;
    signedUsd: (v: number | null) => string;
    signedPct: (v: number | null) => string;
    time: (unix: number) => string;
    tone: (v: number | null) => string;
  };
  /** What the range is called when nobody is touching the chart ("past day"). */
  caption: string;
  points: ChartPoint[] | null;
  settings: ChartSettings;
  baseline?: number | null;
  /** The same range bar as the stock page, so ranges can be changed while turned. */
  rangeBar: ReactNode;
};

/**
 * The chart on its own, turned sideways. Opening it rotates the phone to landscape; closing it
 * puts the app back in portrait. The rest of the app stays locked to portrait.
 */
export function FullscreenChart({ visible, onClose, ticker, price, change, fmt, caption, points, settings, baseline, rangeBar }: Props) {
  const t = useT();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [scrub, setScrub] = useState<number | null>(null);

  // Opening starts with nothing scrubbed (reset while rendering).
  const [wasVisible, setWasVisible] = useState(false);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setScrub(null);
  }

  useEffect(() => {
    if (!visible) return;
    lockLandscape();
    return () => {
      lockPortrait();
    };
  }, [visible]);

  // Without the native module the phone can't rotate, so turn the screen's contents instead.
  const turned = !canRotate() && height > width;
  const W = turned ? height : width;
  const H = turned ? width : height;
  // Rotated 90° clockwise: screen top (island) becomes content left, screen bottom becomes content right.
  const padL = turned ? Math.max(insets.top, 20) : Math.max(insets.left, 20);
  const padR = turned ? Math.max(insets.bottom, 20) : Math.max(insets.right, 20);
  const padT = turned ? 16 : Math.max(insets.top, 12);
  const padB = turned ? 16 : Math.max(insets.bottom, 10);
  const chartW = W - padL - padR;
  const chartH = Math.max(120, H - padT - padB - 140);

  // Same readout as the stock page: the headline follows the finger, and the range's own numbers sit underneath.
  const active = scrub != null && points ? (points[scrub] ?? null) : null;
  const first = points?.[0]?.v ?? null;
  const values = points?.map((p) => p.v) ?? [];
  const move = active && first !== null ? active.v - first : points && first !== null ? points[points.length - 1]!.v - first : null;
  const movePct = move !== null && first ? (move / first) * 100 : null;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      supportedOrientations={['landscape', 'landscape-left', 'landscape-right', 'portrait']}
      onRequestClose={onClose}
    >
      <StatusBar hidden />
      <View
        style={[
          styles.root,
          { paddingLeft: padL, paddingRight: padR, paddingTop: padT },
          turned && { position: 'absolute', width: W, height: H, left: (width - W) / 2, top: (height - H) / 2, transform: [{ rotate: '90deg' }] },
        ]}
      >
        <View style={styles.header}>
          <Text style={styles.ticker}>{ticker}</Text>
          <Text style={styles.price}>{active ? fmt.usd(active.v) : price}</Text>
          {points && move !== null ? (
            <Text style={[styles.move, { color: fmt.tone(movePct) }]}>
              {fmt.signedUsd(move)} ({fmt.signedPct(movePct)})
            </Text>
          ) : (
            change
          )}
          <Text style={styles.caption}>{active ? fmt.time(active.t) : caption}</Text>
          <View style={{ flex: 1 }} />
          <Pressable accessibilityRole="button" accessibilityLabel={t('stocks.chart.closeFull')} hitSlop={12} onPress={onClose} style={styles.close}>
            <Icon name="close" size={18} color={colors.fg} strokeWidth={2.2} />
          </Pressable>
        </View>

        {points ? (
          <PriceChart points={points} width={chartW} height={chartH} settings={settings} active={scrub} onScrub={setScrub} baseline={baseline} />
        ) : (
          <View style={{ width: chartW, height: chartH, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={styles.note}>{t('stocks.detail.notEnoughHistory')}</Text>
          </View>
        )}

        {points && values.length > 1 && (
          <View style={styles.stats}>
            {[
              [t('stocks.chart.open'), fmt.usd(values[0]!)],
              [t('stocks.chart.high'), fmt.usd(Math.max(...values))],
              [t('stocks.chart.low'), fmt.usd(Math.min(...values))],
              [t('stocks.chart.last'), fmt.usd(values[values.length - 1]!)],
            ].map(([label, value]) => (
              <View key={label} style={styles.stat}>
                <Text style={styles.statLabel}>{label}</Text>
                <Text style={styles.statValue}>{value}</Text>
              </View>
            ))}
          </View>
        )}

        <View style={{ paddingBottom: padB }}>{rangeBar}</View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'baseline', gap: 12, paddingBottom: 6 },
  ticker: { fontFamily: fonts.extrabold, fontSize: 18, color: colors.fg },
  price: { fontFamily: fonts.extrabold, fontSize: 22, color: colors.fg },
  close: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.1)', alignSelf: 'center' },
  move: { fontFamily: fonts.bold, fontSize: 15 },
  caption: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute },
  stats: { flexDirection: 'row', gap: 22, paddingTop: 8 },
  stat: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  statLabel: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.mute },
  statValue: { fontFamily: fonts.bold, fontSize: 13.5, color: colors.fg },
  note: { fontFamily: fonts.semibold, fontSize: 14, color: colors.subtle },
});
