import { useMemo, useRef, useState } from 'react';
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
 * change saves the whole list, with a toast (65.4); a failed save keeps the chips and says so under the row. The server
 * leaves out an exchange whose student is no pickup of the period any more, so a save drops it.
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

  if (block.students.length === 0 && block.points < 200) return null;
  const canAdd = block.canExchange && choices.length > 0;

  async function save(studentIds: number[]) {
    if (saving) return;
    setSaving(true);
    setFailed(false);
    try {
      onSaved(await saveRecruitmentExchanges(period.id, studentIds));
      toast('done', '천장 교환을 저장했습니다.');
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  const ids = block.students.map((each) => each.id);

  return (
    <div className="rr-exchanges" aria-busy={saving || undefined}>
      <div className="rr-exchange-row">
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
              onClick={() => save(ids.filter((_, at) => at !== index))}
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
      {block.warnings.length > 0 && (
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
            save([...ids, student.id]);
          }}
          onClose={() => setPicking(false)}
          returnFocus={opener}
        />
      )}
    </div>
  );
}
