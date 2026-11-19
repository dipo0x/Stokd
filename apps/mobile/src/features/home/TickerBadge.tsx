import { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';

import { logoSrc } from '@/lib/logo';
import { fonts } from '@/theme';

type Palette = { from: string; to: string; tint: string; ink?: string };

/** HSL to #rrggbb, so the colours work anywhere React Native takes a colour string. */
function hsl(h: number, sat: number, light: number) {
  const s = sat / 100;
  const l = light / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('')}`;
}

const cache = new Map<string, Palette>();

/**
 * A stock's colour, worked out from its ticker so every one of the hundreds of listings gets its
 * own saturated hue and no stock is special-cased in code. Same ticker, same colour, every time.
 */
export function paletteFor(ticker: string): Palette {
  const hit = cache.get(ticker);
  if (hit) return hit;
  // FNV-1a, then the golden ratio to spread neighbouring hashes around the colour wheel.
  let hash = 0x811c9dc5;
  for (const ch of ticker) {
    hash ^= ch.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const h = Math.round(((hash * 0.618033988749895) % 1) * 360) % 360;
  const mid = hsl(h, 70, 50);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(mid.slice(i, i + 2), 16));
  // The tint is pre-blended into the card colour and kept opaque: gradients interpolate without
  // premultiplying alpha, so a translucent stop reads far more saturated across the run than at its end.
  const card = [26, 25, 23] as const;
  const mix = [r, g, b].map((c, i) => Math.round(card[i]! + (c - card[i]!) * 0.22).toString(16).padStart(2, '0')).join('');
  const p = { from: hsl(h, 78, 66), to: hsl(h, 72, 40), tint: `#${mix}` };
  cache.set(ticker, p);
  return p;
}

/**
 * Round stock tile: the company icon from Coinbase's Tokenized Stocks API when there is one,
 * otherwise a solid disc in the ticker's colour with the ticker's first letter. A broken image falls back too.
 */
export function TickerBadge({ ticker, size, icon }: { ticker: string; size: number; icon?: string | null }) {
  const [failed, setFailed] = useState(false);
  const p = paletteFor(ticker);
  const round = { width: size, height: size, borderRadius: size / 2 };

  if (icon && !failed) {
    return (
      <View style={[styles.badge, round, styles.iconWrap]}>
        <Image source={{ uri: logoSrc(icon) }} style={round} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />
      </View>
    );
  }
  return (
    // No logo: the ticker's own colour, solid, so every stock reads as itself instead of one grey.
    <View style={[styles.badge, round, { backgroundColor: p.to }]}>
      <Text style={[styles.letter, { fontSize: size * 0.42, color: '#FFFFFF' }]}>{ticker.charAt(0)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center' },
  // No backing colour: Coinbase's icons are opaque squares (many are black), and a white backing
  // shows as a thin white ring where the circle's edge is anti-aliased.
  iconWrap: { overflow: 'hidden' },
  letter: { fontFamily: fonts.extrabold },
});
