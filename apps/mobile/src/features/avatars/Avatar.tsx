import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { avatarIds, avatars, avatarSvg, type AvatarId } from './art';

export { avatarIds, type AvatarId };

// Markup is static per id, so build it once.
const tile = Object.fromEntries(avatarIds.map((id) => [id, avatarSvg(id)])) as Record<AvatarId, string>;
const bare = Object.fromEntries(avatarIds.map((id) => [id, avatarSvg(id, { background: false })])) as Record<
  AvatarId,
  string
>;

export const isAvatarId = (value: string | null | undefined): value is AvatarId =>
  Boolean(value && value in tile);

export const avatarName = (id: AvatarId) => avatars[id].name;
export const avatarBg = (id: AvatarId) => avatars[id].bg;

/** A Stokd profile picture on its coloured tile, clipped to a rounded square. */
export function Avatar({ id, size, style }: { id: AvatarId; size: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.clip, { width: size, height: size, borderRadius: size * 0.28 }, style]}>
      <SvgXml xml={tile[id]} width={size} height={size} />
    </View>
  );
}

/** The character alone on a transparent canvas, for large previews over its own colour. */
export function AvatarArt({ id, size }: { id: AvatarId; size: number }) {
  return <SvgXml xml={bare[id]} width={size} height={size} />;
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden' },
});
