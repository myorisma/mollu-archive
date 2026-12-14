/**
 * Moves the focus to the first field of [form] that says it is wrong (`aria-invalid`), in reading
 * order, skipping a choice that cannot be picked: a form's submit stays on, and a press that cannot
 * go on goes there instead (direction.md 51.4).
 */
export function focusMissing(form: HTMLElement | null): void {
  form?.querySelector<HTMLElement>('[aria-invalid="true"]:not([aria-disabled="true"])')?.focus();
}
