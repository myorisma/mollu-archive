import { type KeyboardEvent, useId, useMemo, useRef, useState } from 'react';
import type { Student } from '../../api';
import type { BannerType } from '../../recruitment';
import { TacticNames } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { StudentSearch } from '../editor/StudentPicker';
import { InlineHelp } from '../InlineHelp';
import { PortraitName, PortraitPicture } from '../StudentPortrait';
import { FirstMark } from './FirstMark';
import { KIND_TONES } from './RecordCard';
import { NewSticker } from './StarPicks';

/** One exchange as the form holds it, sent in the record's `PUT` (spec 8). */
export type ExchangeCopy = { studentId: number; isNew: boolean };

/** The 「천장 교환」 "?" (94.1): every guide sentence is here, none on the surface. */
const exchangeHelp = (dates: string) => [
  '모집 200회마다 픽업 학생 1명을 교환할 수 있었어요(11월 10일 이전 규칙).',
  `이 기간(${dates})의 배너가 함께 쓰는 교환이라, 어느 배너에서 적어도 같아요.`,
  '아래에서 이 기간 픽업 학생을 고르면 들어와요. 학생을 누르면 빠져요.',
];

/**
 * 「천장 교환」 of an old-rule banner's form (direction.md 94.1, from 2026-12-28): the period's
 * exchanges as tiles (a press takes one out; ← → N Delete as 나온 학생, no drag), the period's
 * pickups to search while fewer than [cap], and the over-cap warning. Saved with the form's 저장.
 */
export function ExchangePart({
  copies,
  onChange,
  said,
  newDefault,
  cap,
  dates,
  pickupIds,
  students,
  typeOf,
  firstAt,
  newAt,
  checkNeeded,
  warningId,
}: {
  copies: readonly ExchangeCopy[];
  onChange: (copies: ExchangeCopy[], said: string) => void;
  /** The last change, said under the tiles. */
  said: string;
  /** Whether a student added now starts New (not in 내 학생, not New elsewhere in the period). */
  newDefault: (studentId: number) => boolean;
  /** floor(P / 200), P the period's pulls with this form's typed. */
  cap: number;
  dates: string;
  /** The period's pickups, the students an exchange may take. */
  pickupIds: readonly number[];
  students: Map<number, Student>;
  /** The kind whose rim a student's tile takes (78.1). */
  typeOf: (studentId: number) => BannerType;
  /** Whether the copy at an index carries 초회 (103). */
  firstAt: (index: number) => boolean;
  /** Whether the copy at an index carries the student's New corner (94.1 "New on one copy only"). */
  newAt: (index: number) => boolean;
  checkNeeded: boolean;
  /** The over-cap warning's ID, the focus target of a 저장 it blocks. */
  warningId: string;
}) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  // One key per copy, kept through a removal, so React drops the pressed tile (as StarPicks).
  const keys = useRef({ next: 0, ids: [] as number[] }).current;
  while (keys.ids.length < copies.length) keys.ids.push(keys.next++);
  keys.ids.length = copies.length;
  const nameOf = (studentId: number) => students.get(studentId)?.name ?? '알 수 없는 학생';
  const names = useMemo(() => new TacticNames([...students.values()], []), [students]);
  const choices = useMemo(
    () =>
      pickupIds.flatMap((pickupId) => {
        const student = students.get(pickupId);
        return student ? [{ student }] : [];
      }),
    [pickupIds, students],
  );
  const at = Math.min(current, Math.max(copies.length - 1, 0));
  const change = (next: ExchangeCopy[], line: string) => onChange(next, line);

  function remove(index: number) {
    const tiles = list.current?.querySelectorAll<HTMLButtonElement>('.rr-tile') ?? [];
    // The last tile gone: the part's heading, as nothing else of it may stay (review fix 5).
    (tiles[index + 1] ?? tiles[index - 1] ?? head.current)?.focus();
    setCurrent(Math.max(0, Math.min(index, copies.length - 2)));
    keys.ids.splice(index, 1);
    change(
      copies.filter((_, each) => each !== index),
      `${objectOf(nameOf(copies[index].studentId))} 뺐어요 · ${copies.length - 1}명`,
    );
  }

  function onTileKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
    if (event.key in step) {
      event.preventDefault();
      const next = Math.min(Math.max(index + step[event.key], 0), copies.length - 1);
      setCurrent(next);
      list.current?.querySelectorAll<HTMLButtonElement>('.rr-tile')[next]?.focus();
    } else if (event.key === 'n' || event.key === 'N') {
      event.preventDefault();
      if (newAt(index)) toggleNew(index);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(index);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
    }
  }

  function toggleNew(index: number) {
    const on = !copies[index].isNew;
    change(
      copies.map((each, place) => (place === index ? { ...each, isNew: on } : each)),
      `${nameOf(copies[index].studentId)} New를 ${on ? '켰어요' : '껐어요'} · ${copies.length}명`,
    );
  }

  return (
    <section className="surface rr-part rr-exchange-part" id="exchange" aria-labelledby={id}>
      <div className="rr-star3-head">
        <div className="rr-star3-title has-help">
          <h2 id={id} ref={head} tabIndex={-1}>
            천장 교환
          </h2>
          <InlineHelp label="천장 교환" lines={exchangeHelp(dates)} />
          <output className="rr-tally" aria-live="polite">
            <strong>{copies.length}</strong> / {cap}명
          </output>
        </div>
      </div>
      {/* The rule change cleared a 천장 here; any save of a record of the period clears it (78.1). */}
      {checkNeeded && (
        <ul className="rr-warnings">
          <li className="rr-warning">
            <span className="rr-warning-mark" aria-hidden="true">
              !
            </span>
            <span>이 기간의 교환 학생을 확인해 주세요.</span>
          </li>
        </ul>
      )}
      {copies.length > 0 && (
        <ul ref={list} className="rr-picks" aria-label="교환한 학생">
          {copies.map((copy, index) => {
            const student = students.get(copy.studentId);
            const name = nameOf(copy.studentId);
            const corner = newAt(index);
            const first = firstAt(index);
            return (
              <li key={keys.ids[index]} className="rr-pick">
                {first && <FirstMark silent />}
                <button
                  type="button"
                  className={`rr-tile portrait portrait-list is-rim-${KIND_TONES[typeOf(copy.studentId)]}`}
                  tabIndex={index === at ? 0 : -1}
                  onFocus={() => setCurrent(index)}
                  onClick={() => remove(index)}
                  onKeyDown={(event) => onTileKey(event, index)}
                >
                  <PortraitPicture
                    collectionUrl={student?.collectionUrl}
                    imageUrl={student?.imageUrl}
                  />
                  <PortraitName name={name} silent />
                  <span className="visually-hidden">{`${name}${corner && copy.isNew ? ' New' : ''}${first ? ' 초회' : ''}, 교환 빼기`}</span>
                </button>
                {corner && (
                  <button
                    type="button"
                    tabIndex={-1}
                    className={`rr-new-corner${copy.isNew ? ' is-on' : ''}`}
                    aria-label={`${name} New 표시`}
                    aria-pressed={copy.isNew}
                    onClick={() => toggleNew(index)}
                  >
                    {copy.isNew ? (
                      <NewSticker />
                    ) : (
                      <span className="rr-new-slot" aria-hidden="true">
                        New
                      </span>
                    )}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {/* Adds in a row show no line: the pick shows, the words are for screen readers (65.5). */}
      <p className="visually-hidden rr-picks-status" aria-live="polite">
        {said}
      </p>
      {copies.length > cap && (
        <ul className="rr-warnings">
          <li id={warningId} className="rr-warning" tabIndex={-1}>
            <span className="rr-warning-mark" aria-hidden="true">
              !
            </span>
            <span>
              {cap === 0
                ? '기록한 모집이 200회가 안 돼서 아직 교환할 수 없어요.'
                : `모집 포인트로는 ${cap}번까지 교환할 수 있어요.`}
            </span>
          </li>
        </ul>
      )}
      {copies.length < cap && (
        <div className="rr-picker-box">
          <StudentSearch
            choices={choices}
            toNamed={(student) => names.student(student.id)}
            query={query}
            onQuery={setQuery}
            onPress={(choice) => {
              const studentId = choice.student.id;
              change(
                [...copies, { studentId, isNew: newDefault(studentId) }],
                `${objectOf(nameOf(studentId))} 넣었어요 · ${copies.length + 1}명`,
              );
              // At the cap the search goes with the focus in it: the heading takes it (review fix 5).
              if (copies.length + 1 >= cap) head.current?.focus();
              else if (document.activeElement instanceof HTMLInputElement) {
                document.activeElement.select();
              }
            }}
            onKeys={(event) => {
              if (event.key !== 'Escape' || query === '') return false;
              event.preventDefault();
              setQuery('');
              return true;
            }}
            idle={{ choices, status: '' }}
            label="천장 교환 학생 이름으로 찾기"
          />
          <p className="add-keys rr-keys">
            <span>
              <span className="add-key-set">
                <kbd>↑</kbd>
                <kbd>↓</kbd>
              </span>
              고르기
            </span>
            <span>
              <kbd>Enter</kbd>
              넣기
            </span>
            <span>
              <span className="add-key-set">
                <kbd>Shift</kbd>+<kbd>Tab</kbd>
              </span>
              교환 학생으로:
              <span className="add-key-set">
                <kbd>←</kbd>
                <kbd>→</kbd>
              </span>
              칸 이동 · <kbd>N</kbd> New · <kbd>Delete</kbd> 빼기
            </span>
          </p>
        </div>
      )}
    </section>
  );
}
