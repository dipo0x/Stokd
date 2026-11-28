'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { encodeFunctionData, erc20Abi, parseUnits } from 'viem';

import { LoadError } from '@/components/LoadError';
import { Logo, Skel } from '@/components/ui';
import { allowanceAbi, api, contractBuyable, type AllowanceView, type PublicUser } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ensureCanTrade } from '@/lib/eligibility';
import { short, usdc } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { isUserCancel, sendCalls } from '@/lib/wallet';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

function who(u: PublicUser & { address: string }) {
  return u.handle ? `@${u.handle}` : short(u.address);
}

function GrantRow({ g, role }: { g: AllowanceView; role: 'sponsor' | 'member' }) {
  const t = useT();
  const other = role === 'sponsor' ? g.member : g.sponsor;
  const meta = [
    t('sponsor.row.left', { amount: usdc(g.balance) }),
    g.weeklyCap === '0' ? t('sponsor.row.noWeeklyCap') : t('sponsor.row.leftThisWeek', { amount: usdc(g.remainingThisWeek, 0) }),
    ...(g.closed ? [t('sponsor.row.closed')] : []),
  ];
  return (
    <Link href={`/sponsor/${g.grantId}`} className="row">
      <div className="logo">{(other.handle ?? other.address.slice(2, 4)).slice(0, 2).toUpperCase()}</div>
      <div className="col">
        <div className="t">{role === 'sponsor' ? t('sponsor.youFund', { name: who(other) }) : t('sponsor.fundsYou', { name: who(other) })}</div>
        <div className="s">{meta.join(' · ')}</div>
      </div>
      {g.pendingRequests > 0 && <span className="pill gold">{t('sponsor.waiting', { n: g.pendingRequests })}</span>}
    </Link>
  );
}

/** The sponsor console: who you fund, who funds you, requests waiting, and a form to fund someone new. */
export default function Sponsor() {
  const { address } = useAuth();
  const t = useT();
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: 300_000 });
  const mine = useQuery({ queryKey: ['allowances'], queryFn: api.myAllowances, refetchInterval: 20_000 });
  const stocks = useQuery({ queryKey: ['stocks'], queryFn: api.stocks });
  const pools = useQuery({ queryKey: ['boosts'], queryFn: () => api.boosts() });

  const [q, setQ] = useState('');
  const people = useQuery({ queryKey: ['users', q], queryFn: () => api.searchUsers(q), enabled: q.trim().length >= 2 });
  const [member, setMember] = useState<PublicUser | null>(null);
  const [deposit, setDeposit] = useState('50');
  const [weekly, setWeekly] = useState('20');
  const [perBuy, setPerBuy] = useState('10');
  const [anyStock, setAnyStock] = useState(true);
  const [allowed, setAllowed] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const live = !!config.data?.allowance;
  const tradable = useMemo(() => (stocks.data ?? []).filter((s) => contractBuyable(s) && s.price), [stocks.data]);
  const ready = live && member && Number(deposit) >= 0 && (anyStock || allowed.length > 0) && !busy;

  const fund = async () => {
    if (!address || !config.data?.allowance || !member) return;
    if (!(await ensureCanTrade('base'))) return;
    setProblem(null);
    setBusy(true);
    try {
      const dep = parseUnits(deposit || '0', 6);
      const calls = [];
      if (dep > 0n) calls.push({ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [config.data.allowance as `0x${string}`, dep] }) });
      calls.push({
        to: config.data.allowance,
        data: encodeFunctionData({
          abi: allowanceAbi,
          functionName: 'open',
          args: [member.address as `0x${string}`, dep, parseUnits(weekly || '0', 6), parseUnits(perBuy || '0', 6), anyStock ? [] : (allowed as `0x${string}`[])],
        }),
      });
      await sendCalls(address, calls);
      setDone(true);
      setTimeout(() => qc.invalidateQueries({ queryKey: ['allowances'] }), 4000);
    } catch (err) {
      if (!isUserCancel(err)) setProblem(err instanceof Error ? err.message : t('common.sendFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="head">
        <div><h1>{t('sponsor.title')}</h1><div className="sub">{t('sponsor.sub')}</div></div>
      </div>

      <div className="grid g2">
        <div>
          <div className="sec" style={{ marginTop: 0 }}><h2>{t('sponsor.list.youFund')}</h2></div>
          <div className="card flat">
            {mine.isLoading && <div style={{ padding: 18 }}><Skel h={80} /></div>}
            {(mine.isError && !mine.data) && <div style={{ padding: 12 }}><LoadError error={mine.error} onRetry={() => mine.refetch()} /></div>}
            {mine.data && mine.data.sponsored.length === 0 && <div className="empty">{live ? t('sponsor.list.youFundEmpty') : t('sponsor.list.notLive')}</div>}
            {mine.data?.sponsored.map((g) => <GrantRow key={g.grantId} g={g} role="sponsor" />)}
          </div>
          <div className="sec"><h2>{t('sponsor.list.fundsYou')}</h2></div>
          <div className="card flat">
            {mine.data && mine.data.received.length === 0 && <div className="empty">{t('sponsor.list.fundsYouEmpty')}</div>}
            {mine.data?.received.map((g) => <GrantRow key={g.grantId} g={g} role="member" />)}
          </div>
        </div>

        <div>
          <div className="sec" style={{ marginTop: 0 }}><h2>{t('sponsor.fund.title')}</h2></div>
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {done ? (
              <>
                <div className="t" style={{ fontSize: 18 }}>{t('sponsor.fund.sent')}</div>
                <div className="s" style={{ whiteSpace: 'normal' }}>{member ? t('sponsor.fund.sentBody', { name: who({ ...member, address: member.address }) }) : t('sponsor.fund.sentBodyThey')}</div>
                <button className="btn ghost" onClick={() => { setDone(false); setMember(null); }}>{t('sponsor.fund.again')}</button>
              </>
            ) : (
              <>
                {member ? (
                  <div className="row" style={{ padding: 0, borderTop: 0 }}>
                    <div className="logo">{(member.handle ?? member.address.slice(2, 4)).slice(0, 2).toUpperCase()}</div>
                    <div className="col"><div className="t">{who({ ...member, address: member.address })}</div><div className="s">{short(member.address)}</div></div>
                    <button className="pill" onClick={() => setMember(null)}>{t('sponsor.fund.change')}</button>
                  </div>
                ) : (
                  <>
                    <input className="search" placeholder={t('sponsor.fund.search')} value={q} onChange={(e) => setQ(e.target.value)} />
                    {people.data?.slice(0, 5).map((u) => (
                      <button key={u.address} className="row" style={{ padding: '8px 0', textAlign: 'left' }} onClick={() => setMember(u)}>
                        <div className="logo">{(u.handle ?? u.address.slice(2, 4)).slice(0, 2).toUpperCase()}</div>
                        <div className="col"><div className="t">{u.handle ? `@${u.handle}` : short(u.address)}</div></div>
                      </button>
                    ))}
                  </>
                )}
                <label className="field"><span>{t('sponsor.fund.deposit')}</span><input className="search" inputMode="decimal" value={deposit} onChange={(e) => setDeposit(e.target.value)} /></label>
                <label className="field"><span>{t('sponsor.fund.weekly')}</span><input className="search" inputMode="decimal" value={weekly} onChange={(e) => setWeekly(e.target.value)} /></label>
                <label className="field"><span>{t('sponsor.fund.perBuy')}</span><input className="search" inputMode="decimal" value={perBuy} onChange={(e) => setPerBuy(e.target.value)} /></label>
                <div className="tabs" style={{ alignSelf: 'flex-start' }}>
                  <button className={anyStock ? 'on' : ''} onClick={() => setAnyStock(true)}>{t('sponsor.fund.anyStock')}</button>
                  <button className={!anyStock ? 'on' : ''} onClick={() => setAnyStock(false)}>{t('sponsor.fund.onlyThese')}</button>
                </div>
                {!anyStock && (
                  <div className="chips">
                    {tradable.map((s) => {
                      const on = allowed.includes(s.address);
                      return (
                        <button key={s.address} className={`pill ${on ? 'gold' : ''}`} onClick={() => setAllowed((a) => (on ? a.filter((x) => x !== s.address) : [...a, s.address]))}>
                          {s.symbol.replace(/c$/, '')}
                        </button>
                      );
                    })}
                  </div>
                )}
                {problem && <div className="err">{problem}</div>}
                <button className="btn" disabled={!ready} onClick={fund}>
                  {!live ? t('sponsor.fund.notLive') : busy ? t('common.confirmPasskey') : member ? t('sponsor.fund.cta', { name: who({ ...member, address: member.address }) }) : t('sponsor.fund.ctaSomeone')}
                </button>
                <div className="s" style={{ whiteSpace: 'normal' }}>{t('sponsor.fund.note')}</div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="sec"><h2>{t('sponsor.pools.title')}</h2></div>
      <div className="card flat">
        {pools.data?.length === 0 && <div className="empty">{t('sponsor.pools.empty')}</div>}
        {pools.data?.map((b) => (
          <div key={b.poolId} className="row">
            <Logo icon={b.stock.icon} symbol={b.stock.symbol} />
            <div className="col"><div className="t">{b.stock.symbol} · +{(b.rateBps / 100).toFixed(1)}%</div><div className="s">{t('sponsor.pools.line', { left: usdc(b.remaining, 0), cap: usdc(b.capPerBuyer, 0) })}</div></div>
          </div>
        ))}
      </div>
    </>
  );
}
