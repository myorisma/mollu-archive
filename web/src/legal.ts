/**
 * The edition of the terms of use and the privacy policy, one number for both. Raise it together
 * with the server's `mollu.auth.terms-version`: members on an older one agree again at their next
 * login. `legal.test.ts` checks that the two are the same, and the sign-up screen lets nobody
 * agree while the running server says another number.
 */
export const TERMS_VERSION = 1;
