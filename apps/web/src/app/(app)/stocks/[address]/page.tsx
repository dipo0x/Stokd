'use client';

import '@/components/stock/terminal.css';
import { use, useState } from 'react';
import { BoostCallout } from '@/components/stock/BoostCallout';
import { ChartCard } from '@/components/stock/ChartCard';
import { FlowsCard } from '@/components/stock/FlowsCard';
import { isMint, tickerOf } from '@/components/stock/fmt';
import { useLive, useStockQueries, useTrades, useWatching } from '@/components/stock/hooks';
import { useT } from '@/lib/i18n';
import { InfoTabs } from '@/components/stock/InfoTabs';
import { MarketList } from '@/components/stock/MarketList';
import { PoolCard } from '@/components/stock/PoolCard';
import type { Hover } from '@/components/stock/PriceChart';
import { StockHeader } from '@/components/stock/StockHeader';
import { TogetherCard } from '@/components/stock/TogetherCard';
import { TradePanel } from '@/components/stock/TradePanel';
import { EquivalentTrade } from '@/components/stock/EquivalentTrade';

/**
 * A stock as a trading terminal: markets on the left, price and chart in the middle, the trade on the right.
 * Keyed by its 0x token on Base, or by its Solana mint when it isn't on Base at all.
 */
export default function StockPage({ params }: { params: Promise<{ address: string }> }) {
  const { address: raw } = use(params);
  // A mint is base58, where case matters; only a 0x address can be lowercased.
  const address = isMint(raw) ? raw : raw.toLowerCase();
  const mint = isMint(address);
  const t = useT();
  const q = useStockQueries(address);
  const [hover, setHover] = useState<Hover>(null);

  const listed = q.stocks.data?.find((s) => s.address.toLowerCase() === address.toLowerCase());
  // The market endpoint is the source of truth; the cached list answers first so the page doesn't wait.
  const market = mint ? null : q.market.data !== undefined ? q.market.data : listed && listed.market !== undefined ? listed.market : q.market.isError ? null : undefined;
  const tradable = !!market;
  // Bought on Solana with no Base market: squads, Base pool, trades and holders don't apply, and Buy goes through the xStock.
  const xstock = market ? null : (q.detail.data?.xstock ?? listed?.xstock ?? null);
  const onSolana = !market && (q.detail.data?.chain ?? listed?.chain ?? (mint ? 'solana' : 'base')) === 'solana';
  const live = useLive(address, tradable);
  const trades = useTrades(address, tradable);
  const watching = useWatching(address);

  const d = q.detail.data;
  const stockRef = d?.stock ?? (listed ? { address: listed.address, symbol: listed.symbol, name: listed.name, decimals: listed.decimals, icon: listed.icon } : null);
  const ticker = stockRef ? tickerOf(stockRef.symbol) : '';
  const nav = d?.quote?.nav ?? null;
  const poolPrice = tradable ? (live.price ?? market?.priceUsd ?? null) : null;
  const unitPrice = poolPrice ?? nav;

  return (
    <div className="tm">
      <div className="tm-crumbs">
        <span>{t('stock.header.crumb')}</span>
        <span>/</span>
        <b>{ticker || '…'}</b>
      </div>
      <div className="tm-grid">
        <div className="tm-a-list">
          <MarketList stocks={q.stocks.data} loading={q.stocks.isLoading} current={address} />
        </div>

        <div className="tm-a-head">
          {d ? (
            <StockHeader
              detail={d}
              market={market}
              live={live}
              spark={listed?.price?.spark ?? null}
              hover={hover}
              watching={watching}
              holders={q.holders.data?.count ?? null}
              openSquads={q.squads.data?.length ?? null}
              onSolana={onSolana}
            />
          ) : (q.detail.isError && !q.detail.data) ? (
            <section className="tm-card tm-error">
              <div className="t">{t('stock.header.loadError')}</div>
              <div className="s">{q.detail.error instanceof Error ? q.detail.error.message : ''}</div>
              <button className="tm-btn sm" onClick={() => q.detail.refetch()}>{t('stock.header.retry')}</button>
            </section>
          ) : (
            <section className="tm-card tm-head">
              <div className="tm-skel-head"><div className="skel" style={{ width: 52, height: 52, borderRadius: 14 }} /><div style={{ flex: 1 }}><div className="skel" style={{ width: 160, height: 22 }} /><div className="skel" style={{ width: 240, height: 14, marginTop: 8 }} /></div></div>
              <div className="skel" style={{ width: 220, height: 40, marginTop: 18 }} />
              <div className="tm-stats">{Array.from({ length: 10 }, (_, i) => <div key={i} className="tm-stat"><div className="skel" style={{ height: 34 }} /></div>)}</div>
              <div className="tm-loading" role="status"><span className="tm-ring" /><b>{t('stock.loading.title')}</b><span>{t('stock.loading.sub')}</span></div>
            </section>
          )}
        </div>

        <div className="tm-a-chart">
          {d ? (
            <ChartCard address={address} detail={d} tradable={tradable} onSolana={onSolana} live={live} onHover={setHover} hover={hover} />
          ) : (q.detail.isError && !q.detail.data) ? null : (
            <section className="tm-card"><div className="skel" style={{ height: 420 }} /></section>
          )}
        </div>

        <div className="tm-a-tabs">
          {d ? (
            <InfoTabs
              detail={d}
              ticker={ticker}
              tradable={tradable}
              onSolana={onSolana}
              trades={{ data: trades.data?.trades, loading: trades.isLoading }}
              squads={{ data: q.squads.data, loading: q.squads.isLoading }}
              holders={{ data: q.holders.data, loading: q.holders.isLoading }}
            />
          ) : (q.detail.isError && !q.detail.data) ? null : (
            <section className="tm-card"><div className="skel" style={{ height: 260 }} /></section>
          )}
          {!mint && <FlowsCard address={address} />}
        </div>

        <div className="tm-a-side">
          {!stockRef ? (
            <section className="tm-card"><div className="skel" style={{ height: 420 }} /></section>
          ) : xstock ? (
            <EquivalentTrade mint={xstock.mint} symbol={stockRef.symbol} unitPrice={nav} hint={listed?.equivalent} />
          ) : (
            <TradePanel stock={stockRef} market={market} unitPrice={unitPrice} state={listed?.state} />
          )}
          {!onSolana && (
            <>
              <BoostCallout pools={q.boosts.data} ticker={ticker} />
              <TogetherCard squads={q.squads.data} loading={q.squads.isLoading} ticker={ticker} address={address} />
              {stockRef && <PoolCard address={address} symbol={stockRef.symbol} decimals={stockRef.decimals} market={market} nav={nav} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
