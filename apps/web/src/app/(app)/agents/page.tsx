'use client';

import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { parseUnits } from 'viem';

import { GROK_READY } from '@/components/landing/AgentLogos';
import { ConfirmWindow } from '@/components/ConfirmWindow';
import { LoadError } from '@/components/LoadError';
import { marked, Skel } from '@/components/ui';
import { api, type AgentsView } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ensureCanTrade } from '@/lib/eligibility';
import { usdc } from '@/lib/format';
import { useI18n, useT, type Key } from '@/lib/i18n';
import { assertCanSign, isUserCancel, walletProvider } from '@/lib/wallet';

/** Chat apps first (what most people use), then the developer tools. Grok joins once it has passed a real sign-in. */
const APPS = {
  Claude: ['agents.steps.claude.1', 'agents.steps.claude.2', 'agents.steps.claude.3'],
  ChatGPT: ['agents.steps.chatgpt.1', 'agents.steps.chatgpt.2', 'agents.steps.chatgpt.3'],
  ...(GROK_READY ? { Grok: ['agents.steps.grok.1', 'agents.steps.grok.2', 'agents.steps.grok.3'] } : {}),
  Cursor: ['agents.steps.cursor.1', 'agents.steps.cursor.2', 'agents.steps.cursor.3'],
  Codex: ['agents.steps.codex.1', 'agents.steps.codex.2', 'agents.steps.codex.3'],
} as Record<string, Key[]>;
type App = string;

const dollars = (units: string) => Number(units) / 1e6;
/** A date and time in the reader's language, or "Not yet". */
function useWhen() {
  const { locale, t } = useI18n();
  return (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(locale, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : t('agents.notYet');
}

/** Connect an AI app, set what it may spend, and see or remove the apps that are connected. */
export default function AgentsPage() {
  const qc = useQueryClient();
  const t = useT();
  const view = useQuery({ queryKey: ['agents'], queryFn: api.agents, refetchInterval: 15_000 });
  const v = view.data;

  return (
    <div className="ag">
      <div className="ag-head">
        <h1>{marked(t('agents.title'), (w) => <span>{w}</span>)}</h1>
        <p className="sub">{t('agents.sub')}</p>
      </div>

      {view.isError && !v ? (
        <LoadError error={view.error} onRetry={() => view.refetch()} />
      ) : !v ? (
        <Skel h={420} />
      ) : (
        <>
          <Setup url={v.mcpUrl} />
          <Limits view={v} onSaved={() => qc.invalidateQueries({ queryKey: ['agents'] })} />
          <Connections view={v} onRevoked={() => qc.invalidateQueries({ queryKey: ['agents'] })} />
        </>
      )}
    </div>
  );
}

function Setup({ url }: { url: string }) {
  const t = useT();
  const [app, setApp] = useState<App>('Claude');
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <section className="ag-card">
      <div className="ag-step">01</div>
      <div className="ag-body">
        <h2>{t('agents.setup.title')}</h2>
        <p className="ag-p">{t('agents.setup.body')}</p>
        <div className="ag-url">
          <code>{url}</code>
          <button className="btn ghost" onClick={copy}>{copied ? t('agents.setup.copied') : t('agents.setup.copy')}</button>
        </div>
        <div className="tabs" style={{ marginTop: 18 }}>
          {(Object.keys(APPS) as App[]).map((a) => (
            <button key={a} className={a === app ? 'on' : ''} onClick={() => setApp(a)}>{a}</button>
          ))}
        </div>
        <ol className="ag-ol">
          {APPS[app].map((line) => (
            <li key={line}>{t(line)}</li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Limits({ view, onSaved }: { view: AgentsView; onSaved: () => void }) {
  const { address } = useAuth();
  const t = useT();
  const when = useWhen();
  const current = view.limits;
  const [perTrade, setPerTrade] = useState('25');
  const [daily, setDaily] = useState('100');
  const [busy, setBusy] = useState<null | 'sign' | 'remove'>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!current) return;
    setPerTrade(String(dollars(current.perTrade)));
    setDaily(String(dollars(current.daily)));
  }, [current]);

  const per = Number(perTrade);
  const day = Number(daily);
  const valid = per > 0 && day > 0 && per <= day && day <= 10_000;

  const sign = async () => {
    if (!view.spender || !address || !valid) return;
    if (!(await ensureCanTrade('agents'))) return;
    setBusy('sign');
    setError(null);
    try {
      assertCanSign();
      const { requestSpendPermission } = await import('@base-org/account/spend-permission');
      const provider = await walletProvider();
      const allowance = parseUnits(String(day), 6);
      const permission = await requestSpendPermission({
        provider,
        account: address,
        spender: view.spender,
        token: view.token,
        chainId: view.chainId,
        allowance,
        periodInDays: 1,
      });
      await api.saveAgentLimits({ perTrade: parseUnits(String(per), 6).toString(), daily: allowance.toString(), permission });
      onSaved();
    } catch (e) {
      if (!isUserCancel(e)) setError(e instanceof Error ? e.message : t('agents.limits.saveFailed'));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!current) return;
    setBusy('remove');
    setError(null);
    try {
      // Take the permission back on chain too, so the cap is gone, not just forgotten.
      assertCanSign();
      const { requestRevoke } = await import('@base-org/account/spend-permission');
      const provider = await walletProvider();
      await requestRevoke({ provider, permission: current.permission as Parameters<typeof requestRevoke>[0]['permission'] });
      await api.clearAgentLimits();
      onSaved();
    } catch (e) {
      if (!isUserCancel(e)) setError(e instanceof Error ? e.message : t('agents.limits.removeFailed'));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="ag-card">
      <div className="ag-step">02</div>
      <div className="ag-body">
        <h2>{t('agents.limits.title')}</h2>
        <p className="ag-p">{t('agents.limits.body')}</p>
        {current && (
          <div className="ag-now">
            <div><span className="eyebrow">{t('agents.limits.perBuy')}</span><b>{usdc(current.perTrade)}</b></div>
            <div><span className="eyebrow">{t('agents.limits.perDay')}</span><b>{usdc(current.daily)}</b></div>
            <div><span className="eyebrow">{t('agents.limits.signed')}</span><b>{when(current.updatedAt)}</b></div>
          </div>
        )}
        {!view.spender ? (
          <p className="ag-off">{t('agents.limits.off')}</p>
        ) : (
          <>
            <div className="ag-fields">
              <label className="field">{t('agents.limits.perBuyUsd')}<input className="input" inputMode="decimal" value={perTrade} onChange={(e) => setPerTrade(e.target.value.replace(/[^\d.]/g, ''))} /></label>
              <label className="field">{t('agents.limits.perDayUsd')}<input className="input" inputMode="decimal" value={daily} onChange={(e) => setDaily(e.target.value.replace(/[^\d.]/g, ''))} /></label>
            </div>
            {!valid && <div className="err">{t('agents.limits.invalid')}</div>}
            <div className="ag-actions">
              <button className="btn" onClick={sign} disabled={!valid || busy !== null}>{busy === 'sign' ? t('agents.limits.waiting') : current ? t('agents.limits.update') : t('agents.limits.sign')}</button>
              {current && <button className="btn ghost" onClick={remove} disabled={busy !== null}>{busy === 'remove' ? t('common.removing') : t('agents.limits.remove')}</button>}
            </div>
          </>
        )}
        {error && <div className="err">{error}</div>}
      </div>
    </section>
  );
}

function Connections({ view, onRevoked }: { view: AgentsView; onRevoked: () => void }) {
  const t = useT();
  const when = useWhen();
  const [busy, setBusy] = useState<string | null>(null);
  // The connection waiting for "are you sure?".
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null);
  const revoke = async (id: string) => {
    setBusy(id);
    try {
      await api.revokeAgent(id);
      onRevoked();
    } finally {
      setBusy(null);
      setAsking(null);
    }
  };
  return (
    <section className="ag-card">
      {asking && (
        <ConfirmWindow
          title={t('agents.conn.confirmTitle', { name: asking.name })}
          body={t('agents.conn.confirmBody')}
          confirmLabel={t('agents.conn.remove')}
          busy={busy === asking.id}
          onConfirm={() => void revoke(asking.id)}
          onClose={() => setAsking(null)}
        />
      )}
      <div className="ag-step">03</div>
      <div className="ag-body">
        <h2>{t('agents.conn.title')}</h2>
        {view.connections.length === 0 ? (
          <p className="ag-p">{t('agents.conn.empty')}</p>
        ) : (
          <div className="ag-list">
            {view.connections.map((c) => (
              <div key={c.id} className="ag-conn">
                <div className="ag-dot" />
                <div className="col">
                  <div className="t">{c.name}</div>
                  <div className="s">{t('agents.conn.meta', { created: when(c.createdAt), used: when(c.lastUsedAt) })}</div>
                </div>
                <button className="btn ghost" onClick={() => setAsking({ id: c.id, name: c.name })} disabled={busy === c.id}>{busy === c.id ? t('common.removing') : t('agents.conn.remove')}</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
