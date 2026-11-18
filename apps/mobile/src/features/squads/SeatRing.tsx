import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { Icon } from '@/components/Icon';
import { Person } from '@/features/avatars/Person';
import { paletteFor, TickerBadge } from '@/features/home/TickerBadge';
import { colors, fonts, tracking } from '@/theme';

type Props = {
  ticker: string;
  icon?: string | null;
  seats: number;
  taken: number;
  size: number;
  /** One avatar per taken seat, in join order. With 8 seats or fewer these sit on the ring. */
  people?: (string | null)[];
  /** Hide the "3/5" under the logo (used where the number is shown elsewhere). */
  quiet?: boolean;
};

const ON_RING_MAX = 8;

/**
 * A squad's table. The ring fills as seats are taken, in the stock's own colour; on the full version
 * each taken seat is the member's face and each empty one is an open chair waiting for a friend.
 */
export function SeatRing({ ticker, icon, seats, taken, size, people, quiet }: Props) {
  const p = paletteFor(ticker);
  const pct = seats ? Math.min(1, taken / seats) : 0;
  const onRing = !!people && seats <= ON_RING_MAX;
  const seat = onRing ? Math.round(size * (seats <= 4 ? 0.22 : seats <= 6 ? 0.19 : 0.16)) : 0;
  const stroke = onRing ? 3 : Math.max(5, size * 0.07);
  const r = (size - (onRing ? seat : stroke)) / 2 - (onRing ? 1 : 0);
  const circ = 2 * Math.PI * r;
  const logo = Math.round(size * (onRing ? 0.36 : 0.52));

  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.09)" strokeWidth={stroke} fill="none" />
        {pct > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={p.from}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${circ * pct} ${circ}`}
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
            fill="none"
          />
        )}
      </Svg>

      {onRing &&
        Array.from({ length: seats }, (_, i) => {
          const a = (-90 + (360 / seats) * i) * (Math.PI / 180);
          const cx = size / 2 + r * Math.cos(a);
          const cy = size / 2 + r * Math.sin(a);
          const filled = i < taken;
          return (
            <View
              key={i}
              style={[
                styles.seat,
                { width: seat, height: seat, borderRadius: seat / 2, left: cx - seat / 2, top: cy - seat / 2 },
                filled ? { borderColor: p.from, backgroundColor: colors.bg } : styles.seatOpen,
              ]}
            >
              {filled ? (
                <Person avatar={people![i] ?? null} size={seat - 6} />
              ) : (
                <Icon name="plus" size={Math.max(10, seat * 0.34)} color={colors.mute} strokeWidth={2.4} />
              )}
            </View>
          );
        })}

      <View style={styles.center} pointerEvents="none">
        <TickerBadge ticker={ticker} size={logo} icon={icon} />
        {!quiet && size >= 150 && (
          <Text style={styles.count}>
            {taken}
            <Text style={styles.of}> / {seats}</Text>
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  seat: { position: 'absolute', alignItems: 'center', justifyContent: 'center', borderWidth: 2.5 },
  seatOpen: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.26)', backgroundColor: 'rgba(12,11,10,0.9)' },
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
  count: { fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2, 20), color: colors.fg },
  of: { fontFamily: fonts.bold, color: colors.mute },
});
