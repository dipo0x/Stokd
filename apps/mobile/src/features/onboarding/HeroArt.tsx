import {
  BlurMask,
  Canvas,
  Group,
  LinearGradient,
  Oval,
  RoundedRect,
  Shadow,
  vec,
} from '@shopify/react-native-skia';
import { useWindowDimensions } from 'react-native';
import { useDerivedValue } from 'react-native-reanimated';

import { ease, useKeyframes } from '@/motion';
import { ARTBOARD_WIDTH } from '@/theme';

const HEIGHT = 440;
const deg = (d: number) => {
  'worklet';
  return (d * Math.PI) / 180;
};

// Figma rotates counter-clockwise for positive angles; Skia is clockwise.
// Centers below are the rotated layers' centers in "hero art" coordinates.
const orbits = [
  { cx: 209.7, cy: 220.2, w: 460, h: 180, angle: 12, drift: 5, peak: 0.45 },
  { cx: 187.4, cy: 223.9, w: 380, h: 140, angle: -14, drift: -5, peak: 0.3 },
];

const capsules = [
  { x: 30, y: 150, h: 150, shine: 75, mid: '#D3CBB4', end: '#6E675A', delay: 0 },
  { x: 105, y: 85, h: 215, shine: 107.5, mid: '#D3CBB4', end: '#6E675A', delay: 0.12 },
  { x: 180, y: 20, h: 280, shine: 140, mid: '#E2D6AE', end: '#8F855C', delay: 0.24 },
];

// The capsule group is 300x330, rotated -14° in Figma. Figma places its center
// at x=165.6; nudged right so the capsules sit visually centered on screen.
const GROUP = { w: 300, h: 330, cx: 207, cy: 246.4, angle: -14 };

function Orbit({ orbit, active }: { orbit: (typeof orbits)[number]; active: boolean }) {
  const opacity = useKeyframes([[0.3, 0], [1.2, 1]], active);
  const drift = useKeyframes(
    [[0, 0], [4, orbit.drift, ease.inOut]],
    active,
    [[0, orbit.drift], [4, 0, ease.inOut], [8, orbit.drift, ease.inOut]],
  );
  const transform = useDerivedValue(() => [{ rotate: -deg(orbit.angle + drift.value) }]);
  const left = orbit.cx - orbit.w / 2;

  return (
    <Group opacity={opacity} origin={vec(orbit.cx, orbit.cy)} transform={transform}>
      <Oval
        x={left}
        y={orbit.cy - orbit.h / 2}
        width={orbit.w}
        height={orbit.h}
        style="stroke"
        strokeWidth={1.2}
      >
        <LinearGradient
          start={vec(left, 0)}
          end={vec(left + orbit.w, 0)}
          colors={['rgba(217,208,174,0)', `rgba(233,225,198,${orbit.peak})`, 'rgba(217,208,174,0)']}
        />
      </Oval>
    </Group>
  );
}

function Capsule({ capsule, active }: { capsule: (typeof capsules)[number]; active: boolean }) {
  const d = capsule.delay;
  const opacity = useKeyframes([[d, 0], [d + 0.5, 1]], active);
  const lift = useKeyframes(
    [[d, 70], [d + 0.9, 0, ease.outBack]],
    active,
    // Gentle float once it lands.
    [[0, 0], [1.5, -8, ease.inOut], [2.9, 0, ease.inOut]],
  );
  const transform = useDerivedValue(() => [{ translateY: lift.value }]);
  const { x, y, h } = capsule;

  return (
    <Group opacity={opacity} transform={transform}>
      {/* drop shadow */}
      <RoundedRect x={x} y={y + 22} width={64} height={h} r={32} color="rgba(0,0,0,0.55)">
        <BlurMask blur={22} style="normal" />
      </RoundedRect>
      <RoundedRect x={x} y={y} width={64} height={h} r={32}>
        <LinearGradient
          start={vec(0, y)}
          end={vec(0, y + h)}
          colors={['#FBF7EA', capsule.mid, capsule.end]}
          positions={[0, 0.45, 1]}
        />
        <Shadow dx={-5} dy={5} blur={4} color="rgba(255,255,255,0.85)" inner />
        <Shadow dx={8} dy={-10} blur={9} color="rgba(58,51,38,0.55)" inner />
      </RoundedRect>
      <RoundedRect x={x + 13} y={y + 16} width={9} height={capsule.shine} r={5}>
        <LinearGradient
          start={vec(0, y + 16)}
          end={vec(0, y + 16 + capsule.shine)}
          colors={['rgba(255,255,255,0.9)', 'rgba(255,255,255,0)']}
        />
        <BlurMask blur={1} style="normal" />
      </RoundedRect>
    </Group>
  );
}

/** Three champagne capsules rising out of two drifting orbits. */
export function HeroArt({ active, top }: { active: boolean; top: number }) {
  const { width } = useWindowDimensions();
  const scale = width / ARTBOARD_WIDTH;

  return (
    <Canvas
      pointerEvents="none"
      style={{ position: 'absolute', left: 0, top, width, height: HEIGHT * scale }}
    >
      <Group transform={[{ scale }]}>
        <Oval x={40} y={70} width={320} height={320} color="rgba(107,91,74,0.45)">
          <BlurMask blur={55} style="normal" />
        </Oval>
        <Oval x={190} y={40} width={200} height={200} color="rgba(138,124,90,0.25)">
          <BlurMask blur={45} style="normal" />
        </Oval>
        {orbits.map((o) => (
          <Orbit key={o.angle} orbit={o} active={active} />
        ))}
        <Group
          transform={[
            { translateX: GROUP.cx - GROUP.w / 2 },
            { translateY: GROUP.cy - GROUP.h / 2 },
          ]}
        >
          <Group origin={vec(GROUP.w / 2, GROUP.h / 2)} transform={[{ rotate: -deg(GROUP.angle) }]}>
            {capsules.map((c) => (
              <Capsule key={c.x} capsule={c} active={active} />
            ))}
          </Group>
        </Group>
      </Group>
    </Canvas>
  );
}

