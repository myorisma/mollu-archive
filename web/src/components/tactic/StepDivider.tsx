import type { DividerStep } from '../../api';

/** A line between cards with its label, "2페이즈" (direction.md 5.5). It is not pressed. */
export function StepDivider({ step }: { step: DividerStep }) {
  return (
    <li className="step-divider">
      <span className="step-divider-label">{step.label}</span>
    </li>
  );
}
