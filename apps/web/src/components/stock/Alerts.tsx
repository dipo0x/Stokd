'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { price } from './fmt';
import { SIcon } from './icons';

/** Price alerts for this stock: the same alerts the app sets, pushed to your phone when NAV crosses them. */
export function Alerts({ address, ticker, nav }: { address: string; ticker: string; nav: number | null }) {
  const t = useT();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [dir, setDir] = useState<'above' | 'below'>('above');
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const alerts = useQuery({ queryKey: ['alerts', address], queryFn: () => api.alerts(address), refetchInterval: 30_000 });
  const key = ['alerts', address];
  const create = useMutation({
    mutationFn: () => api.createAlert({ stock: address, direction: dir, target: Number(text) }),
    onSuccess: () => {
      setText('');
      qc.invalidateQueries({ queryKey: key });
    },
  });
  const remove = useMutation({ mutationFn: (id: string) => api.deleteAlert(id), onSuccess: () => qc.invalidateQueries({ queryKey: key }) });

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const waiting = (alerts.data ?? []).filter((a) => !a.triggeredAt);
  const target = Number(text);
  const valid = text !== '' && Number.isFinite(target) && target > 0;
  const err = create.error instanceof ApiError ? create.error.message : create.error ? t('stock.alerts.saveError') : null;

  return (
    <div className="tm-pop-wrap" ref={box}>
      <button className={`tm-iconbtn ${waiting.length ? 'lit' : ''}`} onClick={() => setOpen((o) => !o)} aria-label={t('stock.alerts.title')} aria-expanded={open} title={t('stock.alerts.title')}>
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" /></svg>
        {waiting.length > 0 && <span className="num">{waiting.length}</span>}
      </button>
      {open && (
        <div className="tm-pop" role="dialog" aria-label={t('stock.alerts.dialog', { symbol: ticker })}>
          <div className="tm-pop-h">{t('stock.alerts.heading', { symbol: ticker })}</div>
          <div className="tm-pop-form">
            <div className="tm-seg sm">
              <button className={dir === 'above' ? 'on' : ''} onClick={() => setDir('above')}>{t('stock.alerts.risesAbove')}</button>
              <button className={dir === 'below' ? 'on' : ''} onClick={() => setDir('below')}>{t('stock.alerts.fallsBelow')}</button>
            </div>
            <div className="tm-pop-row">
              <label className="tm-input sm">
                <span>$</span>
                <input inputMode="decimal" placeholder={nav != null ? nav.toFixed(2) : '0.00'} value={text} onChange={(e) => setText(e.target.value.replace(/[^0-9.]/g, ''))} />
              </label>
              <button className="tm-btn sm" disabled={!valid || create.isPending} onClick={() => create.mutate()}>{create.isPending ? t('stock.alerts.saving') : t('stock.alerts.add')}</button>
            </div>
            {nav != null && <div className="tm-fine">{t('stock.alerts.navNow', { price: price(nav) })}</div>}
            {err && <div className="err" style={{ marginTop: 6 }}>{err}</div>}
          </div>
          <div className="tm-pop-list">
            {alerts.isLoading && <div className="skel" style={{ height: 40 }} />}
            {alerts.data?.length === 0 && <div className="tm-fine" style={{ padding: '10px 0' }}>{t('stock.alerts.empty', { symbol: ticker })}</div>}
            {alerts.data?.map((a) => (
              <div key={a.id} className="tm-pop-item">
                <span className={a.direction === 'above' ? 'up' : 'down'}><SIcon name={a.direction === 'above' ? 'up' : 'down'} size={14} stroke={2.2} /></span>
                <span className="num">{t(a.direction === 'above' ? 'stock.alerts.above' : 'stock.alerts.below', { price: price(a.target) })}</span>
                <span className="tm-fine">{a.triggeredAt ? t('stock.alerts.hitAt', { price: price(a.triggeredPrice) }) : t('stock.alerts.waiting')}</span>
                <button className="tm-x" onClick={() => remove.mutate(a.id)} aria-label={t('stock.alerts.delete')} disabled={remove.isPending}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
