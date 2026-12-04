import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

  it('reads "{이름}, 복각" for a rerun: the tag comes after the name', () => {
    const { card } = renderOne({ name: '시험학생가', rerun: true, size: 'list' });

    expect([...card.children].map((child) => child.className)).toEqual([
      'portrait-pic is-shape',
      'portrait-name',
      'portrait-badge',
    ]);
    expect(card.textContent).toBe('시험학생가복각');
    expect(card.className).toBe('portrait portrait-list');
  });
});
