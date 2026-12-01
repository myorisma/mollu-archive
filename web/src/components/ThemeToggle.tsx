import { useState } from 'react';
import { currentTheme, setTheme } from '../theme';

const MOON = 'M13.5 9.6A5.5 5.5 0 0 1 6.4 2.5a5.5 5.5 0 1 0 7.1 7.1Z';
/** A circle and eight short rays, strokes in the 16px box. */
const SUN =
  'M11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z M8 1v1.5 M8 13.5V15 M1 8h1.5 M13.5 8H15 ' +
  'M3.05 3.05l1.06 1.06 M11.89 11.89l1.06 1.06 M3.05 12.95l1.06-1.06 M11.89 4.11l1.06-1.06';

/**
 * The header's theme button (docs/design/direction.md 5.1): one button for the whole site. Its
 * name and picture are the mode a press brings, "다크 모드" with a moon in light and "라이트 모드"
 * with a sun in dark, so it has no `aria-pressed`: a pressed "라이트 모드" would read backwards. It
 * starts from the page as drawn, which index.html's script may already have turned dark.
 */
export function ThemeToggle() {
  const [dark, setDark] = useState(() => currentTheme() === 'dark');

  const toggle = () => {
    const next = !dark;
    setTheme(next ? 'dark' : 'light');
    setDark(next);
  };

  return (
    <button type="button" className="theme-toggle" onClick={toggle}>
      {/* An outline moon or sun. The name is the text, so the picture says nothing. */}
      <svg
        className="theme-toggle-icon"
        viewBox="0 0 16 16"
        width="16"
        height="16"
        aria-hidden="true"
        focusable="false"
      >
        <path
          d={dark ? SUN : MOON}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {/* Hidden on a phone, where the button is the picture alone (direction.md 5.1 "폰 헤더"):
          still its name. */}
      <span className="theme-toggle-label">{dark ? '라이트 모드' : '다크 모드'}</span>
    </button>
  );
}
