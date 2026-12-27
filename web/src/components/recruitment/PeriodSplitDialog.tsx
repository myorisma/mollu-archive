import { type FormEvent, type RefObject, useId, useState } from 'react';
import {
  clearRecruitmentSplit,
  type RecruitmentList,
  type RecruitmentPeriodGems,
  type RecruitmentPeriodRecords,
  type RecruitmentPeriodSplit,
  saveRecruitmentSplit,
} from '../../api';
import { errorMessage } from '../../errorMessages';
import { count, digitsOnly, periodText } from '../../recruitment';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';
import { useToast } from '../Toast';

const FIELDS = [
  { key: 'gemPulls', label: '청휘석 모집' },
  { key: 'ticketPulls', label: '티켓 모집' },
  { key: 'freePulls', label: '무료 모집' },
] as const;

type Texts = Record<keyof RecruitmentPeriodSplit, string>;

/** The dialog's start values: the override, else the computed split (78.2). */
export function splitOf(gems: RecruitmentPeriodGems): RecruitmentPeriodSplit {
  return (
    gems.override ?? {
      gemPulls: gems.paidPulls,
      // The mileage tickets in tens, and the 다른 티켓 the records name.
      ticketPulls: gems.ticketsUsed * 10 + gems.otherTicketPulls,
      freePulls: gems.freePulls,
    }
  );
}

/**
 * The dialog of 「직접 고치기」, part 5 of the period heading C (direction.md 78.2): the member's own
 * 청휘석, ticket and free pulls of the period. A sum that is not the period's pulls warns and never
 * blocks (plan 5.3). Three empty fields save as 계산값으로 되돌리기; one left empty among typed ones
 * counts as 0. After a save or a clear the list shows the new values and the focus goes back to
 * [returnFocus].
 */
export function PeriodSplitDialog({
  period,
  gems,
  returnFocus,
  onList,
  onClose,
}: {
  period: RecruitmentPeriodRecords;
  gems: RecruitmentPeriodGems;
  returnFocus: RefObject<HTMLButtonElement | null>;
  onList: (list: RecruitmentList) => void;
  onClose: () => void;
}) {
  const ids = useId();
  const toast = useToast();
  const final = useGameButton('final', { small: true });
  const sub = useGameButton('sub', { small: true });
  const [start] = useState<Texts>(() => {
    const split = splitOf(gems);
    return {
      gemPulls: String(split.gemPulls),
      ticketPulls: String(split.ticketPulls),
      freePulls: String(split.freePulls),
    };
  });
  const [texts, setTexts] = useState(start);
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const sum = FIELDS.reduce((total, { key }) => total + Number(texts[key] || 0), 0);
  const empty = FIELDS.every(({ key }) => texts[key] === '');
  const mismatch = !empty && sum !== period.pulls;

  const close = () => {
    if (busy) return false;
    onClose();
  };

  async function send(kind: 'save' | 'clear') {
    if (busy) return;
    setBusy(kind);
    setFailure(null);
    try {
      const list =
        kind === 'clear'
          ? await clearRecruitmentSplit(period.id)
          : await saveRecruitmentSplit(period.id, numbers());
      onList(list);
      toast('done', kind === 'clear' ? '계산값으로 되돌렸습니다.' : '청휘석을 저장했습니다.');
      onClose();
    } catch (error) {
      setFailure(
        errorMessage(error, kind === 'clear' ? '되돌리지 못했습니다.' : '저장하지 못했습니다.'),
      );
      setBusy(null);
    }
  }

  // What a save sends: an empty field counts as 0.
  function numbers(): RecruitmentPeriodSplit {
    return {
      gemPulls: Number(texts.gemPulls || 0),
      ticketPulls: Number(texts.ticketPulls || 0),
      freePulls: Number(texts.freePulls || 0),
    };
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    // The computed split saved as it is would make the period typed, and a typed period passes no
    // ticket on (plan 5.7 P2): nothing to send. The numbers count, not the texts (a cleared 0, 05),
    // and all empty on a computed split is that split too.
    const computed = splitOf(gems);
    if (!gems.override && (empty || FIELDS.every(({ key }) => numbers()[key] === computed[key]))) {
      close();
      return;
    }
    void send(empty ? 'clear' : 'save');
  }

  const [from, to] = periodText(period.startsAt, period.endsAt).split(' ~ ');
  return (
    <Dialog
      title={
        // Each day is one unit: a narrow title breaks after "~" (a year-crossing range at 320,
        // direction.md 102) or before 청휘석 고치기, never inside a day.
        <>
          <span className="rr-nowrap">{to ? `${from} ~` : from}</span>{' '}
          {to && <span className="rr-nowrap">{to}</span>} 청휘석 고치기
        </>
      }
      onClose={close}
      className="rr-split-dialog"
      returnFocus={returnFocus}
      backdropClose={false}
    >
      <form onSubmit={submit} noValidate>
        <div className="rr-split-body">
          <p id={`${ids}-hint`} className="rr-split-hint">
            자동 계산과 다를 때만 적어요. 비우면 계산값으로 돌아가요.
          </p>
          <div className="rr-split-fields">
            {FIELDS.map(({ key, label }) => (
              <div key={key} className="field rr-number">
                <label htmlFor={`${ids}-${key}`}>{label}</label>
                <IgField
                  id={`${ids}-${key}`}
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={5}
                  value={texts[key]}
                  readOnly={busy !== null}
                  aria-describedby={mismatch ? `${ids}-hint ${ids}-sum` : `${ids}-hint`}
                  onChange={(event) =>
                    setTexts({ ...texts, [key]: digitsOnly(event.target.value) })
                  }
                  end={<span className="rr-unit">회</span>}
                />
              </div>
            ))}
          </div>
          {mismatch && (
            <ul id={`${ids}-sum`} className="rr-warnings">
              <li className="rr-warning">
                <span className="rr-warning-mark" aria-hidden="true">
                  !
                </span>
                <span>
                  세 값을 더하면 {count(sum)}회예요. 기록한 모집은 {count(period.pulls)}회예요.
                </span>
              </li>
            </ul>
          )}
          {failure && (
            <p role="alert" className="error dialog-error">
              {failure}
            </p>
          )}
        </div>
        <p className="dialog-actions">
          {gems.override && (
            <button
              type="button"
              className="text-action rr-split-reset"
              aria-disabled={busy !== null || undefined}
              onClick={() => send('clear')}
            >
              {busy === 'clear' ? '되돌리는 중' : '계산값으로 되돌리기'}
            </button>
          )}
          <button
            type="button"
            className={sub.className}
            style={sub.style}
            aria-disabled={busy !== null || undefined}
            onClick={close}
          >
            취소
          </button>
          <button
            type="submit"
            className={final.className}
            style={final.style}
            aria-disabled={busy !== null || undefined}
          >
            {busy === 'save' ? '저장하는 중' : '저장'}
          </button>
        </p>
      </form>
    </Dialog>
  );
}
