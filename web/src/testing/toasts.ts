/** What the toasts' live region read last: the newest done toast (direction.md 65.4). */
export function doneToast(): string {
  return document.querySelector('.toast-live')?.textContent ?? '';
}

/** The sentences of the toasts on screen, top first (direction.md 65.4). */
export function toastTexts(): string[] {
  return [...document.querySelectorAll('.toast-text')].map((each) => each.textContent ?? '');
}
