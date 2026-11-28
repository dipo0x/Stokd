'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { encodeFunctionData } from 'viem';

import { LoadError } from '@/components/LoadError';
import { Logo, Skel, Stat } from '@/components/ui';
import { allowanceAbi, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ensureCanTrade } from '@/lib/eligibility';
import { short, usdc } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { isUserCancel, sendCalls } from '@/lib/wallet';

/** One grant: rules, balance, requests waiting (sponsor approves or declines here), and what has been bought. */
export default function GrantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { address } = useAuth();
  const { locale, t } = useI18n();
  const qc = useQueryClient();
  const config = useQuery({ queryKey: ['config'], queryFn: api.config, staleTime: 300_000 });
  const q = useQuery({ queryKey: ['allowance', id], queryFn: () => api.allowance(id), refetchInterval: 10_000 });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const g = q.data;
  const me = address?.toLowerCase();
  const sponsor = !!g && g.sponsor.address.toLowerCase() === me;
  const name = (u: { handle: string | null; address: string }) => (u.handle ? `@${u.handle}` : short(u.address));

  const send = async (key: string, data: `0x${string}`) => {
    if (!address || !config.data?.allowance) return;
    setProblem(null);
    setBusy(key);
    try {
      await sendCalls(address, [{ to: config.data.allowance, data }]);
      setTimeout(() => qc.invalidateQueries({ queryKey: ['allowance', id] }), 4000);
    } catch (err) {
      if (!isUserCancel(err)) setProblem(err instanceof Error ? err.message : t('common.sendFailed'));
    } finally {
      setBusy(null);
    }
  };

  const approve = async (requestId: string, stock: string, amount: string) => {
    if (!(await ensureCanTrade('base'))) return;
    setProblem(null);
    setBusy(requestId);
    try {
      const { swapData, minOut } = await api.allowanceSwap(id, stock, amount);
      await send(requestId, encodeFunctionData({ abi: allowanceAbi, functionName: 'approve', args: [BigInt(requestId), BigInt(minOut), swapData as `0x${string}`] }));
    } catch (err) {
      if (!isUserCancel(err)) setProblem(err instanceof Error ? err.message : t('sponsor.grant.quoteFailed'));
      setBusy(null);
    }
  };

  return (
    <>
      <Link href="/sponsor" className="sub" style={{ display: 'inline-block', marginBottom: 14 }}>{t('sponsor.grant.back')}</Link>
      {q.isLoading && <Skel h={200} />}
      {(q.isError && !q.data) && <LoadError error={q.error} onRetry={() => q.refetch()} />}
      {g && (
        <>
          <div className="head">
            <div>
              <h1>{sponsor ? t('sponsor.youFund', { name: name(g.member) }) : t('sponsor.fundsYou', { name: name(g.sponsor) })}</h1>
              <div className="sub">{g.closed ? t('sponsor.grant.closed') : g.allowAll ? t('sponsor.grant.anyStock') : t(g.allowed.length === 1 ? 'sponsor.grant.allowed.one' : 'sponsor.grant.allowed.other', { n: g.allowed.length })}</div>
            </div>
            {g.pendingRequests > 0 && <span className="pill gold">{t('sponsor.waiting', { n: g.pendingRequests })}</span>}
          </div>
          <div className="grid g4">
            <Stat k={t('sponsor.grant.balance')} v={usdc(g.balance)} />
            <Stat k={t('sponsor.grant.leftThisWeek')} v={g.weeklyCap === '0' ? t('sponsor.grant.noCap') : usdc(g.remainingThisWeek)} sub={g.weeklyCap === '0' ? undefined : t('sponsor.grant.ofCap', { amount: usdc(g.weeklyCap, 0) })} />
            <Stat k={t('sponsor.grant.perBuy')} v={g.perBuyCap === '0' ? t('sponsor.grant.noCap') : usdc(g.perBuyCap, 0)} />
            <Stat k={t('sponsor.grant.spentThisWeek')} v={usdc(g.spentThisWeek)} />
          </div>
          {!g.allowAll && (
            <div className="chips" style={{ marginTop: 14 }}>
              {g.allowed.map((s) => <span key={s.address} className="pill">{(s.symbol ?? short(s.address)).replace(/c$/, '')}</span>)}
            </div>
          )}

          <div className="sec"><h2>{t('sponsor.grant.requests')}</h2></div>
          <div className="card flat">
            {g.requests.length === 0 && <div className="empty">{t('sponsor.grant.nothingWaiting')}</div>}
            {g.requests.map((r) => (
              <div key={r.requestId} className="row">
                <Logo icon={r.stock.icon} symbol={r.stock.symbol} />
                <div className="col"><div className="t">{t('sponsor.grant.amountOf', { amount: usdc(r.amount), symbol: (r.stock.symbol ?? '?').replace(/c$/, '') })}</div><div className="s">{r.status === 'pending' ? t('sponsor.grant.waitingSponsor') : t(`sponsor.grant.status.${r.status}`)}</div></div>
                {r.status === 'pending' && sponsor && (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn ghost" disabled={!!busy} onClick={() => send(`d${r.requestId}`, encodeFunctionData({ abi: allowanceAbi, functionName: 'decline', args: [BigInt(r.requestId)] }))}>{t('sponsor.grant.decline')}</button>
                    <button className="btn" disabled={!!busy} onClick={() => approve(r.requestId, r.stock.address, r.amount)}>{busy === r.requestId ? t('sponsor.grant.confirm') : t('sponsor.grant.approve')}</button>
                  </div>
                )}
                {r.status === 'pending' && !sponsor && (
                  <button className="btn ghost" disabled={!!busy} onClick={() => send(`c${r.requestId}`, encodeFunctionData({ abi: allowanceAbi, functionName: 'cancel', args: [BigInt(r.requestId)] }))}>{t('common.cancel')}</button>
                )}
              </div>
            ))}
          </div>

          <div className="sec"><h2>{t('sponsor.grant.bought')}</h2></div>
          <div className="card flat">
            {g.buys.length === 0 && <div className="empty">{t('sponsor.grant.nothingBought')}</div>}
            {g.buys.map((b) => (
              <div key={b.tx} className="row">
                <Logo icon={b.stock.icon} symbol={b.stock.symbol} />
                <div className="col"><div className="t">{(b.stock.symbol ?? '?').replace(/c$/, '')}</div><div className="s">{new Date(b.at).toLocaleString(locale)}{b.requestId ? ` · ${t('sponsor.grant.approvedBySponsor')}` : ''}</div></div>
                <div className="t num">{usdc(b.usdcIn)}</div>
              </div>
            ))}
          </div>

          {sponsor && !g.closed && (
            <>
              <div className="sec"><h2>{t('sponsor.grant.manage')}</h2></div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="btn ghost" disabled={!!busy} onClick={() => {
                  const v = prompt(t('sponsor.grant.withdrawPrompt'));
                  if (!v) return;
                  void send('w', encodeFunctionData({ abi: allowanceAbi, functionName: 'withdraw', args: [BigInt(id), BigInt(Math.round(Number(v) * 1e6))] }));
                }}>{t('sponsor.grant.withdraw')}</button>
                <button className="btn ghost" disabled={!!busy} onClick={() => send('x', encodeFunctionData({ abi: allowanceAbi, functionName: 'close', args: [BigInt(id)] }))}>{t('sponsor.grant.close')}</button>
              </div>
            </>
          )}
          {problem && <div className="err">{problem}</div>}
        </>
      )}
    </>
  );
}
