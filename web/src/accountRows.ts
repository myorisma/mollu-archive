import { type RefObject, useLayoutEffect, useState } from 'react';
import type { Account } from './account';
import { storage } from './theme';

/*
 * Whether the member's plate in the open sidebar's foot took two rows on this device (direction.md
 * 31.1 "Account place, one height"): a long name puts 로그아웃 on a row of its own, so the next
 * visit keeps that height free while the account loads. Never the name, only the number of rows.
 * Nothing stored, or storage blocked, is the one-row height.
 */

/** The localStorage key: TWO_ROWS, or nothing. */
export const ACCOUNT_ROWS_STORAGE_KEY = 'mollu-archive.account-rows';
export const TWO_ROWS = '2';

function readTwoRows(): boolean {
  try {
    return storage()?.getItem(ACCOUNT_ROWS_STORAGE_KEY) === TWO_ROWS;
  } catch {
    return false;
  }
}

function storeTwoRows(two: boolean): void {
  try {
    if (two) storage()?.setItem(ACCOUNT_ROWS_STORAGE_KEY, TWO_ROWS);
    else storage()?.removeItem(ACCOUNT_ROWS_STORAGE_KEY);
  } catch {
    // Not remembered: the next visit starts at the one-row height.
  }
}

/**
 * Whether the account place keeps the two-row height. Until this page has its own answer it goes by
 * the key; then by the rows of [place]'s plate, which it stores, or by there being no member.
 * Only while [onScreen], the open sidebar beside the page: the drawer has another width, and the
 * rail and a hidden plate have no rows to count, so they neither read nor change the key. An
 * account that could not be asked (`failed`) says nothing about the name, so it leaves the key too.
 */
export function useTwoRowPlace(
  place: RefObject<HTMLElement | null>,
  account: Account,
  onScreen: boolean,
): boolean {
  // The rows this page counted, or null before that.
  const [counted, setCounted] = useState<boolean | null>(null);

  useLayoutEffect(() => {
    if (!onScreen) return;
    if (account.status === 'visitor') storeTwoRows(false);
    const plate = place.current?.querySelector<HTMLElement>('.frame-account');
    if (account.status !== 'member' || !plate) return;
    const name = plate.firstElementChild as HTMLElement;
    const logout = plate.lastElementChild as HTMLElement;
    const fonts = typeof document.fonts === 'object' ? document.fonts : null;
    const measure = () => {
      // A fallback font has other widths: the rows count once the fonts are in.
      if (plate.offsetHeight === 0 || fonts?.status === 'loading') return;
      // On one row the taller 로그아웃 starts above the name.
      storeTwoRows(logout.offsetTop > name.offsetTop);
      // Read back, so that blocked storage stays at the one-row height.
      setCounted(readTwoRows());
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(plate);
    fonts?.addEventListener('loadingdone', measure);
    return () => {
      observer?.disconnect();
      fonts?.removeEventListener('loadingdone', measure);
    };
  }, [place, account, onScreen]);

  if (!onScreen || account.status === 'visitor') return false;
  return (account.status === 'member' ? counted : null) ?? readTwoRows();
}
