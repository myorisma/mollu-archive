import type { ReactNode } from 'react';
import type { StudentDetail } from '../api';
import { RECRUIT_KIND_LABELS } from '../labels';

// The shared tag (direction "1 판", user 2026-12-22): the site's slanted plate in small, a darker
// notch holding the icon. `solid` for a category (한정, 페스 …), `soft` for a state, except 예정
// (solid, user 2026-12-25). The word always carries the meaning; the colour and the icon only help.

export type TagTone =
  | 'fes'
  | 'limited'
  | 'regular'
  | 'welfare'
  | 'archive'
  | 'info'
  | 'soon'
  | 'good'
  | 'warn'
  | 'bad'
  | 'muted';
type Glyph = 'fes' | 'limited' | 'welfare' | 'archive' | 'check' | 'up';

/** Each glyph is drawn centred on (6, 6) in a 12 × 12 box. */
const GLYPHS: Record<Glyph, ReactNode> = {
  fes: <path d="M6 0.5 7.4 4.6 11.5 6 7.4 7.4 6 11.5 4.6 7.4 0.5 6 4.6 4.6Z" fill="currentColor" />,
  limited: (
    <path
      d="M2.5 1h7M2.5 11h7M3.5 1c0 3 5 3 5 5s-5 2-5 5M8.5 1c0 3-5 3-5 5s5 2 5 5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  ),
  welfare: (
    <path
      d="M1.5 5h9v6h-9zM1 3h10v2H1zM6 3v8M6 3C4 0 2 1.5 3.5 3M6 3c2-3 4-1.5 2.5 0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  ),
  archive: (
    <path
      d="M1 2h10v3H1zM2 5v6h8V5M4.5 7.5h3"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  ),
  check: (
    <path
      d="M1.5 6.5 4.5 9.5 10.5 2.5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  up: (
    <path
      d="M6 10.5V1.5M2 5.5l4-4 4 4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
};

export function Tag({
  children,
  tone,
  look = 'solid',
  glyph,
  size = 'm',
  hidden,
}: {
  children: ReactNode;
  tone: TagTone;
  look?: 'solid' | 'soft';
  glyph?: Glyph;
  size?: 'm' | 's';
  /** For the eye only, where the control already says it. */
  hidden?: boolean;
}) {
  return (
    <span
      className={`plate-tag is-${tone} is-${look} is-${size}${glyph ? '' : ' is-plain'}`}
      aria-hidden={hidden || undefined}
    >
      {glyph && (
        <span className="plate-tag-icon" aria-hidden="true">
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
            {GLYPHS[glyph]}
          </svg>
        </span>
      )}
      <span className="plate-tag-word">{children}</span>
    </span>
  );
}

type Kind = NonNullable<StudentDetail['recruitKind']>;

/** 획득 유형 as a tag; 통상 has none. */
export function KindTag({ kind, size }: { kind: Kind | null | undefined; size?: 'm' | 's' }) {
  if (!kind || kind === 'regular') return null;
  return (
    <Tag tone={kind} glyph={kind} size={size}>
      {RECRUIT_KIND_LABELS[kind]}
    </Tag>
  );
}

/** An event's run (direction.md 77): 복각 or 상시 개방 as a soft word tag; a first run has none. */
export function RunTag({ run, size }: { run: string | null | undefined; size?: 'm' | 's' }) {
  if (run === 'rerun')
    return (
      <Tag tone="archive" look="soft" size={size}>
        복각
      </Tag>
    );
  if (run === 'permanent')
    return (
      <Tag tone="muted" look="soft" size={size}>
        상시 개방
      </Tag>
    );
  return null;
}

/** "예정": still ahead for Korea. Solid, no glyph (the one solid state tag, direction.md 69). */
export function SoonTag({ size }: { size?: 'm' | 's' }) {
  return (
    <Tag tone="soon" look="solid" size={size}>
      예정
    </Tag>
  );
}

/** "예상": a date worked out from Japan's. Soft, muted, size s everywhere (direction.md 79.4, 80.3). */
export function ForecastTag() {
  return (
    <Tag tone="muted" look="soft" size="s">
      예상
    </Tag>
  );
}

/** The server or region (direction.md 69): 한국 info, 일본 warn, soft, no glyph. */
export function ServerTag({
  region,
  size,
  children,
}: {
  region: 'kr' | 'jp';
  size?: 'm' | 's';
  children: ReactNode;
}) {
  return (
    <Tag tone={region === 'kr' ? 'info' : 'warn'} look="soft" size={size}>
      {children}
    </Tag>
  );
}
