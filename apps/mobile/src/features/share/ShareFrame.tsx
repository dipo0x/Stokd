import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { GlassIconButton } from '@/components/GlassIconButton';
import { Icon } from '@/components/Icon';
import { useT } from '@/lib/i18n';
import { shareView, type ViewHandle } from '@/lib/snapshot';
import { colors, fonts } from '@/theme';

import { presets, useShareBackground } from './background';

type Props = {
  /** The card (or a row of cards). Draw `<CardBackground />` first inside each card. */
  children: ReactNode;
  /** Sits under the cards, e.g. page tabs. */
  footer?: ReactNode;
  /** What the Share button sends alongside a screenshot-ready card. */
  message: string;
  /** The card on screen right now; it is shared as a picture. */
  capture?: () => ViewHandle | null;
};

/**
 * The screen every share card lives in: page colour and glow, close button, the Background picker
 * (colours plus the person's own photo) and the Share button.
 */
export function ShareFrame({ children, footer, message, capture }: Props) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const bg = useShareBackground();
  const [picking, setPicking] = useState(false);
  const [sharing, setSharing] = useState(false);

  return (
    <View style={[styles.root, { backgroundColor: bg.preset.page }]}>
      <View pointerEvents="none" style={[styles.glow, { backgroundColor: bg.photoUri ? 'rgba(255,255,255,0.08)' : bg.preset.glow }]} />
      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        <GlassIconButton icon="close" accessibilityLabel={t('common.close')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
      </View>

      {children}
      {footer}

      {picking && (
        <View style={styles.swatches}>
          {presets.map((p, i) => (
            <Pressable
              key={p.name}
              accessibilityRole="button"
              accessibilityLabel={t('share.bgA11y', { name: t(p.name) })}
              onPress={() => {
                Haptics.selectionAsync();
                bg.choosePreset(i);
              }}
              style={[styles.swatch, !bg.photoUri && i === bg.presetIndex && styles.swatchOn]}
            >
              {/* The colour is its own full circle inside the ring, so no edge or box shows around it. */}
              <View style={[styles.swatchFill, { backgroundImage: p.card }]} />
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('share.usePhoto')}
            onPress={() => {
              Haptics.selectionAsync();
              if (bg.photo && !bg.usePhoto) bg.reusePhoto();
              else void bg.pickPhoto();
            }}
            style={[styles.swatch, styles.photoSwatch, !!bg.photoUri && styles.swatchOn]}
          >
            {bg.photo ? (
              <Image source={{ uri: bg.photo }} style={styles.photoThumb} />
            ) : (
              <Icon name="image" size={19} color="#FFFFFF" />
            )}
          </Pressable>
        </View>
      )}

      <View style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            Haptics.selectionAsync();
            setPicking((v) => !v);
          }}
          style={styles.bgButton}
        >
          {bg.photoUri ? (
            <Image source={{ uri: bg.photoUri }} style={styles.bgPreview} />
          ) : (
            <View style={[styles.bgPreview, { backgroundImage: bg.preset.card }]} />
          )}
          <Text style={styles.bgText}>{t('share.background')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={async () => {
            if (sharing) return;
            setSharing(true);
            try {
              await shareView(capture?.() ?? null, message);
            } catch (err) {
              Alert.alert(t('share.failedTitle'), err instanceof Error ? err.message : t('share.tryAgain'));
            } finally {
              setSharing(false);
            }
          }}
          style={({ pressed }) => [styles.shareButton, pressed && { opacity: 0.88 }]}
        >
          <Icon name="share" size={18} color={colors.ink} />
          <Text style={styles.shareText}>{t('share.share')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  glow: { position: 'absolute', top: 120, left: -40, right: -40, height: 360, borderRadius: 200, opacity: 0.7, filter: 'blur(90px)' },
  top: { paddingHorizontal: 20, flexDirection: 'row' },
  swatches: { position: 'absolute', left: 20, right: 20, bottom: 112, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  swatch: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatchFill: { width: 34, height: 34, borderRadius: 17 },
  swatchOn: { borderColor: '#FFFFFF' },
  photoSwatch: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.14)', borderColor: 'rgba(255,255,255,0.35)' },
  photoThumb: { width: '100%', height: '100%' },
  bottom: { position: 'absolute', left: 20, right: 20, bottom: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  bgButton: {
    height: 58,
    paddingLeft: 8,
    paddingRight: 22,
    borderRadius: 29,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  bgPreview: { width: 42, height: 42, borderRadius: 14, borderWidth: 1.5, borderColor: '#FFFFFF', overflow: 'hidden' },
  bgText: { fontFamily: fonts.bold, fontSize: 16, color: '#FFFFFF' },
  shareButton: {
    height: 58,
    paddingHorizontal: 34,
    borderRadius: 29,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundImage: 'linear-gradient(135deg, #B9FFD8, #5FE3A1)',
  },
  shareText: { fontFamily: fonts.extrabold, fontSize: 17, color: colors.ink },
});
