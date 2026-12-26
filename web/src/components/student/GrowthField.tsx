import { useId } from 'react';
import { Stepper } from '../Stepper';

/**
 * A growth number on 학생 상세 (direction.md 68.18): its label, then the shared joined stepper
 * (− | value | +).
 */
export function GrowthField({
  label,
  labelHidden = false,
  small = false,
  ...stepper
}: {
  label: string;
  labelHidden?: boolean;
  /** A mark inside the value before the number: "T" for a tier. */
  inner?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  describedBy?: string;
  /** The tiers' and 능력 개방's size: 30px. */
  small?: boolean;
}) {
  const id = useId();
  return (
    <span className="sd-field">
      <label htmlFor={id} className={labelHidden ? 'visually-hidden' : 'sd-field-label'}>
        {label}
      </label>
      <Stepper id={id} label={label} small={small} {...stepper} />
    </span>
  );
}
