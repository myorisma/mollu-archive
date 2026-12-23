import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type RecruitmentPeriodExchanges,
  type RecruitmentPeriodRecords,
  type Student,
  saveRecruitmentExchanges,
} from '../../api';
import { periodText, warningText } from '../../recruitment';
import { TacticNames } from '../../tactic/names';
import { StudentPicker } from '../editor/StudentPicker';
import { useGameButton } from '../GameButton';
import { useToast } from '../Toast';

/**
 * The old rule's exchange row of a period before 2026-11-10 (direction.md 78.1), under the period
 * heading: a "천장 교환: {student}" chip per exchange with its × (no confirm: adding back is one
 * step), "천장 교환 추가" while the points allow another, and the 63.6 warning past the points. Each
 * change saves the whole list, with a toast (65.4); a failed save keeps the chips and says so under
 * the row. An add that uses the last exchange the points allow takes the add button away, so the
 * focus goes to the new chip's ×. The server leaves out an exchange whose student is no pickup of the period any more, so a save drops it.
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
  const opener = useRef<HTMLButtonElement>(null);
  const row = useRef<HTMLDivElement>(null);
  // Set by a pick or a ×; read once the saved block is drawn.
  const added = useRef(false);
  const removed = useRef<{ at: number; period: Element | null } | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const choices = useMemo(
    () =>
      block.pickups.flatMap((pickup) => {
        const student = students.get(pickup.id);
        return student ? [{ student }] : [];
      }),
    [block.pickups, students],
  );
  const names = useMemo(() => new TacticNames([...students.values()], []), [students]);
  useEffect(() => {
    const gone = removed.current;
    if (gone) {
      removed.current = null;
      // The next chip's ×, else the one before, else 추가 (it may have come back), else the heading.
      const removes = [
        ...(row.current?.querySelectorAll<HTMLElement>('.rr-exchange-remove') ?? []),
      ];
      const next = removes[gone.at] ?? removes[gone.at - 1] ?? opener.current;
      if (next?.isConnected) next.focus();
      else gone.period?.querySelector<HTMLElement>('.rr-period-head')?.focus();
      return;
    }
    if (!added.current || block.students.length === 0) return;
    added.current = false;
    if (opener.current?.isConnected) return;
    [...(row.current?.querySelectorAll<HTMLElement>('.rr-exchange-remove') ?? [])].at(-1)?.focus();
  }, [block]);

  const canAdd = block.canExchange && choices.length > 0;
  if (block.students.length === 0 && !canAdd && block.warnings.length === 0 && !block.checkNeeded)
    return null;

  async function save(studentIds: number[]) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      onSaved(await saveRecruitmentExchanges(period.id, studentIds));
      toast('done', '천장 교환을 저장했습니다.');
    } catch {
      added.current = false;
      removed.current = null;
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  const ids = block.students.map((each) => each.id);

  return (
    <div className="rr-exchanges" aria-busy={saving || undefined}>
      {(block.students.length > 0 || canAdd) && (
        <div ref={row} className="rr-exchange-row">
          {block.students.map((each, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the same student may be exchanged twice
            <span key={index} className="rr-exchange-chip">
              <span className="rr-exchange-name" title={each.name}>
                천장 교환: {each.name}
              </span>
              <button
                type="button"
                className="rr-exchange-remove"
                aria-label={`${each.name} 교환 지우기`}
                title="교환 지우기"
                onClick={(event) => {
                  removed.current = {
                    at: index,
                    period: event.currentTarget.closest('.rr-period'),
                  };
                  save(ids.filter((_, at) => at !== index));
                }}
              >
                <span aria-hidden="true">×</span>
              </button>
            </span>
          ))}
          {canAdd && (
            <button
              ref={opener}
              type="button"
              className={add.className}
              style={add.style}
              onClick={() => setPicking(true)}
            >
              천장 교환 추가
            </button>
          )}
        </div>
      )}
      {(block.warnings.length > 0 || block.checkNeeded) && (
        <ul className="rr-warnings">
          {block.warnings.map((warning, index) => {
            const [line, check] = warningText(warning, {
              scopeLabel: '',
              startStack: null,
              names: () => null,
            });
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: warnings have no ID of their own
              <li key={index} className="rr-warning">
                <span className="rr-warning-mark" aria-hidden="true">
                  !
                </span>
                <span>
                  {line}
                  {check && <span className="rr-warning-check">{check}</span>}
                </span>
              </li>
            );
          })}
          {/* The rule change cleared a 천장 here; any save of the list clears it (78.1). */}
          {block.checkNeeded && (
            <li className="rr-warning">
              <span className="rr-warning-mark" aria-hidden="true">
                !
              </span>
              <span>이 기간의 교환 학생을 확인해 주세요.</span>
            </li>
          )}
        </ul>
      )}
      {failed && (
        <p role="alert" className="hint error">
          천장 교환을 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.
        </p>
      )}
      {picking && (
        <StudentPicker
          title={`${periodText(period.startsAt, period.endsAt)} 천장 교환`}
          lead="이 기간 픽업 학생 중 한 명을 고릅니다."
          choices={choices}
          toNamed={(student) => names.student(student.id)}
          onPick={(student) => {
            setPicking(false);
            added.current = true;
            save([...ids, student.id]);
          }}
          onClose={() => setPicking(false)}
          returnFocus={opener}
        />
      )}
    </div>
  );
}
