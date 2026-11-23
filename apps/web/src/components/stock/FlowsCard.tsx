'use client';

import { useQuery } from '@tanstack/react-query';
import { api, type StockFlows } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { agoShort, isMint, short, tokenAmount } from './fmt';
import { SIcon } from './icons';

const signed = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${tokenAmount(Math.abs(v))}`;
const tone = (v: number | null) => (v == null || v === 0 ? '' : v > 0 ? 'up' : 'down');

/**
 * Tokens created and redeemed on Base (mints and burns), net change in supply, and the latest of each,
 * linking to Basescan. Only for a token that exists: hidden entirely when none has ever been issued.
 */
export function FlowsCard({ address }: { address: string }) {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['flows', address], queryFn: () => api.flows(address), enabled: !isMint(address), staleTime: 30_000, refetchInterval: 60_000 });
  const f: StockFlows | undefined = q.data;
  if (!f || f.supply == null || f.supply <= 0) return null;
  const since = f.since ? new Date(f.since).toLocaleDateString(locale, { month: 'short', day: 'numeric' }) : null;
  const num = (v: number | null) => (v == null ? '—' : tokenAmount(v));
  const net = (v: number | null) => (v == null ? '—' : signed(v));
  const stats = [
    { k: t('flows.created24h'), v: num(f.created24h), cls: '' },
    { k: t('flows.redeemed24h'), v: num(f.redeemed24h), cls: '' },
    { k: t('flows.net24h'), v: net(f.supplyChange24h), cls: tone(f.supplyChange24h) },
    { k: t('flows.net7d'), v: net(f.supplyChange7d), cls: tone(f.supplyChange7d) },
    { k: t('flows.supply'), v: num(f.supply), cls: '' },
  ];

  return (
    <section className="tm-card" style={{ marginTop: 12 }} aria-label={t('flows.title')}>
      <div className="tm-pane-h">
        <b>{t('flows.title')}</b>
        <span className="tm-fine">{t('flows.intro')}</span>
      </div>
      <div className="tm-stats" style={{ margin: 0 }}>
        {stats.map((s) => (
          <div key={s.k} className="tm-stat">
            <div className="k">{s.k}</div>
            <div className={`v num ${s.cls}`}>{s.v}</div>
          </div>
        ))}
      </div>
      {f.recent.length > 0 ? (
        <div className="tm-table-wrap">
          <table className="tm-table">
            <thead>
              <tr><th>{t('flows.kind')}</th><th>{t('flows.wallet')}</th><th className="r">{t('flows.amount')}</th><th className="r">{t('flows.when')}</th><th /></tr>
            </thead>
            <tbody>
              {f.recent.slice(0, 10).map((r, i) => (
                <tr key={`${r.txHash}-${i}`}>
                  <td className={r.kind === 'created' ? 'up' : 'down'}>{t(r.kind === 'created' ? 'flows.created' : 'flows.redeemed')}</td>
                  <td className="num">{short(r.wallet)}</td>
                  <td className="r num">{tokenAmount(r.amount)}</td>
                  <td className="r mute">{agoShort(r.at, t)}</td>
                  <td className="r">
                    <a href={`https://basescan.org/tx/${r.txHash}`} target="_blank" rel="noreferrer" title={t('flows.tx')} aria-label={t('flows.tx')}>
                      <SIcon name="external" size={13} />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        since && <div className="tm-empty sm">{t('flows.none', { date: since })}</div>
      )}
      <div className="tm-fine" style={{ padding: '10px 16px 14px' }}>{since ? t('flows.since', { date: since }) : t('flows.notTracked')}</div>
    </section>
  );
}
