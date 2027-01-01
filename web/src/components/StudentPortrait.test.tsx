import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { portraitPicture, StudentPortrait, StudentPortraits } from './StudentPortrait';

afterEach(cleanup);

function renderOne(props: Parameters<typeof StudentPortrait>[0]) {
  const { container } = render(
    <StudentPortraits>
      <StudentPortrait {...props} />
    </StudentPortraits>,
  );
  const card = container.querySelector('li') as HTMLElement;
  return { card, picture: () => card.querySelector('.portrait-pic') as HTMLElement };
}

describe('portraitPicture', () => {
  it('takes the upper body, then the face icon, then the drawn shape (5.15)', () => {
    expect(portraitPicture('/a.webp', '/b.webp')).toBe('collection');
    expect(portraitPicture(null, '/b.webp')).toBe('face');
    expect(portraitPicture(null, null)).toBe('shape');
  });
});

describe('StudentPortrait', () => {
  it('is one link with [to], its band, sticker and caption inside; no link without it (68.4)', () => {
    const { container } = render(
      <MemoryRouter>
        <StudentPortraits>
          <StudentPortrait
            name="시험학생가"
            band="복각"
            sticker={<span className="pickup-new">New</span>}
            caption={<span className="birthday-date">1월 2일</span>}
            to="/students/91001"
          />
          <StudentPortrait name="시험학생나" />
        </StudentPortraits>
      </MemoryRouter>,
    );
    const [linked, plain] = container.querySelectorAll('li');
    const link = linked.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/students/91001');
    expect(linked.children).toHaveLength(1);
    expect(link.textContent).toBe('시험학생가1월 2일복각New');
    expect(plain.querySelector('a')).toBeNull();
  });

  it('shows the upper-body picture as decoration, with the name as text', () => {
    const { card, picture } = renderOne({
      name: '시험학생가',
      collectionUrl: '/images/students/collection/1.webp',
      imageUrl: '/images/students/icon/1.webp',
    });

    const image = card.querySelector('img');
    expect(image?.getAttribute('src')).toBe('/images/students/collection/1.webp');
    expect(image?.getAttribute('alt')).toBe('');
    expect(picture().className).toContain('is-collection');
    expect(card.textContent).toBe('시험학생가');
    expect(screen.getByRole('listitem').className).toBe('portrait portrait-normal');
  });

  it('wears a kind rim only when given one (101)', () => {
    renderOne({ name: '시험학생가', size: 'list', rim: 'fes' });
    expect(screen.getByRole('listitem').className).toBe('portrait portrait-list is-rim-fes');
    cleanup();
    renderOne({ name: '시험학생가', rim: null });
    expect(screen.getByRole('listitem').className).toBe('portrait portrait-normal');
  });

  it('falls back to the face icon when the upper body is missing or fails', () => {
    const { card, picture } = renderOne({
      name: '시험학생가',
      collectionUrl: '/images/students/collection/1.webp',
      imageUrl: '/images/students/icon/1.webp',
    });
    fireEvent.error(card.querySelector('img') as HTMLImageElement);

    expect(card.querySelector('img')?.getAttribute('src')).toBe('/images/students/icon/1.webp');
    expect(picture().className).toContain('is-face');
  });

  it('draws the head-and-shoulders shape with no picture at all, and keeps the name', () => {
    const { card, picture } = renderOne({
      name: '시험학생가',
      collectionUrl: null,
      imageUrl: '/images/students/icon/1.webp',
    });
    fireEvent.error(card.querySelector('img') as HTMLImageElement);

    expect(card.querySelector('img')).toBeNull();
    expect(picture().className).toContain('is-shape');
    expect(card.querySelector('.portrait-shape')?.getAttribute('aria-hidden')).toBe('true');
    expect(card.textContent).toBe('시험학생가');
  });

  it('reads "{이름}, {band}": the pickup band comes after the name', () => {
    const { card } = renderOne({ name: '시험학생가', band: '복각 한정', size: 'list' });

    expect([...card.children].map((child) => child.className)).toEqual([
      'portrait-cast',
      'portrait-name',
      'portrait-badge',
    ]);
    expect(card.querySelector('.portrait-badge')?.textContent).toBe('복각 한정');
    expect(card.textContent).toBe('시험학생가복각 한정');
    expect(card.className).toBe('portrait portrait-list');
  });

  it('draws no band without one', () => {
    const { card } = renderOne({ name: '시험학생가', size: 'list' });

    expect(card.querySelector('.portrait-badge')).toBeNull();
  });

  it('keeps a name without a costume on the first line alone', () => {
    const { card } = renderOne({ name: '시험학생가', size: 'list' });

    const name = card.querySelector('.portrait-name') as HTMLElement;
    expect(name.className).toBe('portrait-name');
    expect([...name.children].map((child) => child.className)).toEqual(['portrait-base']);
    expect(name.querySelector('.portrait-base')?.textContent).toBe('시험학생가');
    // A line cut with "…" still shows the whole name on hover (53).
    expect(name.getAttribute('title')).toBe('시험학생가');
  });

  it('puts a costume on the second line without brackets, and reads the whole name once', () => {
    const { card } = renderOne({ name: '주리(아르바이트)', band: '복각', size: 'list' });

    const name = card.querySelector('.portrait-name') as HTMLElement;
    expect(name.className).toBe('portrait-name has-costume');
    expect(name.getAttribute('title')).toBe('주리(아르바이트)');
    expect([...name.children].map((child) => child.className)).toEqual([
      'visually-hidden',
      'portrait-base',
      'portrait-costume',
    ]);
    // Drawn: "주리" over "아르바이트", both hidden from screen readers.
    const base = name.querySelector('.portrait-base') as HTMLElement;
    const costume = name.querySelector('.portrait-costume') as HTMLElement;
    expect(base.textContent).toBe('주리');
    expect(costume.textContent).toBe('아르바이트');
    expect(base.getAttribute('aria-hidden')).toBe('true');
    expect(costume.getAttribute('aria-hidden')).toBe('true');
    // Read: the whole name once, then the 복각 strip.
    expect(name.querySelector('.visually-hidden')?.textContent).toBe('주리(아르바이트)');
    expect(card.querySelector('.portrait-badge')?.textContent).toBe('복각');
  });

  it('splits only a trailing costume', () => {
    const { card } = renderOne({ name: '미사카 미코토', size: 'list' });

    expect(card.querySelector('.portrait-costume')).toBeNull();
    expect(card.querySelector('.portrait-base')?.textContent).toBe('미사카 미코토');
  });
});
