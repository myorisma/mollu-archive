import type { Step } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { StepDivider } from './StepDivider';
import { TacticCard } from './TacticCard';

/**
 * A party's cards and dividers in order (direction.md 5.5, 5.7), with no numbers: the order is
 * their place. [pressed] is the id of the one pressed card, if any.
 */
export function StepList({
  steps,
  names,
  pressed,
  onPress,
}: {
  steps: readonly Step[];
  names: TacticNames;
  pressed: string | null;
  onPress: (stepId: string) => void;
}) {
  return (
    // WebKit drops the list role of a list styled `list-style: none` unless it is given.
    // biome-ignore lint/a11y/noRedundantRoles: needed for WebKit, see above
    <ol className="step-list" role="list">
      {steps.map((step) =>
        step.kind === 'card' ? (
          <TacticCard
            key={step.id}
            step={step}
            names={names}
            pressed={pressed === step.id}
            onPress={() => onPress(step.id)}
          />
        ) : (
          <StepDivider key={step.id} step={step} />
        ),
      )}
    </ol>
  );
}
