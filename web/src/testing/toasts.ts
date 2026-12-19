/** What the toasts' live region read last: the newest done toast (direction.md 65.4). */
export function doneToast(): string {
  return document.querySelector('.toast-live')?.textContent ?? '';
}
