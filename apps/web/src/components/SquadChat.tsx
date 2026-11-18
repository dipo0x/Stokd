'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { MixCard, ReviewMix, useStockIcons } from '@/components/MixCard';
import { Skel } from '@/components/ui';
import { api, ApiError, type ChatMessage, type Mix, type SquadChat as Chat } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { short } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const POLL_MS = 4_000;
const MAX_LEN = 1000;
/** Posting stays open for 7 days after the deadline (docs/squad-chat.md). */
const OPEN_AFTER_DEADLINE_MS = 7 * 24 * 3.6e6;

type Pending = { key: string; body: string; ask: boolean; seen: string | null };

const byId = (a: ChatMessage, b: ChatMessage) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);
function merge(prev: ChatMessage[], add: ChatMessage[]) {
  if (!add.length) return prev;
  const all = new Map(prev.map((m) => [m.id, m]));
  for (const m of add) all.set(m.id, m);
  return [...all.values()].sort(byId);
}
const lastId = (c: Chat | undefined) => c?.messages.at(-1)?.id ?? null;
const isNotMember = (e: unknown) => e instanceof ApiError && e.status === 403;

/** Stokd's mark in the thread: a small four-point sparkle. */
function Sparkle({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden style={{ display: 'block', flex: 'none' }}>
      <path d="M11 2.5c.5 4.8 2.7 7 7.5 7.5-4.8.5-7 2.7-7.5 7.5-.5-4.8-2.7-7-7.5-7.5 4.8-.5 7-2.7 7.5-7.5z" />
      <path d="M19 15c.2 2 1 2.8 3 3-2 .2-2.8 1-3 3-.2-2-1-2.8-3-3 2-.2 2.8-1 3-3z" />
    </svg>
  );
}

/**
 * The squad's shared thread with Stokd. Members (creator and seat holders) read and post; everyone in the
 * squad sees the same messages, polled every 4 s while the tab is visible. Stokd only talks: a mix it
 * proposes is bought from the reader's own wallet through the same review as Ask Stokd.
 */
export function SquadChat({ squadId, symbol, deadline }: { squadId: string; symbol: string | null; deadline: string }) {
  const { address, user } = useAuth();
  const { locale, t } = useI18n();
  const me = address?.toLowerCase() ?? null;
  const qc = useQueryClient();
  const key = ['squad-chat', squadId];
  const iconOf = useStockIcons();

  const chat = useQuery({
    queryKey: key,
    queryFn: async () => {
      const r = await api.squadChat(squadId, lastId(qc.getQueryData<Chat>(key)) ?? undefined);
      // Read the cache again after the request: a send may have merged messages in meanwhile.
      const cur = qc.getQueryData<Chat>(key);
      return { messages: merge(cur?.messages ?? [], r.messages), members: r.members ?? cur?.members ?? [] };
    },
    refetchInterval: (q) => (isNotMember(q.state.error) ? false : POLL_MS),
    retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2,
  });

  const [text, setText] = useState('');
  const [askStokd, setAskStokd] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [closed, setClosed] = useState(() => Date.now() > new Date(deadline).getTime() + OPEN_AFTER_DEADLINE_MS);
  const [review, setReview] = useState<Mix | null>(null);
  const nextKey = useRef(1);
  const thread = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const messages = chat.data?.messages ?? [];
  // A pending message disappears as soon as the stored copy arrives (from the poll or the send).
  const shown = pending.filter(
    (p) => !messages.some((m) => m.author?.address.toLowerCase() === me && m.body === p.body && (p.seen == null || BigInt(m.id) > BigInt(p.seen))),
  );
  const thinking = pending.some((p) => p.ask);
  const latestMix = [...messages].reverse().find((m) => m.mix)?.id ?? null;

  // Keep the newest message in view unless the reader has scrolled up to read.
  useLayoutEffect(() => {
    const el = thread.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.length, shown.length, thinking]);

  const send = async (raw: string, ask: boolean) => {
    const body = raw.trim();
    if (!body || closed) return;
    if (body.length > MAX_LEN) return setProblem(t('squad.chat.tooLong', { n: MAX_LEN }));
    const k = `p${nextKey.current++}`;
    const asks = ask || /^@stokd\b/i.test(body);
    setPending((p) => [...p, { key: k, body, ask: asks, seen: lastId(qc.getQueryData<Chat>(key)) }]);
    setText('');
    setProblem(null);
    stick.current = true;
    try {
      const r = await api.postSquadChat(squadId, body, ask);
      qc.setQueryData<Chat>(key, (prev) => ({ messages: merge(prev?.messages ?? [], r.messages), members: prev?.members ?? [] }));
    } catch (err) {
      setText((cur) => cur || body);
      if (err instanceof ApiError && err.code === 'chat_closed') {
        setClosed(true);
        setProblem(t('squad.chat.closed'));
      } else if (err instanceof ApiError && err.status === 429) {
        setProblem(t('squad.chat.rateLimited'));
      } else if (isNotMember(err)) {
        qc.invalidateQueries({ queryKey: key });
      } else {
        setProblem(err instanceof Error ? err.message : t('squad.chat.sendFailed'));
      }
    } finally {
      setPending((p) => p.filter((x) => x.key !== k));
    }
  };

  if (chat.isLoading) return <div className="card sc"><div style={{ padding: 16 }}><Skel h={160} /></div></div>;
  if (isNotMember(chat.error)) {
    return (
      <div className="card sc-locked">
        <div className="t">{t('squad.chat.locked.title')}</div>
        <div className="s">{t('squad.chat.locked.body')}</div>
      </div>
    );
  }
  if (chat.error && !chat.data) {
    return <div className="card sc-locked"><div className="t">{t('squad.chat.loadFailed')}</div><div className="s">{chat.error.message}</div></div>;
  }

  const starters = [
    t('squad.chat.starter.timing'),
    symbol ? t('squad.chat.starter.moved', { symbol }) : t('squad.chat.starter.movedThis'),
    t('squad.chat.starter.mix'),
  ];
  const myName = user?.handle ? `@${user.handle}` : me ? short(me) : t('squad.chat.you');

  return (
    <div className="card flat sc">
      <div
        className="sc-thread"
        ref={thread}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {messages.length === 0 && shown.length === 0 && (
          <div className="sc-empty">
            <div className="t" style={{ display: 'flex', alignItems: 'center', gap: 6 }}><span className="mute"><Sparkle /></span>{t('squad.chat.empty.title')}</div>
            <div className="s" style={{ whiteSpace: 'normal' }}>{t('squad.chat.empty.body')}</div>
            {!closed && (
              <div className="sc-starters">
                {starters.map((s) => <button key={s} className="pill" onClick={() => send(s, true)}>{s}</button>)}
              </div>
            )}
          </div>
        )}

        {messages.map((m, i) => {
          if (m.kind === 'system') return <div key={m.id} className="sc-system">{m.body}</div>;
          const prev = messages[i - 1];
          const who = m.kind === 'stokd' ? 'stokd' : m.author?.address.toLowerCase() ?? '';
          const prevWho = prev && prev.kind !== 'system' ? (prev.kind === 'stokd' ? 'stokd' : prev.author?.address.toLowerCase() ?? '') : null;
          const lead = who !== prevWho;
          const mine = m.kind === 'text' && who === me;
          const at = new Date(m.createdAt).toLocaleString(locale);
          if (m.kind === 'stokd') {
            return (
              <div key={m.id} className={`sc-msg stokd ${lead ? 'lead' : ''}`}>
                {lead && <div className="sc-who"><Sparkle />Stokd</div>}
                {m.body && <div className="sc-bubble" title={at}>{m.body}</div>}
                {m.mix && (
                  <MixCard mix={m.mix} iconOf={iconOf}>
                    {m.id === latestMix && !closed && m.mix.suggestions.length > 0 && (
                      <div className="ask-tweaks">
                        {m.mix.suggestions.map((s) => <button key={s} className="pill" disabled={thinking} onClick={() => send(s, true)}>{s}</button>)}
                      </div>
                    )}
                    <button className="btn" style={{ marginTop: 14, width: '100%' }} onClick={() => setReview(m.mix)}>
                      {t('mix.reviewBuy', { budget: `$${m.mix.budgetUsd}` })}
                    </button>
                  </MixCard>
                )}
              </div>
            );
          }
          return (
            <div key={m.id} className={`sc-msg ${mine ? 'me' : ''} ${lead ? 'lead' : ''}`}>
              {lead && !mine && <div className="sc-who">{m.author?.handle ? `@${m.author.handle}` : m.author ? short(m.author.address) : t('squad.chat.someone')}</div>}
              <div className="sc-bubble" title={at}>{m.body}</div>
            </div>
          );
        })}

        {shown.map((p, i) => {
          const prev = i > 0 ? 'me' : messages.at(-1)?.kind === 'text' ? messages.at(-1)!.author?.address.toLowerCase() : null;
          return (
            <div key={p.key} className={`sc-msg me pending ${prev === me || prev === 'me' ? '' : 'lead'}`} aria-label={t('squad.chat.sending', { name: myName })}>
              <div className="sc-bubble">{p.body}</div>
            </div>
          );
        })}

        {thinking && (
          <div className="sc-msg stokd lead">
            <div className="sc-who"><Sparkle />Stokd</div>
            <div className="sc-bubble sc-thinking">{t('squad.chat.thinking')}</div>
          </div>
        )}
      </div>

      {problem && <div className="err sc-err">{problem}</div>}

      {closed ? (
        <div className="sc-foot">{t('squad.chat.closed')}</div>
      ) : (
        <>
          <form className="sc-composer" onSubmit={(e) => { e.preventDefault(); send(text, askStokd); }}>
            <button type="button" className={`sc-toggle ${askStokd ? 'on' : ''}`} aria-pressed={askStokd} onClick={() => setAskStokd((v) => !v)} title={t('squad.chat.askToggleTitle')}>
              <Sparkle />{t('squad.chat.askToggle')}
            </button>
            <input
              className="search"
              value={text}
              onChange={(e) => { setText(e.target.value); setProblem(null); }}
              placeholder={askStokd ? t('squad.chat.placeholderAsk') : t('squad.chat.placeholder')}
              maxLength={MAX_LEN}
            />
            <button className="btn" type="submit" disabled={!text.trim()}>{t('squad.chat.send')}</button>
          </form>
          <div className="sc-foot">{t('squad.chat.foot')}</div>
        </>
      )}

      {review && <ReviewMix mix={review} iconOf={iconOf} onClose={() => setReview(null)} />}
    </div>
  );
}
