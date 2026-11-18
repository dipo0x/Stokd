import Svg, { Circle, Path } from 'react-native-svg';

/** The Base network mark: a blue disc with the white ring and notch. */
export function BaseLogo({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityLabel="Base">
      <Circle cx={50} cy={50} r={50} fill="#0052FF" />
      <Path
        d="M50 84c18.8 0 34-15.2 34-34S68.8 16 50 16C32.2 16 17.6 29.7 16.1 47.1h45.1v5.8H16.1C17.6 70.3 32.2 84 50 84z"
        fill="#FFFFFF"
      />
    </Svg>
  );
}
