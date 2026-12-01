import { formText } from '../tactic/names';
import { splitStudentName } from '../tactic/studentName';

/**
 * A student's full name on one line (direction.md 4.2 "이름 줄", 5.5): a variant in brackets
 * follows the name 0.15em off, in the muted ink and Medium ("호시노 (수영복)"), and the line breaks
 * before the bracket only when it does not fit (styles.css, .student-name-variant). [formNo]
 * follows for a student with two forms ("(무장) 1", direction.md 5.8 "폼 번호"): drawn as the
 * number alone and said as "폼 1". [role] follows when two students of the response are not told
 * apart otherwise ("(무장) · 탱커"). The text, read as a whole, is the name as it is.
 *
 * [fallback] marks a name standing where the face failed or is missing: the read screen's "이름
 * 보기" never hides it (spec 4.1). [hidden] hides the drawn name from screen readers, where a
 * hidden sentence of the block says it instead.
 */
export function StudentName({
  name,
  role = null,
  formNo = null,
  fallback = false,
  hidden = false,
}: {
  name: string;
  role?: string | null;
  formNo?: number | null;
  fallback?: boolean;
  hidden?: boolean;
}) {
  const [first, second] = splitStudentName(name);
  const roleText = role ? ` · ${role}` : '';
  const classes = ['student-name'];
  if (second !== undefined) classes.push('is-split');
  if (fallback) classes.push('is-fallback');
  const form =
    formNo === null ? null : (
      <>
        <span className="visually-hidden"> {formText(formNo)}</span>
        <span className="student-name-form" aria-hidden="true">
          {formNo}
        </span>
      </>
    );
  return (
    <span className={classes.join(' ')} aria-hidden={hidden || undefined}>
      {second === undefined ? (
        <span className="student-name-line">
          {first}
          {form}
          {roleText}
        </span>
      ) : (
        <>
          <span className="student-name-line">{first}</span>
          <span className="student-name-variant">
            {second}
            {form}
            {roleText}
          </span>
        </>
      )}
    </span>
  );
}
