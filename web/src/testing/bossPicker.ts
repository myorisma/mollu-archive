import { fireEvent, within } from '@testing-library/react';

/**
 * Picks [name] in the boss picker named "보스" (step 11e) inside [scope], as a person does: opens the
 * box and presses the row.
 */
export function pickBoss(scope: HTMLElement, name: string): void {
  fireEvent.click(within(scope).getByRole('combobox', { name: '보스' }));
  fireEvent.click(within(scope).getByRole('option', { name }));
}
