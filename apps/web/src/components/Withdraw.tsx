'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { encodeFunctionData, erc20Abi, getAddress, isAddress } from 'viem';

import { api } from '@/lib/api';
import { usdc } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { isUserCancel, sendCalls, signInMethod } from '@/lib/wallet';

/** USDC on Base mainnet. Withdrawals always leave from the real wallet, whatever network squads run on. */
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';

/** Dollars typed by a person ("12", "12.5", "1,000.25") to USDC base units, or null when it isn't an amount. */
export function toUnits(text: string): bigint | null {
  const v = text.replace(/[,\s$]/g, '');
  if (!/^\d+(\.\d{0,6})?$/.test(v) && !/^\.\d{1,6}$/.test(v)) return null;
  const [whole = '0', frac = ''] = v.split('.');
  return BigInt(whole || '0') * 1_000_000n + BigInt((frac + '000000').slice(0, 6));
}

/** Base units back to plain dollars for the input ("12.5", never "12.500000"). */
const plain = (units: bigint) => {
  const s = (Number(units) / 1e6).toFixed(6);
  return s.replace(/\.?0+$/, '');
};

/**
 * Send USDC from the signed-in wallet to any address on Base: an exchange, another wallet, a friend. The
 * browser wallet signs it. An account that lives in the iPhone app can't sign here, so it says to use the app.
 * Nothing is held or relayed by Stokd: it is a plain USDC transfer from your own wallet.
 */
export function Withdraw({ address, onDone }: { address: string; onDone?: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const balance = useQuery({ queryKey: ['balance'], queryFn: api.balance, refetchInterval: 30_000 });
  const [amount, setAmount] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<{ amount: bigint; to: string } | null>(null);

  const onPhone = signInMethod() !== 'wallet';
  const have = balance.data != null ? BigInt(balance.data) : null;
  const units = toUnits(amount);
  const dest = to.trim();
  const goodTo = isAddress(dest, { strict: false });
  const self = goodTo && dest.toLowerCase() === address.toLowerCase();
  const over = units !== null && have !== null && units > have;
  const ready = !onPhone && !busy && units !== null && units > 0n && !over && goodTo && !self;

  const addressNote = dest && !goodTo ? t('withdraw.badAddress') : self ? t('withdraw.self') : null;

  const submit = async () => {
    if (!ready || units === null) return;
    setBusy(true);
    setProblem(null);
    try {
      const recipient = getAddress(dest);
      await sendCalls(address, [{ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [recipient, units] }) }]);
      setSent({ amount: units, to: recipient });
      setAmount('');
      setTo('');
      void qc.invalidateQueries({ queryKey: ['balance'] });
      void qc.invalidateQueries({ queryKey: ['activity'] });
    } catch (err) {
      if (!isUserCancel(err)) setProblem(err instanceof Error ? err.message : t('withdraw.failed'));
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="wd wd-done" role="status">
        <b>{t('withdraw.doneTitle')}</b>
        <p>{t('withdraw.doneBody', { amount: usdc(sent.amount), to: `${sent.to.slice(0, 6)}…${sent.to.slice(-4)}` })}</p>
        <div className="wd-actions">
          <a className="btn ghost sm" href={`https://basescan.org/address/${address}#tokentxns`} target="_blank" rel="noreferrer">{t('withdraw.track')}</a>
          <button type="button" className="btn sm" onClick={() => { setSent(null); onDone?.(); }}>{t('withdraw.close')}</button>
        </div>
      </div>
    );
  }

  if (onPhone) {
    return (
      <div className="wd">
        <p className="wd-note">{t('withdraw.usePhone')}</p>
      </div>
    );
  }

  return (
    <form
      className="wd"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label className="wd-field">
        <span>{t('withdraw.amount')}</span>
        <div className="wd-input">
          <i>$</i>
          <input inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={over || (amount !== '' && units === null)} />
          <button type="button" className="wd-max" disabled={!have} onClick={() => have && setAmount(plain(have))}>{t('withdraw.max')}</button>
        </div>
        <small className={over ? 'bad' : ''}>
          {have === null ? ' ' : t(over ? 'withdraw.over' : 'withdraw.have', { amount: usdc(have) })}
        </small>
      </label>

      <label className="wd-field">
        <span>{t('withdraw.to')}</span>
        <div className="wd-input">
          <input spellCheck={false} autoComplete="off" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={!!addressNote} />
          <button
            type="button"
            className="wd-max"
            onClick={async () => {
              try {
                setTo((await navigator.clipboard.readText()).trim());
              } catch {}
            }}
          >
            {t('withdraw.paste')}
          </button>
        </div>
        <small className={addressNote ? 'bad' : ''}>{addressNote ?? t('withdraw.toHint')}</small>
      </label>

      <p className="wd-warn">{t('withdraw.warn')}</p>
      {problem && <div className="err">{problem}</div>}
      <button type="submit" className="btn wd-go" disabled={!ready}>
        {busy ? t('withdraw.sending') : units && units > 0n && !over ? t('withdraw.confirmAmount', { amount: usdc(units) }) : t('withdraw.confirm')}
      </button>
    </form>
  );
}
