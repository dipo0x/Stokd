import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';

import { t } from '@/lib/i18n';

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

/** The character's name in the current language. Call at render time. */
export const avatarName = (id: AvatarId) => t(avatars[id].name);
export const avatarBg = (id: AvatarId) => avatars[id].bg;

/** A Stokd profile picture on its coloured tile, clipped to a rounded square. */
export function Avatar({ id, size, style }: { id: AvatarId; size: number; style?: StyleProp<ViewStyle> }) {
  return (
    // The tile colour sits under the picture and the picture bleeds a pixel past the edge, so no
    // hairline of white shows where the pixel art meets the rounded or circular clip.
    <View style={[styles.clip, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: avatarBg(id) }, style]}>
      <View style={{ position: 'absolute', top: -1, left: -1 }}>
        <SvgXml xml={tile[id]} width={size + 2} height={size + 2} />
      </View>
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
