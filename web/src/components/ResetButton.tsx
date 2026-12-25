/**
 * A list filter's "초기화" (direction.md 49.2, rules.md §9): the quiet text button with the reset
 * mark before the word, the same on the tactic and student lists. [label] is the accessible name
 * when the word alone is too short ("조건 초기화"); it starts with the visible word's meaning
 * (WCAG 2.5.3).
 */
export function ResetButton({ label, onReset }: { label?: string; onReset: () => void }) {
  return (
    <button type="button" className="filter-reset" aria-label={label} onClick={onReset}>
      <span className="filter-reset-icon" aria-hidden="true" />
      초기화
    </button>
  );
}
