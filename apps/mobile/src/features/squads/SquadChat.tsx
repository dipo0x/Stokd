import * as Haptics from 'expo-haptics';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { ScreenHeader } from '@/components/ScreenHeader';
import { GlassChip } from '@/components/Glass';
import { MixCard } from '@/features/ask/AskScreen';
import { ReviewMix } from '@/features/ask/ReviewMix';
import { Person } from '@/features/avatars/Person';
import { tickerOf } from '@/features/home/format';
import { useStockIcons } from '@/features/stocks/useStockIcons';
import { ApiError, fetchSquadChat, postSquadChat, type ChatMessage, type Mix, type PublicUser, type SquadDetail, type User } from '@/lib/api';
import { getCached, setCached, useQuery } from '@/lib/cache';
import { t as tr, useT } from '@/lib/i18n';
import { queries } from '@/lib/queries';
import { colors, fonts, tracking } from '@/theme';
import { useNow } from '@/lib/useNow';

const POLL_MS = 4_000;
/** Messages kept on the phone per squad. */
const KEEP = 150;
const MAX_TEXT = 1000;
/** Posting closes this long after the deadline; the thread stays readable. */
const POST_WINDOW_MS = 7 * 24 * 3600 * 1000;

type ChatState = { messages: ChatMessage[]; members: PublicUser[]; /** Newest id seen by polling, so a post never makes a poll skip others' messages. */ cursor: string | null };

// Per account: dropped when someone else signs in.
const keyOf = (squadId: string) => `me:squad-chat:${squadId}`;
/** Ids are bigserials sent as strings: compare by length, then text. */
const byId = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
const newer = (a: string | null, b: string | null) => (a === null ? b : b === null ? a : byId(a, b) >= 0 ? a : b);

function merge(prev: ChatMessage[], next: ChatMessage[]) {
  const all = new Map(prev.map((m) => [m.id, m]));
  for (const m of next) all.set(m.id, m);
  return [...all.values()].sort((a, b) => byId(a.id, b.id)).slice(-KEEP);
}

/** True when this person may read the squad's chat: its creator, or a seat that was not refunded. */
export function inSquad(data: SquadDetail | null | undefined, address: string | null | undefined) {
  if (!data || !address) return false;
  const me = address.toLowerCase();
  return data.squad.creator.toLowerCase() === me || data.members.some((m) => !m.refunded && m.address.toLowerCase() === me);
}

export function chatOpen(data: SquadDetail | null | undefined) {
  return !!data && Date.now() <= new Date(data.squad.deadline).getTime() + POST_WINDOW_MS;
}

/**
 * The squad's thread, shown at once from the phone's copy and polled every 4 s while the screen using
 * it is focused. Only asks for what is newer than the last message it has.
 */
export function useSquadChat(squadId: string | undefined, enabled: boolean) {
  const [state, setState] = useState<ChatState | null>(() => (squadId ? (getCached<ChatState>(keyOf(squadId)) ?? null) : null));
  const [error, setError] = useState<ApiError | null>(null);
  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  });

  const apply = useCallback(
    (messages: ChatMessage[], members?: PublicUser[], polled?: boolean) => {
      if (!squadId) return;
      const prev = latest.current;
      const top = polled && messages.length ? messages[messages.length - 1]!.id : null;
      const next: ChatState = {
        messages: merge(prev?.messages ?? [], messages),
        members: members ?? prev?.members ?? [],
        cursor: polled ? newer(prev?.cursor ?? null, top) : (prev?.cursor ?? null),
      };
      latest.current = next;
      setState(next);
      setCached(keyOf(squadId), next);
    },
    [squadId],
  );

  const denied = error?.code === 'not_in_squad';

  useFocusEffect(
    useCallback(() => {
      if (!squadId || !enabled || denied) return;
      // Another screen may have moved the thread on while this one was in the background.
      const saved = getCached<ChatState>(keyOf(squadId));
      if (saved && saved !== latest.current && newer(saved.cursor, latest.current?.cursor ?? null) === saved.cursor) {
        latest.current = saved;
        setState(saved);
      }
      const ctl = new AbortController();
      let busy = false;
      const tick = async () => {
        if (busy) return;
        busy = true;
        try {
          const res = await fetchSquadChat(squadId, latest.current?.cursor ?? undefined, ctl.signal);
          if (ctl.signal.aborted) return;
          apply(res.messages, res.members, true);
          setError(null);
        } catch (err) {
          if (ctl.signal.aborted) return;
          if (err instanceof ApiError && err.code !== 'aborted') setError(err);
        } finally {
          busy = false;
        }
      };
      void tick();
      const timer = setInterval(tick, POLL_MS);
      return () => {
        clearInterval(timer);
        ctl.abort();
      };
    }, [squadId, enabled, denied, apply]),
  );

  const send = useCallback(
    async (text: string, askStokd: boolean) => {
      if (!squadId) return;
      const { messages } = await postSquadChat(squadId, text, askStokd);
      apply(messages);
    },
    [squadId, apply],
  );

  return { messages: state?.messages ?? [], members: state?.members ?? [], loaded: !!state, error, denied, send };
}

// ---------------------------------------------------------------- section inside the squad screen

/** "Squad chat" on the squad screen: the last few messages and a way into the full thread. Members only. */
export function SquadChatSection({ data }: { data: SquadDetail }) {
  const t = useT();
  const me = useQuery(queries.me()).data as User | undefined;
  const member = inSquad(data, me?.address);
  const chat = useSquadChat(data.squad.id, member);
  if (!member || chat.denied) return null;

  const recent = chat.messages.slice(-3);
  const open = () => {
    Haptics.selectionAsync();
    router.push({ pathname: '/squad/[id]/chat', params: { id: data.squad.id } });
  };

  return (
    <>
      <Text style={styles.h2}>{t('squads.chat.title')}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={t('squads.chat.openA11y')} onPress={open} style={({ pressed }) => [styles.preview, pressed && { opacity: 0.85 }]}>
        {recent.length === 0 ? (
          <View style={styles.previewEmpty}>
            <View style={styles.markSmall}>
              <Icon name="sparkles" size={15} color={colors.goldSoft} strokeWidth={1.8} />
            </View>
            <Text style={styles.previewEmptyText}>{chat.loaded ? t('squads.chat.previewEmpty') : t('squads.chat.loadingThread')}</Text>
          </View>
        ) : (
          recent.map((m) => <PreviewRow key={m.id} m={m} mine={!!me && m.author?.address.toLowerCase() === me.address.toLowerCase()} />)
        )}
        <View style={styles.openRow}>
          <Text style={styles.openText}>{t('squads.chat.open')}</Text>
          <Icon name="arrowRight" size={16} color={colors.ink} strokeWidth={2.2} />
        </View>
      </Pressable>
    </>
  );
}

function PreviewRow({ m, mine }: { m: ChatMessage; mine: boolean }) {
  const t = useT();
  if (m.kind === 'system') {
    return (
      <Text style={styles.previewSystem} numberOfLines={1}>
        {m.body}
      </Text>
    );
  }
  const stokd = m.kind === 'stokd';
  return (
    <View style={styles.previewRow}>
      {stokd ? (
        <View style={styles.markSmall}>
          <Icon name="sparkles" size={13} color={colors.goldSoft} strokeWidth={1.8} />
        </View>
      ) : (
        <Person avatar={m.author?.avatar} size={26} />
      )}
      <Text style={styles.previewText} numberOfLines={2}>
        <Text style={[styles.previewName, stokd && { color: colors.goldSoft }]}>{stokd ? 'Stokd' : mine ? t('squads.chat.you') : nameOf(m.author)} </Text>
        {m.mix ? `${m.body} · ${m.mix.title}` : m.body}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------- full screen

const nameOf = (u: PublicUser | null) => (u?.handle ? `@${u.handle}` : u ? `${u.address.slice(0, 6)}…` : tr('squads.chat.someone'));
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

type Pending = { text: string; ask: boolean };

/**
 * The squad's shared thread with Stokd. Everyone in the squad sees every question, every answer and any
 * mix Stokd proposes. Stokd only talks; "Review and buy" goes through the person's own wallet.
 */
export function SquadChatScreen() {
  const t = useT();
  const now = useNow(15_000);
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const squadId = String(id);
  const squad = useQuery(queries.squad(squadId)).data ?? null;
  const me = useQuery(queries.me()).data as User | undefined;
  const iconOf = useStockIcons();
  const chat = useSquadChat(squadId, true);
  const [text, setText] = useState('');
  const [ask, setAsk] = useState(false);
  const [pending, setPending] = useState<Pending | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [reviewing, setReviewing] = useState<Mix | null>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  const ticker = squad ? tickerOf(squad.squad) : null;
  const myAddress = me?.address.toLowerCase() ?? null;
  const isClosed = closed || (!!squad && !chatOpen(squad));
  const busy = !!pending;
  const lastMixId = [...chat.messages].reverse().find((m) => m.mix)?.id ?? null;
  const starters = [
    t('squads.chat.starter.timing'),
    ticker ? t('squads.chat.starter.moved', { ticker }) : t('squads.chat.starter.movedAny'),
    t('squads.chat.starter.mix'),
  ];

  const last = chat.messages[chat.messages.length - 1]?.id;
  useEffect(() => {
    const timer = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(timer);
  }, [last, pending]);

  const send = async (raw: string, askStokd: boolean) => {
    const clean = raw.trim();
    if (!clean || busy || isClosed) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setText('');
    setProblem(null);
    // A message that starts with @stokd asks Stokd even with the Ask switch off (the server reads the prefix too).
    setPending({ text: clean, ask: askStokd || /^@stokd\b/i.test(clean) });
    try {
      await chat.send(clean, askStokd);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'chat_closed') setClosed(true);
      else setText(clean);
      setProblem(
        err instanceof ApiError
          ? err.code === 'offline'
            ? tr('squads.chat.sendOffline')
            : err.status === 429
              ? tr('squads.chat.rateLimited')
              : err.message
          : tr('squads.chat.sendFail'),
      );
    } finally {
      setPending(null);
    }
  };

  // Our own post shows as soon as it is stored (a poll may bring it back before Stokd has answered).
  const pendingShown = pending && !chat.messages.some((m) => m.kind === 'text' && m.author?.address.toLowerCase() === myAddress && m.body === pending.text && now - new Date(m.createdAt).getTime() < 120_000);

  if (chat.denied) {
    return (
      <View style={styles.root}>
        <ScreenHeader title={t('squads.chat.title')} />
        <Text style={styles.center}>{t('squads.chat.denied')}</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title={ticker ? t('squads.chat.titleTicker', { ticker }) : t('squads.chat.title')} />

      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {!chat.loaded && !chat.error && (
          <View style={styles.thinking}>
            <ActivityIndicator size="small" color={colors.mute} />
            <Text style={styles.thinkingText}>{t('squads.chat.loadingThread')}</Text>
          </View>
        )}
        {!chat.loaded && chat.error && <Text style={styles.center}>{chat.error.code === 'offline' ? t('squads.chat.offline') : chat.error.message}</Text>}

        {chat.loaded && chat.messages.length === 0 && !pending && (
          <View style={styles.intro}>
            <View style={styles.spark}>
              <Icon name="sparkles" size={26} color={colors.goldSoft} strokeWidth={1.7} />
            </View>
            <Text style={styles.introTitle}>{t('squads.chat.introTitle')}</Text>
            <Text style={styles.introNote}>{t('squads.chat.introNote')}</Text>
            {!isClosed && (
              <View style={styles.starters}>
                {starters.map((s) => (
                  <Pressable key={s} accessibilityRole="button" onPress={() => send(s, true)} style={({ pressed }) => [styles.starter, pressed && { opacity: 0.7 }]}>
                    <Icon name="sparkles" size={15} color={colors.goldSoft} strokeWidth={1.8} />
                    <Text style={styles.starterText}>{s}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}

        {chat.messages.map((m, i) => {
          const prev = chat.messages[i - 1];
          const latestMix = m.id === lastMixId;
          const sameRun = !!prev && prev.kind === m.kind && prev.author?.address === m.author?.address && m.kind !== 'system';
          return (
            <Bubble
              key={m.id}
              m={m}
              mine={!!myAddress && m.author?.address.toLowerCase() === myAddress}
              showHead={!sameRun}
              iconOf={iconOf}
              onReview={(mix) => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
                setReviewing(mix);
              }}
              // Follow-ups under the newest mix only, like the web: tapping one asks Stokd to tweak it.
              suggestions={latestMix && !isClosed ? m.mix?.suggestions ?? [] : []}
              onSuggest={(s) => send(s, true)}
              suggestDisabled={busy}
            />
          );
        })}

        {pending && pendingShown && (
          <View style={[styles.row, styles.rowMine]}>
            <Text style={[styles.bubble, styles.bubbleMine, styles.bubbleText, { opacity: 0.6 }]}>{pending.text}</Text>
          </View>
        )}
        {pending?.ask && (
          <View style={styles.thinking}>
            <View style={styles.markSmall}>
              <Icon name="sparkles" size={13} color={colors.goldSoft} strokeWidth={1.8} />
            </View>
            <Text style={styles.thinkingText}>{t('squads.chat.thinking')}</Text>
          </View>
        )}
      </ScrollView>

      {isClosed ? (
        <View style={[styles.closed, { paddingBottom: insets.bottom + 14 }]}>
          <Text style={styles.closedText}>{t('squads.chat.closed')}</Text>
        </View>
      ) : (
        <View style={[styles.composer, { paddingBottom: insets.bottom + 10 }]}>
          {!!problem && <Text style={styles.problem}>{problem}</Text>}
          <View style={styles.toolRow}>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: ask }}
              accessibilityLabel={t('squads.chat.ask')}
              onPress={() => {
                Haptics.selectionAsync();
                setAsk((a) => !a);
              }}
              style={({ pressed }) => [styles.askChip, ask && styles.askChipOn, pressed && { opacity: 0.75 }]}
            >
              <Icon name="sparkles" size={14} color={ask ? colors.ink : colors.goldSoft} strokeWidth={1.9} />
              <Text style={[styles.askChipText, ask && { color: colors.ink }]}>{t('squads.chat.ask')}</Text>
            </Pressable>
          </View>
          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={ask ? t('squads.chat.placeholderAsk') : t('squads.chat.placeholder')}
              placeholderTextColor={colors.dim}
              multiline
              editable={!busy}
              style={styles.input}
              maxLength={MAX_TEXT}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('squads.chat.send')}
              disabled={busy || !text.trim()}
              onPress={() => send(text, ask)}
              style={({ pressed }) => [styles.send, ask && { backgroundColor: colors.goldSoft }, (busy || !text.trim()) && { opacity: 0.35 }, pressed && { opacity: 0.7 }]}
            >
              {busy ? <ActivityIndicator size="small" color={colors.ink} /> : <Icon name="arrowUp" size={18} color={colors.ink} strokeWidth={2.4} />}
            </Pressable>
          </View>
        </View>
      )}

      <ReviewMix mix={reviewing} iconOf={iconOf} onClose={() => setReviewing(null)} />
    </KeyboardAvoidingView>
  );
}

function Bubble({
  m,
  mine,
  showHead,
  iconOf,
  onReview,
  suggestions,
  onSuggest,
  suggestDisabled,
}: {
  m: ChatMessage;
  mine: boolean;
  showHead: boolean;
  iconOf: (a: string) => string | null;
  onReview: (mix: Mix) => void;
  suggestions: string[];
  onSuggest: (s: string) => void;
  suggestDisabled: boolean;
}) {
  const t = useT();
  if (m.kind === 'system') {
    return <Text style={styles.system}>{m.body}</Text>;
  }

  if (mine) {
    return (
      <View style={[styles.row, styles.rowMine, !showHead && styles.rowTight]}>
        <Text style={[styles.bubble, styles.bubbleMine, styles.bubbleText]}>{m.body}</Text>
      </View>
    );
  }

  const stokd = m.kind === 'stokd';
  return (
    <View style={[styles.row, !showHead && styles.rowTight]}>
      <View style={styles.avatarCol}>
        {showHead &&
          (stokd ? (
            <View style={styles.mark}>
              <Icon name="sparkles" size={15} color={colors.goldSoft} strokeWidth={1.8} />
            </View>
          ) : (
            <Person avatar={m.author?.avatar} size={30} />
          ))}
      </View>
      <View style={styles.theirs}>
        {showHead && (
          <Text style={styles.head}>
            <Text style={[styles.headName, stokd && { color: colors.goldSoft }]}>{stokd ? 'Stokd' : nameOf(m.author)}</Text>
            {`  ${timeOf(m.createdAt)}`}
          </Text>
        )}
        <Text style={[styles.bubble, stokd ? styles.bubbleStokd : styles.bubbleOther, styles.bubbleText]}>{m.body}</Text>
        {m.mix && (
          <View style={styles.mixWrap}>
            <MixCard mix={m.mix} iconOf={iconOf} dim={false} />
            {suggestions.length > 0 && (
              <View style={styles.suggestions}>
                {suggestions.map((s) => (
                  <GlassChip key={s} label={s} height={34} onPress={suggestDisabled ? undefined : () => onSuggest(s)} textStyle={styles.suggestionText} leading={<Icon name="sparkles" size={13} color={colors.goldSoft} strokeWidth={1.8} />} />
                ))}
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => onReview(m.mix!)}
              style={({ pressed }) => [styles.review, pressed && { opacity: 0.85, transform: [{ scale: 0.99 }] }]}
            >
              <Text style={styles.reviewText}>{t('squads.chat.review', { amount: m.mix.budgetUsd })}</Text>
              <Icon name="arrowRight" size={18} color={colors.ink} strokeWidth={2.2} />
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const GOLD_TINT = 'rgba(217,208,174,0.10)';
const GOLD_EDGE = 'rgba(217,208,174,0.22)';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { marginTop: 60, textAlign: 'center', fontFamily: fonts.medium, fontSize: 15, color: colors.mute, paddingHorizontal: 24 },
  body: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 20 },

  intro: { marginTop: 24, alignItems: 'center', gap: 14, paddingHorizontal: 4 },
  spark: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.12)' },
  introTitle: { textAlign: 'center', fontFamily: fonts.extrabold, fontSize: 24, lineHeight: 30, letterSpacing: tracking(-2.5, 24), color: colors.fg },
  introNote: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, color: colors.mute, paddingHorizontal: 8 },
  starters: { marginTop: 10, width: '100%', gap: 8 },
  starter: { minHeight: 50, paddingHorizontal: 18, paddingVertical: 12, borderRadius: 25, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.08)' },
  starterText: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.fg },

  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 14 },
  rowTight: { marginTop: 4 },
  rowMine: { justifyContent: 'flex-end' },
  avatarCol: { width: 30, paddingTop: 20 },
  theirs: { flex: 1, alignItems: 'flex-start', gap: 4 },
  head: { fontFamily: fonts.medium, fontSize: 12, color: colors.dim, marginLeft: 4 },
  headName: { fontFamily: fonts.bold, fontSize: 12.5, color: colors.subtle },
  bubble: { maxWidth: '86%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18, overflow: 'hidden' },
  bubbleText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.fg },
  bubbleMine: { maxWidth: '82%', backgroundColor: 'rgba(255,255,255,0.1)', borderBottomRightRadius: 6 },
  bubbleOther: { backgroundColor: colors.card, borderTopLeftRadius: 6 },
  bubbleStokd: { maxWidth: '100%', backgroundColor: GOLD_TINT, borderWidth: StyleSheet.hairlineWidth, borderColor: GOLD_EDGE, borderTopLeftRadius: 6 },
  mark: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.14)' },
  markSmall: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(217,208,174,0.14)' },
  system: { marginTop: 14, alignSelf: 'center', textAlign: 'center', maxWidth: '86%', fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, color: colors.mute },

  mixWrap: { alignSelf: 'stretch', gap: 10, marginTop: 4 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggestionText: { fontSize: 13, maxWidth: 240 },
  review: { height: 50, borderRadius: 25, paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.pill },
  reviewText: { fontFamily: fonts.bold, fontSize: 15.5, letterSpacing: tracking(-0.5, 15.5), color: colors.ink },

  thinking: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6, marginTop: 14 },
  thinkingText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.mute },

  composer: { paddingHorizontal: 16, paddingTop: 10, gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)', backgroundColor: colors.bg },
  problem: { fontFamily: fonts.medium, fontSize: 13, color: colors.down },
  toolRow: { flexDirection: 'row' },
  askChip: { height: 32, paddingHorizontal: 12, borderRadius: 16, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: GOLD_TINT, borderWidth: StyleSheet.hairlineWidth, borderColor: GOLD_EDGE },
  askChipOn: { backgroundColor: colors.goldSoft, borderColor: colors.goldSoft },
  askChipText: { fontFamily: fonts.bold, fontSize: 13, color: colors.goldSoft },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { flex: 1, minHeight: 46, maxHeight: 120, paddingHorizontal: 16, paddingTop: 13, paddingBottom: 13, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.07)', fontFamily: fonts.medium, fontSize: 15.5, color: colors.fg },
  send: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pill },
  closed: { paddingHorizontal: 20, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.08)' },
  closedText: { textAlign: 'center', fontFamily: fonts.medium, fontSize: 14, color: colors.mute },

  h2: { marginHorizontal: 20, marginTop: 30, fontFamily: fonts.extrabold, fontSize: 20, letterSpacing: tracking(-2.5, 20), color: colors.fg },
  preview: { marginHorizontal: 20, marginTop: 12, padding: 14, gap: 12, borderRadius: 24, backgroundColor: colors.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.07)' },
  previewEmpty: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  previewEmptyText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.mute },
  previewRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  previewName: { fontFamily: fonts.bold, color: colors.fg },
  previewText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.body },
  previewSystem: { fontFamily: fonts.medium, fontSize: 13, color: colors.mute, textAlign: 'center' },
  openRow: { height: 44, borderRadius: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.pill },
  openText: { fontFamily: fonts.bold, fontSize: 15, letterSpacing: tracking(-0.5, 15), color: colors.ink },
});
