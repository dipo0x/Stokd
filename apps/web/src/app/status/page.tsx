'use client';

import '../agents.css';
import './status.css';

import { useCallback, useEffect, useState } from 'react';

import { Nav } from '@/components/landing/AgentsLanding';
import { API_URL } from '@/lib/api';

type Status = 'pass' | 'warn' | 'fail' | 'off';
type Check = { id: string; name: string; about: string; status: Status; value: string; critical: boolean };
type Report = { status: 'up' | 'degraded' | 'down'; checkedAt: string; chainId: number; checks: Check[] };

const EVERY_MS = 2 * 60_000;

const HEADLINE: Record<Report['status'] | 'checking' | 'unreachable', { title: string; tone: string }> = {
  checking: { title: 'Checking…', tone: 'off' },
  up: { title: 'Everything is working.', tone: 'pass' },
  degraded: { title: 'Working, with something slow or late.', tone: 'warn' },
  down: { title: 'Stokd is down right now.', tone: 'fail' },
  unreachable: { title: 'The API isn’t answering.', tone: 'fail' },
};

/** Public status page: reads /v1/health every two minutes and shows each dependency as it really is. */
export default function StatusPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [state, setState] = useState<'checking' | 'ok' | 'unreachable'>('checking');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      // 503 still carries the report: critical checks failing is what it means.
      const res = await fetch(`${API_URL}/v1/health`, { cache: 'no-store' });
      const json = (await res.json().catch(() => null)) as Report | null;
      // Anything that isn't a health report (an older API without this route, a proxy error page) counts as no answer.
      if (!json || !Array.isArray(json.checks) || !['up', 'degraded', 'down'].includes(json.status)) throw new Error('not a health report');
      setReport(json);
      setState('ok');
    } catch {
      setState('unreachable');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const t = setInterval(() => !document.hidden && void load(), EVERY_MS);
    return () => clearInterval(t);
  }, [load]);

  const key: keyof typeof HEADLINE = report ? report.status : state === 'unreachable' ? 'unreachable' : 'checking';
  const head = HEADLINE[key];
  const checked = report ? new Date(report.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null;

  return (
    <main className="o" id="top">
      <Nav />
      <section className="st">
        <div className="st-eyebrow">Status</div>
        <h1>Is Stokd <em>up?</em></h1>
        <div className={`st-summary ${head.tone}`}>
          <i />
          <b>{head.title}</b>
        </div>
        <p className="st-meta">
          Reads <code>/v1/health</code> every 2 minutes{checked ? ` · last checked ${checked}` : ''}
          <button type="button" onClick={() => void load()} disabled={busy}>{busy ? 'Checking…' : 'Check now'}</button>
        </p>

        <div className="st-list">
          {(report?.checks ?? []).map((c) => (
            <div key={c.id} className="st-row">
              <div className="st-name">
                <b>
                  {c.name}
                  {c.critical && <span className="st-critical">Critical</span>}
                </b>
                <p>{c.about}</p>
              </div>
              <div className="st-state">
                <span className={`st-pill ${c.status}`}>{c.status === 'off' ? 'off' : c.status}</span>
                <small>{c.value}</small>
              </div>
            </div>
          ))}
          {!report && state === 'checking' && Array.from({ length: 6 }, (_, i) => <div key={i} className="st-row st-skel" />)}
          {state === 'unreachable' && !report && (
            <div className="st-row">
              <div className="st-name"><b>API</b><p>The Stokd API at {API_URL.replace(/^https?:\/\//, '')} did not answer.</p></div>
              <div className="st-state"><span className="st-pill fail">fail</span><small>no answer</small></div>
            </div>
          )}
        </div>

        <dl className="st-legend">
          <div><dt><span className="st-pill pass">pass</span></dt><dd>is all good.</dd></div>
          <div><dt><span className="st-pill warn">warn</span></dt><dd>means a third party is slow or a background job is late. The app still works.</dd></div>
          <div><dt><span className="st-pill fail">fail</span></dt><dd>on a critical check means that piece is down and the API answers 503. On any other check, that feature is unavailable until it recovers.</dd></div>
          <div><dt><span className="st-pill off">off</span></dt><dd>means the feature isn’t switched on for this server.</dd></div>
        </dl>
        <p className="st-third">Third parties: Base, Chainlink, Blockscout, Alchemy, Moralis, Velora, Anthropic, Resend, Onramper and Railway.</p>
      </section>
    </main>
  );
}
