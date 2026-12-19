import { useId } from 'react';
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength } from '../displayName';
import { IgField } from './IgField';

/**
 * The display name input of sign-up and of the my-info screen, with the length the server counts.
 * No `maxLength`: the browser counts UTF-16 units, so an emoji would count twice. While the name
 * is being sent it is read-only, not disabled, so that it keeps the focus (Enter sends the form).
 */
export function DisplayNameField({
  label,
  value,
  onChange,
  readOnly = false,
  focusFirst = false,
  invalid = false,
}: {
  /** The field a dialog step puts the focus on first (`data-autofocus`, the login popup). */
  focusFirst?: boolean;
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  /** Empty where a name is needed, after a press (51.4): marked, the hint as its error. */
  invalid?: boolean;
}) {
  const id = useId();
  const hintId = useId();
  const length = displayNameLength(value);
  const tooLong = length > DISPLAY_NAME_MAX_LENGTH;

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <IgField
        id={id}
        type="text"
        value={value}
        autoComplete="nickname"
        spellCheck={false}
        readOnly={readOnly}
        data-autofocus={focusFirst || undefined}
        aria-describedby={hintId}
        aria-invalid={tooLong || invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id={hintId} className={tooLong || invalid ? 'hint error' : 'hint'}>
        {`화면에는 "이름 선생님"으로 보입니다. 앞뒤 공백을 뺀 1~${DISPLAY_NAME_MAX_LENGTH}자입니다. `}
        {tooLong
          ? `지금 ${length}자로 ${DISPLAY_NAME_MAX_LENGTH}자를 넘었습니다.`
          : `(${length}/${DISPLAY_NAME_MAX_LENGTH}자)`}
      </p>
    </div>
  );
}
