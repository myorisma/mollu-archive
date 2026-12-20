import type { CSSProperties, ReactNode } from 'react';
import { SCOPE_LABELS, type Scope } from '../../recruitment';

/**
 * One stack as a slanted bar over 200 (direction.md 63.2): the scope's square and name, the number
 * large in the scope colour, the bar with its mark at 100 and three ticks, and a line under it.
 * The bar is an image named "{name} {value}/200"; the number beside it is the text. [start] draws
 * the stack the banner started from as a striped part (the form's "이 배너에서"). A null [value]
 * is a stack not known (the last record has no end stack): an empty bar named "{name} 모름".
 */
export function StackGauge({
  scope,
  name = SCOPE_LABELS[scope],
  value,
  start = null,
  foot,
}: {
  scope: Scope;
  name?: string;
  value: number | null;
  start?: number | null;
  foot: ReactNode;
}) {
  const style = {
    '--gauge-value': `${(Math.min(value ?? 0, 200) / 200) * 100}%`,
    '--gauge-start': `${(Math.min(start ?? 0, 200) / 200) * 100}%`,
  } as CSSProperties;
  return (
    <div className={`rr-gauge is-${scope}`} style={style}>
      <p className="rr-gauge-head">
        <span className="rr-scope">{name}</span>
        <span className="rr-gauge-number">
          <span className="rr-gauge-value">{value ?? '?'}</span>
          <span className="rr-gauge-of"> / 200</span>
        </span>
      </p>
      <span
        className="rr-bar"
        role="img"
        aria-label={value === null ? `${name} 모름` : `${name} ${value}/200`}
      >
        {start !== null && <span className="rr-bar-start" />}
        <span className="rr-bar-fill" />
        <span className="rr-bar-half" />
      </span>
      <span className="rr-ticks" aria-hidden="true">
        <span>0</span>
        <span>100 반천장</span>
        <span>200 천장</span>
      </span>
      <p className="rr-gauge-foot">{foot}</p>
    </div>
  );
}
