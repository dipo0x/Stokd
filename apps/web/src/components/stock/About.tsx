'use client';

import { useState } from 'react';
import type { StockDetail } from '@/lib/api';
import { useI18n, useT } from '@/lib/i18n';
import { basescan, bigUsd, isMint, longDate, short } from './fmt';
import { SIcon } from './icons';
import { safeHref } from '@/lib/safeUrl';

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="tm-kvrow"><dt>{k}</dt><dd>{children}</dd></div>;
}

function Clamp({ text, lines }: { text: string; lines: number }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className={`tm-prose ${open ? '' : 'clamp'}`} style={{ WebkitLineClamp: open ? undefined : lines }}>{text}</p>
      {text.length > 260 && <button className="tm-more" onClick={() => setOpen((o) => !o)}>{open ? t('stock.about.less') : t('stock.about.more')}</button>}
    </>
  );
}

/** The company and the token, side by side, with where every fact came from. */
export function About({ detail }: { detail: StockDetail }) {
  const { t, locale } = useI18n();
  const { company, token, stock, sources } = detail;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(stock.address);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {}
  };
  const site = company?.website?.replace(/^https?:\/\/(www\.)?|\/$/g, '');
  // A stock not on Base has no Coinbase token record or Chainlink feed: its price comes from its xStock's market.
  const mint = isMint(stock.address);

  return (
    <div className="tm-pad tm-about">
      <div className="tm-about-cols">
        <div>
          <h3>{company?.name ?? stock.name}</h3>
          {company?.summary ? <Clamp text={company.summary} lines={5} /> : <p className="tm-prose mute">{t('stock.about.noSummary')}</p>}
          <dl className="tm-kvlist">
            <Row k={t('stock.about.ceo')}>{company?.ceo ?? '—'}</Row>
            <Row k={t('stock.about.founded')}>{company?.founded ? longDate(company.founded, locale) : '—'}</Row>
            <Row k={t('stock.about.hq')}>{company?.headquarters ?? '—'}</Row>
            <Row k={t('stock.about.employees')}><span className="num">{company?.employees != null ? company.employees.toLocaleString('en-US') : '—'}</span></Row>
            <Row k={t('stock.about.industry')}>{company?.industry ? company.industry.replace(/^./, (c) => c.toUpperCase()) : '—'}</Row>
            <Row k={t('stock.about.website')}>{safeHref(company?.website) ? <a className="tm-hl" href={safeHref(company?.website)} target="_blank" rel="noreferrer">{site}</a> : '—'}</Row>
            {safeHref(company?.wikipediaUrl) && <Row k={t('stock.about.moreLink')}><a className="tm-hl" href={safeHref(company?.wikipediaUrl)} target="_blank" rel="noreferrer">Wikipedia</a></Row>}
          </dl>
        </div>
        {!mint && <div>
          <h3>{t('stock.about.token')}</h3>
          {token ? (
            <>
              <dl className="tm-kvlist">
                <Row k={t('stock.about.supply')}><span className="num">{token.totalSupply != null ? token.totalSupply.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}</span></Row>
                <Row k={t('stock.about.onchainValue')}><span className="num">{bigUsd(token.onchainValue)}</span></Row>
                <Row k={t('stock.about.sharesPerToken')}><span className="num">{token.multiplier.toFixed(6)}</span></Row>
                <Row k={t('stock.about.firstMinted')}>{longDate(token.firstMint, locale)}</Row>
                <Row k={t('stock.about.isinStock')}><span className="tm-mono">{token.isin ?? '—'}</span></Row>
                <Row k={t('stock.about.isinToken')}><span className="tm-mono">{token.adgmIsin ?? '—'}</span></Row>
                <Row k={t('stock.about.contract')}>
                  <button className="tm-hl tm-mono" onClick={copy} title={t('stock.about.copyAddress')}>{short(stock.address)} <SIcon name={copied ? 'check' : 'copy'} size={12} /></button>
                  {' '}<a className="tm-hl" href={basescan.token(stock.address)} target="_blank" rel="noreferrer" aria-label={t('stock.about.basescan')}><SIcon name="external" size={12} /></a>
                </Row>
                <Row k={t('stock.about.paused')}>{token.pausedFeatures.length > 0 ? <span className="down">{token.pausedFeatures.join(', ')}</span> : t('stock.about.nothingPaused')}</Row>
              </dl>
              {token.description && <div style={{ marginTop: 14 }}><Clamp text={token.description} lines={4} /></div>}
            </>
          ) : (
            <p className="tm-prose mute">{t('stock.about.noToken')}</p>
          )}
        </div>}
      </div>
      <div className="tm-sources">
        <p className="tm-fine">{t(mint ? 'stock.about.sourcesMarket' : 'stock.about.sources')}</p>
        <div className="tm-sourcelinks">
          {safeHref(sources.price) && <a href={safeHref(sources.price)} target="_blank" rel="noreferrer">{t('stock.about.priceFeed')} <SIcon name="external" size={11} /></a>}
          {safeHref(sources.financials) && <a href={safeHref(sources.financials)} target="_blank" rel="noreferrer">{t('stock.about.secFilings')} <SIcon name="external" size={11} /></a>}
          {safeHref(sources.company) && <a href={safeHref(sources.company)} target="_blank" rel="noreferrer">{t('stock.about.company')} <SIcon name="external" size={11} /></a>}
          {safeHref(sources.token) && <a href={safeHref(sources.token)} target="_blank" rel="noreferrer">{t('stock.about.tokenApi')} <SIcon name="external" size={11} /></a>}
        </div>
      </div>
    </div>
  );
}
