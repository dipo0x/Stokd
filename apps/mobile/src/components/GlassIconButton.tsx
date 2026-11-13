import { BlurView } from 'expo-blur';
import { Pressable, StyleSheet } from 'react-native';

import { colors } from '@/theme';

import { Icon, type IconName } from './Icon';

type Props = {
  icon: IconName;
  onPress: () => void;
  accessibilityLabel: string;
};

export function GlassIconButton({ icon, onPress, accessibilityLabel }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.button, pressed && { opacity: 0.7 }]}
    >
      <BlurView intensity={24} tint="dark" style={StyleSheet.absoluteFill} />
      <Icon name={icon} color={colors.fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 46,
    height: 46,
    borderRadius: 23,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
});
