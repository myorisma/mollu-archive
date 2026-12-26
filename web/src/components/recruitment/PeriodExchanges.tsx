import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  type RecruitmentPeriodExchanges,
  type RecruitmentPeriodRecords,
  type Student,
  saveRecruitmentExchanges,
} from '../../api';
import { AddConfirm, recruitedOnOf } from '../../pages/RecruitmentFormPage';
import { AddedNotice, type AddedStudent } from '../../pages/RecruitmentPage';
import { exchangeCap, exchangeTiles, periodText } from '../../recruitment';
import { TacticNames } from '../../tactic/names';
import { StudentPicker } from '../editor/StudentPicker';
import { useGameButton } from '../GameButton';
import { StudentPortrait } from '../StudentPortrait';
import { useToast } from '../Toast';
import { FirstMark } from './FirstMark';
import { NewSticker } from './StarPicks';

/** Why the add button is off (78.1, the user's words). */
export const CAP_REASON = '모집 200회마다 1명';

/**
 * The old rule's exchange row of a period before 2026-11-10 (direction.md 78.1; plan 12.1), under the
 * period heading: 「천장 교환」 {n}명, each exchanged student as the shared portrait with 초회, its New
 * toggle and its × (no confirm: adding back is one step), then 「천장 교환 추가」. At floor(P / 200)
 * exchanges the button stays, off, with its reason. Each change saves the whole list, with a toast
 * (65.4); a failed save keeps the row and says so under it. A save that offers New students asks or
 * adds them as a record's save does (plan 7.3). [period] is the whole period, its records unfiltered
 * by the search, for 초회.
 */
export function PeriodExchanges({
  period,
  students,
  onSaved,
}: {
  period: RecruitmentPeriodRecords & { exchanges: RecruitmentPeriodExchanges };
  students: Map<number, Student>;
  onSaved: (exchanges: RecruitmentPeriodExchanges) => void;
}) {
  const block = period.exchanges;
  const toast = useToast();
  const add = useGameButton('sub', { small: true });
  const labelId = useId();
  const reasonId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  // Set by a pick or a ×; read once the saved block is drawn.
  const added = useRef(false);
  const removed = useRef<{ at: number; period: Element | null } | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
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
  const names = useMemo(() => new TacticNames([...students.values()], []), [students]);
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
  const full = block.students.length >= exchangeCap(block.points);
  const tiles = exchangeTiles({ records: period.records, exchanges: block });

  async function save(list: { studentId: number; isNew?: boolean }[]) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      const saved = await saveRecruitmentExchanges(period.id, list);
      onSaved(saved);
      toast('done', '천장 교환을 저장했습니다.');
      const offered = saved.newStudents?.offered ?? [];
      const rows = saved.newStudents?.added ?? [];
      if (rows.length > 0) {
        setAutoAdded(
          rows.map((each) => ({
            studentId: each.studentId,
            name: students.get(each.studentId)?.name ?? '알 수 없는 학생',
            updatedAt: each.updatedAt,
          })),
        );
      } else if (offered.length > 0) {
        setAsked(offered);
      }
    } catch {
      added.current = false;
      removed.current = null;
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  // The list as shown; each student's New rides on its first portrait, the one with the toggle.
  const firstOf = (index: number) =>
    tiles.findIndex((each) => each.id === tiles[index].id) === index;
  const entries = tiles.map((tile, index) =>
    firstOf(index) ? { studentId: tile.id, isNew: tile.isNew } : { studentId: tile.id },
  );

  return (
    <div className="rr-exchanges" aria-busy={saving || undefined}>
      {/* biome-ignore lint/a11y/useSemanticElements: a row of portraits and a button, not form fields */}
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
                  sticker={
                    <>
                      {/* New on the student's first exchange (12.1): its own toggle, as the form's corner. */}
                      {firstOf(index) && (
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
                      <button
                        type="button"
                        className="rr-exchange-remove"
                        aria-label={`${name} 교환 지우기`}
                        title="교환 지우기"
                        onClick={(event) => {
                          removed.current = {
                            at: index,
                            period: event.currentTarget.closest('.rr-period'),
                          };
                          save(entries.filter((_, at) => at !== index));
                        }}
                      >
                        <span aria-hidden="true">×</span>
                      </button>
                    </>
                  }
                />
              );
            })}
          </ul>
        )}
        {choices.length > 0 && (
          <span className="rr-exchange-add">
            <button
              ref={opener}
              type="button"
              className={add.className}
              style={add.style}
              aria-disabled={full || undefined}
              aria-describedby={full ? reasonId : undefined}
              onClick={() => {
                if (!full) setPicking(true);
              }}
            >
              천장 교환 추가
            </button>
            {full && (
              <span id={reasonId} className="rr-exchange-reason">
                {CAP_REASON}
              </span>
            )}
          </span>
        )}
      </div>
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
          onAnswered={() => {
            setAsked(null);
            // The box may have turned 바로 추가 on: the list comes again with the setting.
            onSaved(block);
          }}
        />
      )}
      {autoAdded.length > 0 && <AddedNotice added={autoAdded} />}
      {picking && (
        <StudentPicker
          title={`${periodText(period.startsAt, period.endsAt)} 천장 교환`}
          lead="이 기간 픽업 학생 중 한 명을 고릅니다."
          choices={choices}
          toNamed={(student) => names.student(student.id)}
          onPick={(student) => {
            setPicking(false);
            added.current = true;
            save([...entries, { studentId: student.id }]);
          }}
          onClose={() => setPicking(false)}
          returnFocus={opener}
        />
      )}
    </div>
  );
}
