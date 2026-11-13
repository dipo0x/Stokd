import { BlurMask, Canvas, Oval } from '@shopify/react-native-skia';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { ARTBOARD_WIDTH } from '@/theme';

export type Glow = {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  /** Figma layer blur radius. */
  blur: number;
};

/** The soft blurred light that sits behind every onboarding screen. */
export const topGlows: Glow[] = [
  { x: -60, y: -150, width: 460, height: 340, color: 'rgba(90,76,66,0.55)', blur: 130 },
  { x: 200, y: -110, width: 300, height: 260, color: 'rgba(74,66,80,0.45)', blur: 120 },
];

export function Ambient({ glows }: { glows: Glow[] }) {
  const { width } = useWindowDimensions();
  const scale = width / ARTBOARD_WIDTH;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Canvas style={StyleSheet.absoluteFill}>
        {glows.map((g, i) => (
          <Oval key={i} x={g.x * scale} y={g.y} width={g.width * scale} height={g.height} color={g.color}>
            <BlurMask blur={g.blur / 2} style="normal" />
          </Oval>
        ))}
      </Canvas>
    </View>
  );
}
