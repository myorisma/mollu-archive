import { type ReactNode, useId } from 'react';

export type Choice<T extends string> = {
  value: T;
  label: string;
  /** A game icon before the name (step 11d, direction.md 2.5), hidden from screen readers. */
  icon?: ReactNode;
  /** Why it cannot be picked; it stays in the list, off (direction.md 5.2, plan 4.2). */
  off?: boolean;
};

/**
 * A row of choice boxes for one value (direction.md 5.8, the "보스 정보" screen): radio buttons
 * drawn as 44px boxes, the picked one in the picked chip's look. One that cannot be picked is not
 * left out: it is off (`aria-disabled`, dashed), a press does nothing, and [why] under the row says
 * why.
 */
export function Choices<T extends string>({
  legend,
  name,
  choices,
  value,
  onChange,
  why,
  className,
}: {
  legend: ReactNode;
  name: string;
  choices: readonly Choice<T>[];
  value: T | null;
  onChange: (value: T) => void;
  why?: string | null;
  className?: string;
}) {
  const whyId = useId();
  return (
    <div className={className}>
      <fieldset className="choices" aria-describedby={why ? whyId : undefined}>
        <legend>{legend}</legend>
        {choices.map((choice) => (
          <label
            key={choice.value}
            className={`choice${choice.value === value ? ' is-on' : ''}${choice.off ? ' is-off' : ''}`}
          >
            <input
              type="radio"
              className="choice-input"
              name={name}
              value={choice.value}
              checked={choice.value === value}
              aria-disabled={choice.off || undefined}
              onChange={() => {
                if (!choice.off) onChange(choice.value);
              }}
            />
            {choice.icon}
            {choice.label}
          </label>
        ))}
      </fieldset>
      {why && (
        <p id={whyId} className="choice-why">
          {why}
        </p>
      )}
    </div>
  );
}
