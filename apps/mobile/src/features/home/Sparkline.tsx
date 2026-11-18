import { useId } from 'react';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';

import { colors } from '@/theme';

type Props = { data: number[]; width: number; height: number; /** Overrides the green/red chosen from the trend. */ color?: string; fill?: boolean };

/** Tiny price chart: green when the line ends higher than it began, red when lower. */
export function Sparkline({ data, width, height, color, fill = true }: Props) {
  // Many sparklines share a screen; each fill needs its own id or they borrow one another's colour.
  const id = `fade${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const range = max - min || 1;
  const pad = 2;
  const pts = data.map((v, i) => [
    (i / (data.length - 1)) * width,
    pad + (1 - (v - min) / range) * (height - pad * 2),
  ]);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x!.toFixed(1)} ${y!.toFixed(1)}`).join(' ');
  const tone = color ?? (data[data.length - 1]! >= data[0]! ? colors.up : colors.down);
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={tone} stopOpacity={0.28} />
          <Stop offset="1" stopColor={tone} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      {fill && <Path d={area} fill={`url(#${id})`} />}
      <Path d={line} stroke={tone} strokeWidth={1.8} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
