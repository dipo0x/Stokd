import { View } from 'react-native';

// Bar geometry on the 96pt master mark.
const bars = [
  { left: 23.04, top: 53.76, height: 26.88, to: '#9C926A' },
  { left: 40.32, top: 39.36, height: 41.28, to: '#9C926A' },
  { left: 57.6, top: 23.04, height: 57.6, to: '#B8AE7E' },
];

export function LogoMark({ size = 96 }: { size?: number }) {
  const s = size / 96;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: 26.88 * s,
        backgroundImage: 'linear-gradient(225deg, #2C2925, #141311)',
        boxShadow: `inset 0 ${1.5 * s}px 0 rgba(255,255,255,0.08)`,
      }}
    >
      {bars.map((bar) => (
        <View
          key={bar.left}
          style={{
            position: 'absolute',
            left: bar.left * s,
            top: bar.top * s,
            width: 15.36 * s,
            height: bar.height * s,
            borderRadius: 7.68 * s,
            backgroundImage: `linear-gradient(180deg, #F6EDCF, ${bar.to})`,
          }}
        />
      ))}
    </View>
  );
}
