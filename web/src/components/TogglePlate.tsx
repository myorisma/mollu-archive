import type { CSSProperties, HTMLAttributes, ReactNode } from 'react';
import type { TYPE_COLORS } from '../labels';

export type TogglePart<T extends string> = {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  /** An attack or armor type's part: pressed, it fills with that type's colour (51.2c). */
  type?: (typeof TYPE_COLORS)[keyof typeof TYPE_COLORS];
  /** For a part with colours of its own: set --part-word and --part-fill on it (plate-controls.css). */
  className?: string;
  /** The full name of a part whose label is shortened. */
  title?: string;
};

/**
 * The joined toggle plate (direction.md 51.2c): the buttons of one group (`aria-pressed`) as the
 * parts of one leaned plate, 44px high. The caller names the group:
 * `role` and `aria-labelledby` here, or a fieldset around it. [perRow] breaks a group too wide for its
 * place into rows of equal columns, each row a plate of its own (67.1a 역할). With [joinWide] those
 * rows are one row where the plate's own place is 20rem or wider (the five type parts).
 */
export function TogglePlate<T extends string>({
  parts,
  isOn,
  onPress,
  perRow = parts.length,
  joinWide = false,
  ...group
}: {
  parts: readonly TogglePart<T>[];
  isOn: (value: T) => boolean;
  onPress: (value: T) => void;
  perRow?: number;
  joinWide?: boolean;
} & Pick<
  HTMLAttributes<HTMLSpanElement>,
  'role' | 'aria-label' | 'aria-labelledby' | 'aria-describedby'
>) {
  const plate = (row: readonly TogglePart<T>[], named: typeof group | null) => (
    <span
      key={row[0]?.value}
      {...named}
      className="segments toggle-segments is-plate"
      style={{ '--columns': row.length } as CSSProperties}
    >
      {row.map((part) => (
        <button
          key={part.value}
          type="button"
          className={[
            'segment',
            part.type && `is-type type-${part.type}`,
            part.className,
            isOn(part.value) && 'is-on',
          ]
            .filter(Boolean)
            .join(' ')}
          aria-pressed={isOn(part.value)}
          title={part.title}
          onClick={() => onPress(part.value)}
        >
          {part.icon}
          {part.label}
        </button>
      ))}
    </span>
  );
  if (parts.length <= perRow) return plate(parts, group);
  const rows = Array.from({ length: Math.ceil(parts.length / perRow) }, (_, index) =>
    parts.slice(index * perRow, (index + 1) * perRow),
  );
  const broken = rows.map((row) => plate(row, null));
  if (!joinWide)
    return (
      <span {...group} className="plate-rows">
        {broken}
      </span>
    );
  return (
    <span {...group} className="plate-place">
      <span
        className="segments is-plate plate-rows is-join"
        style={{ '--columns': parts.length } as CSSProperties}
      >
        {broken}
      </span>
    </span>
  );
}
