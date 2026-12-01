/**
 * A full page load, past the router (App.tsx): it also brings the cookies the server set for the
 * new state, as after signing up.
 */
export function goTo(path: string): void {
  window.location.assign(path);
}

/**
 * A path without a slash at the end: "/me/" is "/me", the screen the router matches for it. App
 * tidies the router's path with it for the account menu, so the menu and the screen agree.
 */
export function tidyPath(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
}
