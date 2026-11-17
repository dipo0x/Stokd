import type { ReactNode } from 'react';

export type Tone = 'gold' | 'cream' | 'dark' | 'violet';

/** A full-width rounded panel, the page's building block. Children lay out as copy on the left and a visual on the right. */
export function Panel({ id, tone, no, name, title, lead, bullets, visual, below, flip }: {
  id?: string;
  tone: Tone;
  no?: string;
  name: string;
  title: ReactNode;
  lead: string;
  bullets?: [string, string][];
  visual?: ReactNode;
  below?: ReactNode;
  /** Visual on the left, copy on the right. */
  flip?: boolean;
}) {
  return (
    <section id={id} className={`lp-panel ${tone}${flip ? ' flip' : ''}`}>
      <div className="lp-panel-in">
        <div className="lp-copy">
          <div className="lp-eyebrow">{no && <b>{no}</b>}<span>{name}</span></div>
          <h2>{title}</h2>
          <p className="lp-lead">{lead}</p>
          {bullets && (
            <ol className="lp-bullets">
              {bullets.map(([t, b], i) => (
                <li key={t}><i>{i + 1}</i><div><b>{t}</b><span>{b}</span></div></li>
              ))}
            </ol>
          )}
        </div>
        {visual && <div className="lp-visual">{visual}</div>}
      </div>
      {below && <div className="lp-panel-below">{below}</div>}
    </section>
  );
}
