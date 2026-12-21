import { Fragment, type ReactNode } from 'react';
import type { RecruitmentBanner, RecruitmentRecord, Student } from '../../api';
import {
  eventLine,
  type ResultTag,
  SCOPE_LABELS,
  type Scope,
  type StudentKind,
  scopeOf,
} from '../../recruitment';
import { useFace } from '../StudentFace';

/** The class that gives a part its scope colour (63.2 "Colours"); `is-none` for no stack. */
export function scopeClass(banner: RecruitmentBanner): string {
  return `is-${scopeOf(banner) ?? 'none'}`;
}

/** "■ 통상 스택", or the muted "스택 없음" with no square (63.2 "No scope"). */
/**
 * [parts] joined by " · ". Each dot stays with the part after it, so a narrow line breaks only
 * before a dot and never leaves one at a line's end.
 */
export function Dotted({ parts }: { parts: ReactNode[] }) {
  return parts.map((part, index) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts are fixed in order
    <Fragment key={index}>
      {index === 0 ? (
        part
      ) : (
        <>
          {' '}
          <span className="rr-nowrap">· {part}</span>
        </>
      )}
    </Fragment>
  ));
}

export function ScopeLabel({ scope }: { scope: Scope | null }) {
  if (scope === null) return <span className="rr-no-scope">스택 없음</span>;
  return <span className={`rr-scope is-${scope}`}>{SCOPE_LABELS[scope]}</span>;
}

/**
 * The banner's event (63.0): the key art band with "{event} 픽업" on its tab, or the text line
 * when the picture is missing or fails; nothing for a banner with no event. One line, cut with
 * "…", the whole line in `title`.
 */
export function EventBand({
  banner,
  small = false,
}: {
  banner: RecruitmentBanner;
  small?: boolean;
}) {
  const line = eventLine(banner);
  const art = useFace(banner.event?.keyArtUrl);
  if (line === null) return null;
  if (art.src === null) {
    return (
      <span className="rr-event-line" title={line}>
        {line}
      </span>
    );
  }
  return (
    <span className={small ? 'rr-band is-small' : 'rr-band'} title={line}>
      <img className="rr-band-art" src={art.src} alt="" loading="lazy" onError={art.fail} />
      <span className="rr-band-tab">{line}</span>
    </span>
  );
}

/** A student's face at a chip's size, nothing without one (the name is always text). */
export function ChipFace({ url, size }: { url: string | null | undefined; size: number }) {
  const face = useFace(url);
  if (face.src === null) return null;
  return (
    <img
      className="rr-chip-face"
      src={face.src}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      onError={face.fail}
    />
  );
}

/** The word after a ★3 student's name (63.4 row 4). */
export const KIND_WORDS: Record<StudentKind, string | null> = {
  pickup: '픽업',
  otherPickup: '픽업 외',
  other: null,
};

/** The result as slanted tags (63.4 row 5), then "직접 고름" for a manual one. */
export function ResultTags({ tags, manual }: { tags: ResultTag[]; manual: boolean }) {
  return (
    <>
      {tags.map((tag, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: two copies may carry the same tag
        <span key={index} className={`rr-tag is-${tag.kind}`}>
          <span>{tag.text}</span>
        </span>
      ))}
      {manual && <span className="rr-quiet">직접 고름</span>}
    </>
  );
}

/** "스택 37 → 7" with the numbers in the scope colour; "스택 → 12" with no start; nothing without a stack. */
export function StackChange({
  start,
  end,
}: {
  start: number | null | undefined;
  end: number | null | undefined;
}) {
  if (end == null) return null;
  return (
    <span className="rr-stack-change">
      스택{' '}
      <span className="rr-scope-ink">
        {start != null && `${start} `}→ {end}
      </span>
    </span>
  );
}

/** The ★3 students of a record as chips (63.4 row 4). */
export function StarChips({
  record,
  students,
}: {
  record: RecruitmentRecord;
  students: ReadonlyMap<number, Student>;
}) {
  if (record.studentsUnnamed) {
    return (
      <ul className="rr-chips">
        <li className="rr-chip">
          <Dotted parts={['학생은 적지 않음', `★3 ${record.star3Count}명`]} />
        </li>
      </ul>
    );
  }
  if (record.students.length === 0) {
    return (
      <ul className="rr-chips">
        <li className="rr-chip">★3 없음</li>
      </ul>
    );
  }
  return (
    <ul className="rr-chips">
      {record.students.map((entry, index) => {
        const student = students.get(entry.studentId);
        const word = KIND_WORDS[entry.kind];
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a duplicate is two chips of one student
          <li key={index} className={`rr-chip is-${entry.kind}`}>
            <ChipFace url={student?.imageUrl} size={26} />
            <span className="rr-chip-name">{student?.name ?? '알 수 없는 학생'}</span>
            {word && <span className="rr-chip-word">{word}</span>}
          </li>
        );
      })}
    </ul>
  );
}
