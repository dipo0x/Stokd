'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { ActivityRow, localDay } from '@/components/ActivityRow';
import { Icon } from '@/components/Icon';
import { LoadError } from '@/components/LoadError';
import { Skel } from '@/components/ui';
import { api, type CalendarDay } from '@/lib/api';
import { pct, usd } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${usd(Math.abs(n))}`;

/** Profit and loss by day, from the portfolio's daily closes, with a drilldown for any day. */
export default function CalendarPage() {
  const { locale, t } = useI18n();
  const tz = useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC', []);
  const [cursor, setCursor] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [picked, setPicked] = useState<string | null>(null);
  const month = monthKey(cursor);
  const cal = useQuery({ queryKey: ['calendar', month, tz], queryFn: () => api.calendar(month, tz) });
  // What moved on the wallet, on both networks, for the drilldown.
  const main = useQuery({ queryKey: ['activity', 'mainnet'], queryFn: () => api.activity('mainnet') });
  const test = useQuery({ queryKey: ['activity', 'testnet'], queryFn: () => api.activity('testnet') });

  const byDay = new Map<string, CalendarDay>((cal.data?.days ?? []).map((d) => [d.date, d]));
  const biggest = Math.max(1e-9, ...(cal.data?.days ?? []).map((d) => Math.abs(d.pnl)));
  const first = cursor.getDay();
  const count = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  const today = localDay(Date.now());
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2026, 10, 1 + i).toLocaleDateString(locale, { weekday: 'short' })); // 1 Nov 2026 is a Sunday
  const monthName = cursor.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
  const move = (by: number) => {
    setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + by, 1));
    setPicked(null);
  };

  const day = picked ? byDay.get(picked) : undefined;
  const events = picked ? [...(main.data?.items ?? []), ...(test.data?.items ?? [])].filter((i) => localDay(i.at) === picked).sort((a, b) => b.at.localeCompare(a.at)) : [];
  const last = cal.data?.lastClose;
  const n = cal.data?.days.length ?? 0;

  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">{t('calendar.eyebrow')}</div>
          <h1>{t('calendar.title')}</h1>
          <div className="sub">{t('calendar.sub')}</div>
        </div>
        <button className="btn ghost" onClick={() => { cal.refetch(); main.refetch(); test.refetch(); }} disabled={cal.isFetching}>
          <Icon name="refresh" size={16} />{t('calendar.refresh')}
        </button>
      </div>

      <div className="grid g3">
        <div className="card stat">
          <div className="k">{t('calendar.monthPnl')}</div>
          <div className={`v num ${cal.data && cal.data.monthPnl > 0 ? 'up' : cal.data && cal.data.monthPnl < 0 ? 'down' : ''}`}>{cal.data ? signed(cal.data.monthPnl) : '–'}</div>
          <div className="s">{t(n === 1 ? 'calendar.days.one' : 'calendar.days.other', { n })}</div>
        </div>
        <div className="card stat">
          <div className="k">{t('calendar.value')}</div>
          <div className="v num">{last ? usd(last.value) : '–'}</div>
          <div className="s">{last ? t('calendar.lastClose', { date: new Date(`${last.date}T12:00:00`).toLocaleDateString(locale, { month: 'short', day: 'numeric' }) }) : t('calendar.noClose')}</div>
        </div>
        <div className="card stat">
          <div className="k">{t('calendar.zone')}</div>
          <div className="v">{monthName}</div>
          <div className="s">{tz.replace(/_/g, ' ')}</div>
        </div>
      </div>

      <div className="cal-wrap">
        <section className="card cal">
          <header className="cal-head">
            <div>
              <h2>{monthName}</h2>
              <div className="s">{t('calendar.legend')}</div>
            </div>
            <div className="cal-nav">
              <button className="icon-btn" onClick={() => move(-1)} aria-label={t('calendar.prev')}><Icon name="back" size={18} /></button>
              <button className="icon-btn" onClick={() => move(1)} aria-label={t('calendar.next')}><Icon name="next" size={18} /></button>
            </div>
          </header>
          {(cal.isError && !cal.data) ? (
            <LoadError error={cal.error} onRetry={() => cal.refetch()} />
          ) : (
            <div className="cal-grid">
              {weekdays.map((w) => <div key={w} className="cal-wd">{w}</div>)}
              {Array.from({ length: first }, (_, i) => <div key={`pad${i}`} />)}
              {Array.from({ length: count }, (_, i) => {
                const date = `${month}-${String(i + 1).padStart(2, '0')}`;
                const d = byDay.get(date);
                const strength = d ? Math.min(1, Math.abs(d.pnl) / biggest) : 0;
                const tone = !d || d.pnl === 0 ? '' : d.pnl > 0 ? 'gain' : 'loss';
                return (
                  <button
                    key={date}
                    className={`cal-day ${d ? 'has' : ''} ${tone} ${picked === date ? 'on' : ''} ${date === today ? 'today' : ''} ${date > today ? 'future' : ''}`}
                    style={tone ? ({ '--k': `${Math.round(8 + strength * 30)}%` } as React.CSSProperties) : undefined}
                    onClick={() => setPicked(date)}
                    disabled={date > today}
                  >
                    <span className="cal-n num">{i + 1}</span>
                    {d && (
                      <>
                        <span className={`cal-pct num ${tone === 'gain' ? 'up' : tone === 'loss' ? 'down' : 'mute'}`}>{pct(d.pnlPct ?? 0)}</span>
                        <span className="cal-pnl num">{signed(d.pnl)}</span>
                        <span className="cal-close num">{t('calendar.close', { value: usd(d.close) })}</span>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}
          {cal.isLoading && <Skel h={300} />}
          {cal.data && n === 0 && <div className="cal-none">{t('calendar.none')}</div>}
        </section>

        <aside className="card cal-drill">
          <h2>{t('calendar.drill')}</h2>
          <div className="s">{picked ? new Date(`${picked}T12:00:00`).toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric' }) : t('calendar.drillSub')}</div>
          {!picked ? (
            <div className="cal-pick">
              <Icon name="calendar" size={22} />
              <div className="t">{t('calendar.pick.title')}</div>
              <p>{t('calendar.pick.body')}</p>
            </div>
          ) : (
            <>
              {day ? (
                <div className="cal-facts">
                  <div><span>{t('calendar.d.pnl')}</span><b className={`num ${day.pnl > 0 ? 'up' : day.pnl < 0 ? 'down' : ''}`}>{signed(day.pnl)} <small>{pct(day.pnlPct ?? 0)}</small></b></div>
                  <div><span>{t('calendar.d.close')}</span><b className="num">{usd(day.close)}</b></div>
                  <div><span>{t('calendar.d.invested')}</span><b className="num">{usd(day.invested)}</b></div>
                </div>
              ) : (
                <p className="cal-muted">{t('calendar.d.noClose')}</p>
              )}
              <h3>{t('calendar.d.events')}</h3>
              {events.length === 0 ? (
                <p className="cal-muted">{t('calendar.d.noEvents')}</p>
              ) : (
                <div className="cal-events">{events.map((i) => <ActivityRow key={i.id} item={i} />)}</div>
              )}
            </>
          )}
        </aside>
      </div>
    </>
  );
}
