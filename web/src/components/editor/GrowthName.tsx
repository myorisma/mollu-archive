import { formText } from '../../tactic/names';
import { splitStudentName } from '../../tactic/studentName';
import { maskStyle, useIcons } from '../GameIcons';
import { usePicture } from '../StudentFace';

/** Seven characters or more, counted in code points with spaces, take the smaller size (direction.md 32.2). */
export function isLongName(base: string): boolean {
  return [...base].length >= 7;
}

/**
 * A student's name in the 학생 상세 스펙 row head (direction.md 32.2): line 1 the base name with
 * its form number, line 2 the variant in brackets and then the 조력자 "A" badge. Each line is one
 * line; a name too long for the column is cut with "…" as a guard, and [label] keeps it whole in
 * the title. The badge is hidden from assistive tech; ", 조력자" is in the text instead.
 */
export function GrowthName({
  name,
  label,
  formNo,
  tacticRole,
  assist,
}: {
  name: string;
  label: string;
  formNo: number | null;
  tacticRole: string | null;
  assist: boolean;
}) {
  const [base, variant] = splitStudentName(name);
  const second = `${variant ?? ''}${tacticRole ? ` · ${tacticRole}` : ''}`.trim();
  return (
    <span className="growth-name" title={label}>
      <span className={isLongName(base) ? 'growth-name-base is-long' : 'growth-name-base'}>
        {base}
        {formNo !== null && (
          <>
            <span className="visually-hidden"> {formText(formNo)}</span>
            <span className="student-name-form" aria-hidden="true">
              {formNo}
            </span>
          </>
        )}
      </span>
      {(second !== '' || assist) && (
        <span className="growth-name-sub">
          {second !== '' && <span className="growth-name-variant">{second}</span>}
          {assist && <AssistMark />}
        </span>
      )}
    </span>
  );
}

/** The editor card's "A" badge, small: the game's picture, or its CSS stand-in. */
function AssistMark() {
  const sprite = usePicture(useIcons()?.card?.assist, 'background');
  return (
    <>
      <span className="visually-hidden">, 조력자</span>
      <span
        className={sprite ? 'growth-assist is-sprite' : 'growth-assist'}
        style={sprite ? maskStyle(sprite) : undefined}
        aria-hidden="true"
      >
        {sprite ? null : 'A'}
      </span>
    </>
  );
}
