import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THEME_DARK, THEME_STORAGE_KEY } from '../theme';
import { ThemeToggle } from './ThemeToggle';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
});

/** The one button, by the name of the mode a press brings. */
function toggle(name: '다크 모드' | '라이트 모드') {
  return screen.getByRole('button', { name });
}

/** The picture's path: the moon or the sun. */
function picture() {
  return screen.getByRole('button').querySelector('path')?.getAttribute('d');
}

describe('ThemeToggle', () => {
  it('is "다크 모드" in light, a plain button with no pressed state', () => {
    render(<ThemeToggle />);

    const button = toggle('다크 모드');
    expect(button.hasAttribute('aria-pressed')).toBe(false);
    expect(button.getAttribute('type')).toBe('button');
    // The picture says nothing: the text is the name.
    expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(button.textContent).toBe('다크 모드');
  });

  it('starts as "라이트 모드" when the page is already dark (index.html applied a stored dark)', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    render(<ThemeToggle />);

    expect(toggle('라이트 모드').hasAttribute('aria-pressed')).toBe(false);
  });

  it('turns the site dark and remembers it, then back to light and forgets it', () => {
    render(<ThemeToggle />);
    const moon = picture();

    fireEvent.click(toggle('다크 모드'));
    // The name and the picture turn to the way back.
    expect(picture()).not.toBe(moon);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(THEME_DARK);

    fireEvent.click(toggle('라이트 모드'));
    expect(toggle('다크 모드')).toBeTruthy();
    expect(picture()).toBe(moon);
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('still switches the page when storage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    render(<ThemeToggle />);

    fireEvent.click(toggle('다크 모드'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    fireEvent.click(toggle('라이트 모드'));
    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
  });
});
