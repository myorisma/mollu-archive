import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SiteNotices } from './SiteNotices';

// The footer's name line (direction.md 5.6, 2026-12-13): the site's name first, as plain text.
afterEach(cleanup);

describe('SiteNotices', () => {
  it('opens with the name as plain text, not a link or a heading', () => {
    const { container } = render(<SiteNotices />);

    const first = container.firstElementChild as HTMLElement;
    expect(first.tagName).toBe('P');
    expect(first.textContent).toBe('몰루 아카이브');
    expect(first.classList.contains('footer-name')).toBe(true);
    expect(first.querySelector('a')).toBeNull();
    expect(screen.queryByRole('heading')).toBeNull();
  });

  it('keeps the three notice lines after the name, then the contact line', () => {
    const { container } = render(<SiteNotices />);

    expect([...container.querySelectorAll('p')].slice(1).map((line) => line.textContent)).toEqual([
      '몰루 아카이브는 <블루 아카이브>의 비공식 팬 사이트입니다. 넥슨 및 넥슨게임즈와 관련이 없고 상업적으로 운영하지 않습니다.',
      '게임 <블루 아카이브>의 게임 이미지와 콘텐츠에 대한 권리는 넥슨 및 넥슨게임즈에 있습니다.',
      '© 2026 Myorisma. All rights reserved.',
      '문의: molluarchive.app@gmail.com',
    ]);
    // The contact is a mail link, the only link of the notices (direction.md 5.6, spec 11.3).
    expect(screen.getByRole('link').getAttribute('href')).toBe('mailto:molluarchive.app@gmail.com');
  });
});
