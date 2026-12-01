'use client';

/**
 * The admin dashboard's table: search, filters, a date range, sortable columns, a column picker, CSV export of the
 * page, page size and pagination. Sorting, filtering and paging all happen on the server (routes/admin.ts); this only
 * builds the query. The state lives in the address bar, so a filtered view can be bookmarked, shared or reloaded,
 * and Back steps through it.
 */
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { Icon } from '@/components/Icon';
import { LoadError } from '@/components/LoadError';
import { qs, type Paged } from '@/lib/adminApi';

export type Column<T> = {
  key: string;
  label: string;
  /** Server sort key; columns without one aren't sortable. */
  sort?: string;
  render: (row: T) => ReactNode;
  /** Plain value for the CSV (defaults to nothing for this column). */
  csv?: (row: T) => string | number | boolean | null | undefined;
  align?: 'left' | 'right' | 'center';
  /** Hidden until switched on in the column picker. */
  optional?: boolean;
  width?: number;
};

export type Filter = { key: string; label: string; options: { value: string; label: string }[] };

type Props<T> = {
  id: string;
  fetch: (query: string) => Promise<Paged<T>>;
  columns: Column<T>[];
  filters?: Filter[];
  defaultSort: string;
  search: string;
  /** Label for the date range ("Joined", "Created"…); no range when absent. */
  dateLabel?: string;
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Extra filters set from outside the toolbar (a click on a chart, say). */
  empty?: string;
};

const SIZES = [10, 25, 50, 100];
type State = Record<string, string>;

function readUrl(): State {
  if (typeof window === 'undefined') return {};
  return Object.fromEntries(new URLSearchParams(window.location.search));
}

function writeUrl(state: State) {
  const s = qs(state);
  const url = `${window.location.pathname}${s}`;
  if (url !== `${window.location.pathname}${window.location.search}`) window.history.pushState(null, '', url);
}

/** Visible optional columns, remembered per table in this browser. */
function useColumns(id: string, columns: Column<unknown>[]) {
  const key = `stokd:admin:cols:${id}`;
  const [on, setOn] = useState<Set<string>>(() => new Set(columns.filter((c) => !c.optional).map((c) => c.key)));
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as string[] | null;
      if (saved) setOn(new Set(saved));
    } catch {}
  }, [key]);
  const toggle = (k: string) =>
    setOn((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      try {
        localStorage.setItem(key, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  return { on, toggle };
}

function csvCell(v: unknown) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  // Quote anything with a comma, quote or newline; a leading =+-@ is prefixed so a spreadsheet never runs it as a formula.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function DataTable<T>({ id, fetch, columns, filters = [], defaultSort, search, dateLabel, rowKey, onRowClick, empty }: Props<T>) {
  const [state, setState] = useState<State>({});
  const [ready, setReady] = useState(false);
  const [typed, setTyped] = useState('');
  const [picker, setPicker] = useState(false);
  const cols = useColumns(id, columns as Column<unknown>[]);
  const pickerRef = useRef<HTMLDivElement>(null);

  // The address bar is the state: read it on load and on Back / Forward.
  useEffect(() => {
    const load = () => {
      const s = readUrl();
      setState(s);
      setTyped(s.q ?? '');
    };
    load();
    setReady(true);
    window.addEventListener('popstate', load);
    return () => window.removeEventListener('popstate', load);
  }, []);

  const update = (patch: State, keepPage = false) => {
    const next: State = { ...state, ...patch };
    if (!keepPage) delete next.page;
    for (const k of Object.keys(next)) if (!next[k]) delete next[k];
    setState(next);
    writeUrl(next);
  };

  // Search as you type, a moment after the last key.
  useEffect(() => {
    if (!ready || typed === (state.q ?? '')) return;
    const t = window.setTimeout(() => update({ q: typed.trim() }), 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typed, ready]);

  useEffect(() => {
    if (!picker) return;
    const close = (e: MouseEvent) => !pickerRef.current?.contains(e.target as Node) && setPicker(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [picker]);

  const page = Math.max(1, Number(state.page) || 1);
  const pageSize = SIZES.includes(Number(state.pageSize)) ? Number(state.pageSize) : 25;
  const sort = state.sort || defaultSort;
  const dir = state.dir === 'asc' ? 'asc' : 'desc';
  const query = useMemo(() => qs({ ...state, page, pageSize, sort, dir }), [state, page, pageSize, sort, dir]);

  const data = useQuery({ queryKey: ['admin', id, query], queryFn: () => fetch(query), enabled: ready, placeholderData: keepPreviousData });
  const rows = data.data?.rows ?? [];
  const total = data.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const shown = columns.filter((c) => cols.on.has(c.key));
  const active = filters.filter((f) => state[f.key]).length + (state.from || state.to ? 1 : 0) + (state.q ? 1 : 0);

  const sortBy = (c: Column<T>) => {
    if (!c.sort) return;
    update({ sort: c.sort, dir: sort === c.sort && dir === 'desc' ? 'asc' : 'desc' });
  };

  const exportCsv = () => {
    const withCsv = shown.filter((c) => c.csv);
    const lines = [withCsv.map((c) => csvCell(c.label)).join(','), ...rows.map((r) => withCsv.map((c) => csvCell(c.csv!(r))).join(','))];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `stokd-${id}-page${page}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const nums = pageNumbers(page, pages);

  return (
    <div className="ad-table-card">
      <div className="ad-toolbar">
        <label className="ad-search">
          <Icon name="search" size={16} />
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={search} aria-label={search} />
          {typed && (
            <button type="button" onClick={() => setTyped('')} aria-label="Clear search">
              <Icon name="close" size={14} />
            </button>
          )}
        </label>
        {filters.map((f) => (
          <label key={f.key} className={`ad-select ${state[f.key] ? 'on' : ''}`}>
            <span>{f.label}</span>
            <select value={state[f.key] ?? ''} onChange={(e) => update({ [f.key]: e.target.value })}>
              <option value="">All</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        {dateLabel && (
          <div className={`ad-dates ${state.from || state.to ? 'on' : ''}`}>
            <span>{dateLabel}</span>
            <input type="date" value={state.from ?? ''} max={state.to} onChange={(e) => update({ from: e.target.value })} aria-label={`${dateLabel} from`} />
            <i>–</i>
            <input type="date" value={state.to ?? ''} min={state.from} onChange={(e) => update({ to: e.target.value })} aria-label={`${dateLabel} to`} />
          </div>
        )}
        <div className="ad-tools">
          {active > 0 && (
            <button type="button" className="ad-btn ghost" onClick={() => { setTyped(''); update({ q: '', from: '', to: '', ...Object.fromEntries(filters.map((f) => [f.key, ''])) }); }}>
              Clear {active}
            </button>
          )}
          <button type="button" className="ad-btn icon" onClick={() => void data.refetch()} title="Refresh" aria-label="Refresh">
            <span className={`ad-ico ${data.isFetching ? 'ad-spin' : ''}`}><Icon name="refresh" size={16} /></span>
          </button>
          <div className="ad-picker" ref={pickerRef}>
            <button type="button" className="ad-btn icon" onClick={() => setPicker((v) => !v)} title="Columns" aria-label="Columns" aria-expanded={picker}>
              <Icon name="columns" size={16} />
            </button>
            {picker && (
              <div className="ad-picker-menu" role="menu">
                <b>Columns</b>
                {columns.map((c) => (
                  <label key={c.key}>
                    <input type="checkbox" checked={cols.on.has(c.key)} onChange={() => cols.toggle(c.key)} />
                    {c.label}
                  </label>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="ad-btn" onClick={exportCsv} disabled={!rows.length} title="Download this page as CSV">
            <Icon name="download" size={16} />
            CSV
          </button>
        </div>
      </div>

      <div className="ad-scroll">
        <table className={`ad-table ${data.isPlaceholderData ? 'stale' : ''}`}>
          <thead>
            <tr>
              {shown.map((c) => (
                <th key={c.key} style={{ textAlign: c.align ?? 'left', width: c.width }} aria-sort={c.sort && sort === c.sort ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sort ? (
                    <button type="button" className={`ad-th ${sort === c.sort ? 'on' : ''}`} onClick={() => sortBy(c)}>
                      {c.label}
                      <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className={sort === c.sort ? dir : ''}>
                        <path d="M5 1.5 8 4.5H2zM5 8.5 2 5.5h6z" />
                      </svg>
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.isLoading &&
              Array.from({ length: Math.min(pageSize, 10) }, (_, i) => (
                <tr key={`s${i}`} className="ad-skel-row">
                  {shown.map((c) => (
                    <td key={c.key}>
                      <span className="ad-skel" />
                    </td>
                  ))}
                </tr>
              ))}
            {rows.map((r) => (
              <tr key={rowKey(r)} onClick={onRowClick ? () => onRowClick(r) : undefined} className={onRowClick ? 'click' : ''}>
                {shown.map((c) => (
                  <td key={c.key} style={{ textAlign: c.align ?? 'left' }}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {data.isError && !data.data && (
          <div className="ad-state">
            <LoadError error={data.error} onRetry={() => void data.refetch()} />
          </div>
        )}
        {!data.isLoading && !data.isError && rows.length === 0 && (
          <div className="ad-state ad-empty">
            <Icon name="filter" size={22} />
            <b>{active ? 'Nothing matches these filters' : (empty ?? 'Nothing here yet')}</b>
            {active > 0 && <span>Try clearing a filter or the search.</span>}
          </div>
        )}
      </div>

      <div className="ad-foot">
        <span className="ad-count">
          {total > 0 ? (
            <>
              Showing <b>{from.toLocaleString()}</b>–<b>{to.toLocaleString()}</b> of <b>{total.toLocaleString()}</b>
            </>
          ) : (
            '0 results'
          )}
        </span>
        <label className="ad-size">
          Rows
          <select value={pageSize} onChange={(e) => update({ pageSize: e.target.value === '25' ? '' : e.target.value })}>
            {SIZES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <nav className="ad-pages" aria-label="Pages">
          <button type="button" onClick={() => update({ page: '' }, true)} disabled={page <= 1} aria-label="First page">«</button>
          <button type="button" onClick={() => update({ page: String(page - 1) }, true)} disabled={page <= 1} aria-label="Previous page">‹</button>
          {nums.map((n, i) =>
            n === 0 ? (
              <span key={`g${i}`}>…</span>
            ) : (
              <button key={n} type="button" className={n === page ? 'on' : ''} onClick={() => update({ page: n === 1 ? '' : String(n) }, true)} aria-current={n === page ? 'page' : undefined}>
                {n}
              </button>
            ),
          )}
          <button type="button" onClick={() => update({ page: String(page + 1) }, true)} disabled={page >= pages} aria-label="Next page">›</button>
          <button type="button" onClick={() => update({ page: String(pages) }, true)} disabled={page >= pages} aria-label="Last page">»</button>
        </nav>
      </div>
    </div>
  );
}

/** 1 … 4 5 [6] 7 8 … 20 (0 is a gap). */
function pageNumbers(page: number, pages: number): number[] {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const out = new Set([1, pages, page - 1, page, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((n) => out.add(n));
  if (page >= pages - 2) [pages - 3, pages - 2, pages - 1].forEach((n) => out.add(n));
  const sorted = [...out].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const withGaps: number[] = [];
  for (const n of sorted) {
    if (withGaps.length && n - withGaps.at(-1)! > 1) withGaps.push(0);
    withGaps.push(n);
  }
  return withGaps;
}
