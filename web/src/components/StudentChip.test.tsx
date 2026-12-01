import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StudentChip } from './StudentChip';

afterEach(cleanup);

describe('StudentChip', () => {
  it('shows only the name when there is no image', () => {
    const { container } = render(
      <StudentChip student={{ name: '테스트학생01', imageUrl: null }} />,
    );

    expect(screen.getByText('테스트학생01')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('shows the image next to the name when there is one', () => {
    const { container } = render(
      <StudentChip student={{ name: '테스트학생02', imageUrl: '/images/students/2.webp' }} />,
    );

    expect(screen.getByText('테스트학생02')).toBeTruthy();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/images/students/2.webp');
  });

  it('falls back to the name when the image does not load', () => {
    const { container } = render(
      <StudentChip student={{ name: '테스트학생03', imageUrl: '/images/students/3.webp' }} />,
    );

    const image = container.querySelector('img');
    expect(image).not.toBeNull();
    if (image) fireEvent.error(image);

    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('테스트학생03')).toBeTruthy();
  });

  it('tries again when the image address changes after a failure', () => {
    const { container, rerender } = render(
      <StudentChip student={{ name: '테스트학생04', imageUrl: '/images/students/4.webp' }} />,
    );
    const image = container.querySelector('img');
    if (image) fireEvent.error(image);
    expect(container.querySelector('img')).toBeNull();

    rerender(
      <StudentChip student={{ name: '테스트학생04', imageUrl: '/images/students/4-new.webp' }} />,
    );

    expect(container.querySelector('img')?.getAttribute('src')).toBe('/images/students/4-new.webp');
  });

  it('keeps the variant in brackets after the name, and reads as the whole name', () => {
    const { container } = render(
      <StudentChip student={{ name: '호시노(수영복)', imageUrl: null }} />,
    );

    const name = container.querySelector('.student-name');
    expect(name?.classList.contains('is-split')).toBe(true);
    expect(container.querySelector('.student-name-line')?.textContent).toBe('호시노');
    expect(container.querySelector('.student-name-variant')?.textContent).toBe('(수영복)');
    expect(container.textContent).toBe('호시노(수영복)');
  });

  it('puts the 32px face in a hidden tile that carries the name bubble', () => {
    const { container } = render(
      <StudentChip
        student={{ name: '호시노(무장)', imageUrl: '/images/students/6.webp', formNo: 1 }}
        tacticRole="탱커"
      />,
    );

    const tile = container.querySelector('.face-tile');
    expect(tile?.getAttribute('aria-hidden')).toBe('true');
    expect(tile?.getAttribute('data-name')).toBe('호시노(무장) 폼 1 · 탱커');
    expect(tile?.hasAttribute('title')).toBe(false);
    expect(tile?.querySelector('.face-frame-32')).not.toBeNull();
    // The bubble is drawn from the attribute and adds no text.
    expect(tile?.textContent).toBe('1');
  });

  it('marks a name without a face, which the name view never hides', () => {
    const { container, rerender } = render(
      <StudentChip student={{ name: '테스트학생05', imageUrl: '/images/students/5.webp' }} />,
    );
    expect(container.querySelector('.student-name.is-fallback')).toBeNull();

    const image = container.querySelector('img');
    if (image) fireEvent.error(image);
    expect(container.querySelector('.student-name.is-fallback')).not.toBeNull();

    rerender(<StudentChip student={{ name: '테스트학생05', imageUrl: null }} />);
    expect(container.querySelector('.student-name.is-fallback')).not.toBeNull();
  });

  it('adds the tactic role and a badge at its end', () => {
    const { container } = render(
      <StudentChip
        student={{ name: '호시노(무장)', imageUrl: null }}
        tacticRole="탱커"
        badge={{ text: '조력', spoken: '조력자' }}
      />,
    );

    expect(container.querySelector('.student-name')?.textContent).toBe('호시노(무장) · 탱커');
    const badge = container.querySelector('.student-chip-badge');
    expect(badge?.textContent).toBe('조력');
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText(', 조력자').className).toBe('visually-hidden');
  });
});
