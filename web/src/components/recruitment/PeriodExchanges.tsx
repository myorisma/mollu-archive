import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  type RecruitmentPeriodExchanges,
  type RecruitmentPeriodRecords,
  type Student,
  saveRecruitmentExchanges,
} from '../../api';
import { AddConfirm, recruitedOnOf } from '../../pages/RecruitmentFormPage';
import { AddedNotice, type AddedStudent } from '../../pages/RecruitmentPage';
import { exchangeTiles } from '../../recruitment';
import { useGameButton } from '../GameButton';
import { StudentPortrait } from '../StudentPortrait';
import { useToast } from '../Toast';
import { FirstMark } from './FirstMark';
import { KIND_TONES } from './RecordCard';
import { NewSticker } from './StarPicks';

/**
 * The old rule's exchange row of a period before 2026-11-10 (direction.md 78.1; plan 12.1), under the
 * period heading: 「천장 교환」 {n}명, each exchanged student as the shared portrait with 초회, its New
 * toggle and its × (no confirm: adding back is one step), each in its banner kind's rim, then 「천장
 * 교환」 while 200 or more points are left (2026-12-28; none below). Each change saves the whole list, with a toast
 * (65.4); a failed save keeps the row and says so under it. A save that offers New students asks or
 * adds them as a record's save does (plan 7.3). [period] is the whole period, its records unfiltered
 * by the search, for 초회.
 *
 * From 2026-12-28 (78.1 "display only") a period with a record only shows the exchanges: New as the
 * plain sticker, no ×, and 「천장 교환」 is a link to the 천장 교환 part of the form of the period's
 * record saved last (ties: the lowest banner ID). A period with no record left keeps its × and New.
 */
export function PeriodExchanges({
  period,
  students,
  onSaved,
  onRefresh,
}: {
  period: RecruitmentPeriodRecords & { exchanges: RecruitmentPeriodExchanges };
  students: Map<number, Student>;
  onSaved: (exchanges: RecruitmentPeriodExchanges) => void;
  /** The list again, after 추가 in the question: it may have turned 바로 추가 on. */
  onRefresh: () => void;
}) {
  const block = period.exchanges;
  const toast = useToast();
  const add = useGameButton('sub', { small: true });
  const labelId = useId();
  const opener = useRef<HTMLAnchorElement>(null);
  const row = useRef<HTMLDivElement>(null);
  // Set by a pick or a ×; read once the saved block is drawn.
  const added = useRef(false);
  const removed = useRef<{ at: number; period: Element | null } | null>(null);
  const [saving, setSaving] = useState(false);
  // One save at a time; the add button opens nothing meanwhile, so no pick is dropped.
  const inFlight = useRef(false);
  const [failed, setFailed] = useState(false);
  // After a save with New students to offer: the question (매번 묻기) or the added rows (바로 추가).
  const [asked, setAsked] = useState<number[] | null>(null);
  const [autoAdded, setAutoAdded] = useState<AddedStudent[]>([]);
  const choices = useMemo(
    () =>
      block.pickups.flatMap((pickup) => {
        const student = students.get(pickup.id);
        return student ? [{ student }] : [];
      }),
    [block.pickups, students],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the saved block is drawn
  useEffect(() => {
    const removes = () => [
      ...(row.current?.querySelectorAll<HTMLElement>('.rr-exchange-remove') ?? []),
    ];
    const gone = removed.current;
    if (gone) {
      removed.current = null;
      // The next ×, else the one before, else the button (78.1 "Keyboard"), else the heading.
      const next = removes()[gone.at] ?? removes()[gone.at - 1] ?? opener.current;
      if (next?.isConnected) next.focus();
      else gone.period?.querySelector<HTMLElement>('.rr-period-head')?.focus();
      return;
    }
    if (!added.current) return;
    added.current = false;
    removes().at(-1)?.focus();
  }, [block]);

  if (period.records.length === 0 && block.students.length === 0 && !block.checkNeeded) return null;
  // The button only while 200 or more points are left (78.1, 2026-12-28): no off button, no reason.
  const canAdd = block.canExchange && choices.length > 0;
  const tiles = exchangeTiles({ records: period.records, exchanges: block });
  // With a record the exchanges are set in its form (94.1); the row only shows them.
  const shown = period.records.length > 0;
  const formBanner = shown
    ? [...period.records].sort(
        (a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.banner.id - b.banner.id,
      )[0].banner.id
    : null;

  /** Saves [list]; [focus] says where the focus goes once the saved block is drawn. */
  async function save(
    list: { studentId: number; isNew?: boolean }[],
    focus: 'added' | { at: number; period: Element | null } | null = null,
  ) {
    if (inFlight.current) return;
    inFlight.current = true;
    added.current = focus === 'added';
    removed.current = focus !== 'added' ? focus : null;
    setSaving(true);
    setFailed(false);
    try {
      const saved = await saveRecruitmentExchanges(period.id, list);
      onSaved(saved);
      toast('done', '천장 교환을 저장했습니다.');
      const offered = saved.newStudents?.offered ?? [];
      const rows = saved.newStudents?.added ?? [];
      // An open question keeps its students and takes the new ones, but only those still New here
      // and not added at once (바로 추가 answers a student in both lists).
      const stillNew = new Set(saved.students.filter((each) => each.isNew).map((each) => each.id));
      const addedIds = new Set(rows.map((each) => each.studentId));
      setAsked((before) => {
        const next = [...new Set([...(before ?? []), ...offered])].filter(
          (id) => stillNew.has(id) && !addedIds.has(id),
        );
        return next.length > 0 ? next : null;
      });
      if (rows.length > 0) {
        setAutoAdded(
          rows.map((each) => ({
            studentId: each.studentId,
            name: students.get(each.studentId)?.name ?? '알 수 없는 학생',
            updatedAt: each.updatedAt,
          })),
        );
      }
    } catch {
      added.current = false;
      removed.current = null;
      setFailed(true);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }
  // The list as shown. New goes only with the student it was toggled on; the server keeps the others.
  const firstOf = (index: number) =>
    tiles.findIndex((each) => each.id === tiles[index].id) === index;
  const entries: { studentId: number; isNew?: boolean }[] = tiles.map((tile) => ({
    studentId: tile.id,
  }));

  return (
    <div className="rr-exchanges" aria-busy={saving || undefined}>
      {(tiles.length > 0 || canAdd) && (
        // biome-ignore lint/a11y/useSemanticElements: a row of portraits and a button, not form fields
        <div
          ref={row}
          className="rr-exchange-row"
          role="group"
          aria-labelledby={tiles.length > 0 ? labelId : undefined}
          aria-label={tiles.length > 0 ? undefined : '천장 교환'}
        >
          {tiles.length > 0 && (
            <p id={labelId} className="rr-exchange-label">
              <span className="rr-exchange-title">천장 교환</span>{' '}
              <span className="rr-exchange-count">{tiles.length}명</span>
            </p>
          )}
          {tiles.length > 0 && (
            <ul className="rr-exchange-list">
              {tiles.map((tile, index) => {
                const student = students.get(tile.id);
                const name = student?.name ?? '알 수 없는 학생';
                return (
                  <StudentPortrait
                    // biome-ignore lint/suspicious/noArrayIndexKey: the same student may be exchanged twice
                    key={index}
                    name={name}
                    collectionUrl={student?.collectionUrl}
                    imageUrl={student?.imageUrl}
                    size="list"
                    rim={KIND_TONES[tile.bannerType]}
                    sticker={
                      <>
                        {/* New on the student's first exchange (12.1): its own toggle, as the form's corner. */}
                        {shown && tile.isNew && (
                          <>
                            <NewSticker />
                            <span className="visually-hidden">New</span>
                          </>
                        )}
                        {!shown && firstOf(index) && (
                          <button
                            type="button"
                            className={`rr-new-corner${tile.isNew ? ' is-on' : ''}`}
                            aria-label={`${name} New 표시`}
                            aria-pressed={tile.isNew}
                            onClick={() =>
                              save(
                                entries.map((each, at) =>
                                  at === index ? { ...each, isNew: !tile.isNew } : each,
                                ),
                              )
                            }
                          >
                            {tile.isNew ? (
                              <NewSticker />
                            ) : (
                              <span className="rr-new-slot" aria-hidden="true">
                                New
                              </span>
                            )}
                          </button>
                        )}
                        {tile.isFirst && <FirstMark />}
                        {!shown && (
                          <button
                            type="button"
                            className="rr-exchange-remove"
                            aria-label={`${name} 교환 지우기`}
                            onClick={(event) =>
                              save(
                                entries.filter((_, at) => at !== index),
                                { at: index, period: event.currentTarget.closest('.rr-period') },
                              )
                            }
                          >
                            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                              <path
                                d="M2.5 2.5l7 7M9.5 2.5l-7 7"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                              />
                            </svg>
                          </button>
                        )}
                      </>
                    }
                  />
                );
              })}
            </ul>
          )}
          {canAdd && formBanner !== null && (
            <Link
              ref={opener}
              className={add.className}
              style={add.style}
              to={`/me/recruitment/${formBanner}#exchange`}
            >
              천장 교환
            </Link>
          )}
        </div>
      )}
      {/* The rule change cleared a 천장 here; any save of the list clears it (78.1). */}
      {block.checkNeeded && (
        <ul className="rr-warnings">
          <li className="rr-warning">
            <span className="rr-warning-mark" aria-hidden="true">
              !
            </span>
            <span>이 기간의 교환 학생을 확인해 주세요.</span>
          </li>
        </ul>
      )}
      {failed && (
        <p role="alert" className="hint error">
          천장 교환을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.
        </p>
      )}
      {asked && (
        <AddConfirm
          asked={{ studentIds: asked, recruitedOn: recruitedOnOf(period) }}
          students={students}
          skipScope="이 기간"
          onAnswered={(addedThem) => {
            // Only the students this box asked: one saved meanwhile stays asked.
            const answered = new Set(asked);
            setAsked((before) => {
              const left = (before ?? []).filter((id) => !answered.has(id));
              return left.length > 0 ? left : null;
            });
            // The box goes; the focus goes to the add button (else the period heading).
            if (opener.current) opener.current.focus();
            else
              row.current
                ?.closest('.rr-period')
                ?.querySelector<HTMLElement>('.rr-period-head')
                ?.focus();
            // 추가 may have turned 바로 추가 on: the list comes again with the setting.
            if (addedThem) onRefresh();
          }}
        />
      )}
      {autoAdded.length > 0 && (
        // A new key per add: a notice undone once shows again for the next automatic add.
        <AddedNotice
          key={autoAdded.map((each) => `${each.studentId}@${each.updatedAt}`).join()}
          added={autoAdded}
        />
      )}
    </div>
  );
}
