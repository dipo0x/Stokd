import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { GlassIconButton } from '@/components/GlassIconButton';
import { TickerBadge } from '@/features/home/TickerBadge';
import { ApiError, askStokd, type Mix } from '@/lib/api';
import { useQuery } from '@/lib/cache';
import { t as tr, useT, type Key } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';

import { ReviewMix } from './ReviewMix';

/** Prompts worth tapping before you have typed anything. */
/** Translation keys; translate them where they are drawn or sent. */
export const ASK_STARTERS: Key[] = ['ask.starter.chips', 'ask.starter.calm', 'ask.starter.bigFive', 'ask.starter.moved'];
const FIXED_TWEAKS: Key[] = ['ask.tweak.equal', 'ask.tweak.25', 'ask.tweak.100'];

type Turn = { id: number; prompt: string; mix: Mix | null; error: string | null };

/**
 * Ask Stokd: type what you want, get a mix of stocks with a share of your budget on each, nudge it with
 * a tap, then review every line and let your wallet approve. The agent only proposes.
 */
export function AskScreen() {
  const t = useT();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ q?: string }>();
  const stocks = useQuery(queries.stocks()).data ?? null;
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [reviewing, setReviewing] = useState<Mix | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);
  const nextId = useRef(1);
  const latest = [...turns].reverse().find((x) => x.mix)?.mix ?? null;

  const ask = async (prompt: string) => {
    const clean = prompt.trim();
    if (!clean || busy) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setText('');
    const id = nextId.current++;
    setTurns((ts) => [...ts, { id, prompt: clean, mix: null, error: null }]);
    setBusy(true);
    try {
      const { mix } = await askStokd({
        prompt: clean,
        budgetUsd: latest?.budgetUsd,
        current: latest?.lines.map((l) => ({ address: l.address, pct: l.pct })),
      });
      setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, mix } : x)));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      // A server without Ask Stokd answers 404 (route missing) or 503 (no AI key): say so plainly, never the raw route.
      const msg =
        err instanceof ApiError
          ? err.status === 404 || err.code === 'ask_unavailable'
            ? tr('ask.unavailable')
            : err.message
          : tr('ask.offline');
      setTurns((ts) => ts.map((x) => (x.id === id ? { ...x, error: msg } : x)));
    } finally {
      setBusy(false);
    }
  };

  // Opened from a starter chip on Home: run it straight away.
  const ran = useRef(false);
  useEffect(() => {
    if (params.q && !ran.current) {
      ran.current = true;
      void ask(params.q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.q]);

  useEffect(() => {
    const id = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(id);
  }, [turns.length, busy]);

  const iconOf = (address: string) => stocks?.find((s) => s.address.toLowerCase() === address.toLowerCase())?.icon ?? null;

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.grabber} />
      <View style={styles.header}>
        <GlassIconButton icon="close" size={40} accessibilityLabel={t('common.close')} onPress={() => router.back()} />
        <Text style={styles.headerTitle}>{t('ask.title')}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {turns.length === 0 && (
          <View style={styles.intro}>
            <View style={styles.spark}>
              <Icon name="sparkles" size={26} color={colors.goldSoft} strokeWidth={1.7} />
            </View>
            <Text style={styles.introTitle}>{t('ask.intro.title')}</Text>
            <Text style={styles.introNote}>{t('ask.intro.note')}</Text>
            <View style={styles.starters}>
              {ASK_STARTERS.map((s) => (
                <Pressable key={s} accessibilityRole="button" onPress={() => ask(t(s))} style={({ pressed }) => [styles.starter, pressed && { opacity: 0.7 }]}>
                  <Text style={styles.starterText}>{t(s)}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {turns.map((turn, i) => {
          const isLatest = i === turns.length - 1;
          return (
            <View key={turn.id} style={styles.turn}>
              <Text style={styles.you}>{turn.prompt}</Text>
              {turn.mix ? (
                <MixCard mix={turn.mix} iconOf={iconOf} dim={!isLatest} />
              ) : turn.error ? (
                <Text style={styles.error}>{turn.error}</Text>
              ) : (
                <View style={styles.thinking}>
                  <ActivityIndicator size="small" color={colors.mute} />
                  <Text style={styles.thinkingText}>{t('ask.thinking')}</Text>
                </View>
              )}
              {turn.mix && isLatest && !busy && (
                <>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tweaks}>
                    {[...turn.mix.suggestions, ...FIXED_TWEAKS.map((f) => t(f)).filter((f) => !turn.mix!.suggestions.includes(f))].map((s) => (
                      <Pressable key={s} accessibilityRole="button" onPress={() => ask(s)} style={({ pressed }) => [styles.tweak, pressed && { opacity: 0.7 }]}>
                        <Text style={styles.tweakText}>{s}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                      setReviewing(turn.mix);
                    }}
                    style={({ pressed }) => [styles.review, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}
                  >
                    <Text style={styles.reviewText}>{t('ask.reviewBuy', { amount: `$${turn.mix.budgetUsd}` })}</Text>
                    <Icon name="arrowRight" size={18} color={colors.ink} strokeWidth={2.2} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const top = [...turn.mix!.lines].sort((a, b) => b.pct - a.pct)[0]!;
                      Haptics.selectionAsync();
                      router.push({ pathname: '/squad/new', params: { stock: top.address } });
                    }}
                    style={({ pressed }) => [styles.squad, pressed && { opacity: 0.7 }]}
                  >
                    <Icon name="users" size={16} color={colors.fg} strokeWidth={1.9} />
                    <Text style={styles.squadText}>{t('ask.squadInstead', { symbol: [...turn.mix.lines].sort((a, b) => b.pct - a.pct)[0]!.symbol })}</Text>
                  </Pressable>
                </>
              )}
            </View>
          );
        })}
      </ScrollView>

      <View style={[styles.composer, { paddingBottom: insets.bottom + 10 }]}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={latest ? t('ask.placeholder.change') : t('ask.placeholder.new')}
          placeholderTextColor={colors.dim}
          returnKeyType="send"
          onSubmitEditing={() => ask(text)}
          editable={!busy}
          style={styles.input}
          maxLength={400}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('ask.send')}
          disabled={busy || !text.trim()}
          onPress={() => ask(text)}
          style={({ pressed }) => [styles.send, (busy || !text.trim()) && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}
        >
          <Icon name="arrowUp" size={18} color={colors.ink} strokeWidth={2.4} />
        </Pressable>
      </View>

      <ReviewMix mix={reviewing} iconOf={iconOf} onClose={() => setReviewing(null)} />
    </KeyboardAvoidingView>
  );
}

export function MixCard({ mix, iconOf, dim }: { mix: Mix; iconOf: (a: string) => string | null; dim: boolean }) {
  return (
    <View style={[styles.card, dim && { opacity: 0.55 }]}>
      <Text style={styles.cardTitle}>{mix.title}</Text>
      <Text style={styles.cardSummary}>{mix.summary}</Text>
      <View style={styles.bar}>
        {mix.lines.map((l, i) => (
          <View key={l.address} style={{ flex: l.pct, backgroundColor: BAR[i % BAR.length], borderRadius: 2 }} />
        ))}
      </View>
      {mix.lines.map((l, i) => {
        const usd = (mix.budgetUsd * l.pct) / 100;
        return (
          <View key={l.address} style={[styles.line, i < mix.lines.length - 1 && styles.lineRule]}>
            <TickerBadge ticker={l.symbol} size={40} icon={iconOf(l.address)} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.lineTop}>
                <Text style={styles.sym}>{l.symbol}</Text>
                <View style={[styles.dot, { backgroundColor: BAR[i % BAR.length] }]} />
                <Text style={styles.pct}>{l.pct}%</Text>
                <View style={{ flex: 1 }} />
                <Text style={styles.usd}>${usd.toFixed(2)}</Text>
              </View>
              <Text style={styles.reason} numberOfLines={2}>
                {l.reason}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const BAR = [colors.goldSoft, colors.up, '#8B7CFF', '#6BB6FF', '#FF8A6B', '#FF7AC8'];

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  grabber: { alignSelf: 'center', marginTop: 8, width: 36, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.22)' },
  header: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerTitle: { fontFamily: fonts.bold, fontSize: 17, letterSpacing: tracking(-1.5, 17), color: colors.fg },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 22 },

  intro: { marginTop: 28, alignItems: 'center', gap: 14 },
  spark: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.12)' },
  introTitle: { textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 24, lineHeight: 30, letterSpacing: tracking(-2.5, 24), color: colors.fg },
  introNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, color: colors.mute, paddingHorizontal: 8 },
  starters: { marginTop: 10, width: '100%', gap: 8 },
  starter: { height: 50, paddingHorizontal: 18, borderRadius: 25, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)' },
  starterText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },

  turn: { gap: 12 },
  you: { alignSelf: 'flex-end', maxWidth: '82%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)', fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  thinkingText: { fontFamily: fonts.medium, fontSize: 14, color: colors.mute },
  error: { fontFamily: fonts.medium, fontSize: 14, color: colors.down },

  card: { borderRadius: 24, padding: 16, backgroundColor: 'rgba(255,255,255,0.055)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.07)' },
  cardTitle: { fontFamily: fonts.extrabold, fontSize: 19, letterSpacing: tracking(-2, 19), color: colors.fg },
  cardSummary: { marginTop: 4, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
  bar: { marginTop: 14, marginBottom: 6, height: 5, flexDirection: 'row', gap: 3 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  lineRule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  lineTop: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  sym: { fontFamily: fonts.extrabold, fontSize: 16, letterSpacing: tracking(-1, 16), color: colors.fg },
  dot: { width: 6, height: 6, borderRadius: 3 },
  pct: { fontFamily: fonts.bold, fontSize: 13, color: colors.subtle, fontVariant: ['tabular-nums'] },
  usd: { fontFamily: fonts.bold, fontSize: 15, color: colors.fg, fontVariant: ['tabular-nums'] },
  reason: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.mute },

  tweaks: { gap: 8, paddingRight: 20 },
  tweak: { height: 36, paddingHorizontal: 14, borderRadius: 18, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  tweakText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.fg },
  review: { height: 52, borderRadius: 26, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.pill },
  reviewText: { fontFamily: fonts.bold, fontSize: 15.5, letterSpacing: tracking(-0.5, 15.5), color: colors.ink },

  squad: { height: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.1)' },
  squadText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.fg },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)', backgroundColor: colors.bg },
  input: { flex: 1, height: 46, paddingHorizontal: 16, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.07)', fontFamily: fonts.medium, fontSize: 15.5, color: colors.fg },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pill },
});
