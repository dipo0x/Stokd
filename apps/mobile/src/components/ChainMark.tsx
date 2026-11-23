import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import type { StockChain } from '@/lib/api';
import { useT } from '@/lib/i18n';

/**
 * The chain a stock is bought on, as a tiny brand mark beside its name: Base's blue square or Solana's
 * three bars. The only place the chain shows; nothing else in the flow talks about it.
 */
export function ChainMark({ chain, size = 13 }: { chain: StockChain; size?: number }) {
  const t = useT();
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t(chain === 'solana' ? 'stocks.chain.solana' : 'stocks.chain.base')}
      style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
    >
      {chain === 'solana' ? <SolanaMark size={size} /> : <BaseMark size={size} />}
    </View>
  );
}

/** Base's mark: a blue square, just softened at the corners. Inset a touch so it weighs the same as Solana's bars. */
function BaseMark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16">
      <Rect x={1.5} y={1.5} width={13} height={13} rx={3} fill="#0052FF" />
    </Svg>
  );
}

/** Solana's three slanted bars, purple to green, on the official 398 x 312 artboard. */
function SolanaMark({ size }: { size: number }) {
  return (
    <Svg width={size} height={size * (312 / 398)} viewBox="0 0 398 312">
      <Defs>
        <LinearGradient id="sol" x1="40" y1="312" x2="358" y2="0" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#9945FF" />
          <Stop offset="1" stopColor="#14F195" />
        </LinearGradient>
      </Defs>
      <Path
        fill="url(#sol)"
        d="M64.6 237.9c2.4-2.4 5.7-3.8 9.2-3.8h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1l62.7-62.7zM64.6 3.8C67.1 1.4 70.4 0 73.8 0h317.4c5.8 0 8.7 7 4.6 11.1l-62.7 62.7c-2.4 2.4-5.7 3.8-9.2 3.8H6.5c-5.8 0-8.7-7-4.6-11.1L64.6 3.8zM333.1 120.1c-2.4-2.4-5.7-3.8-9.2-3.8H6.5c-5.8 0-8.7 7-4.6 11.1l62.7 62.7c2.4 2.4 5.7 3.8 9.2 3.8h317.4c5.8 0 8.7-7 4.6-11.1l-62.7-62.7z"
      />
    </Svg>
  );
}
