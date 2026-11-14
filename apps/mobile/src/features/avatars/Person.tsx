import { StyleSheet, View } from 'react-native';

import { colors } from '@/theme';

import { Avatar, isAvatarId } from './Avatar';

/** A person's picture as a circle, or an empty disc if they haven't picked one. */
export function Person({ avatar, size }: { avatar: string | null | undefined; size: number }) {
  if (isAvatarId(avatar)) return <Avatar id={avatar} size={size} style={{ borderRadius: size / 2 }} />;
  return <View style={[styles.empty, { width: size, height: size, borderRadius: size / 2 }]} />;
}

const styles = StyleSheet.create({ empty: { backgroundColor: colors.card2 } });
