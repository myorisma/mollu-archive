import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { StudentFace, useFace } from './StudentFace';

afterEach(cleanup);

function Face({ url }: { url: string | null }) {
  const face = useFace(url);
  return (
    <span data-missing={face.src === null}>
      <StudentFace face={face} size={40} className="student-face" />
    </span>
  );
}

describe('StudentFace', () => {
  it('draws the image at its size, as decoration', () => {
    const { container } = render(<Face url="/images/a.webp" />);

    const image = container.querySelector('img');
    expect(image?.getAttribute('src')).toBe('/images/a.webp');
    expect(image?.getAttribute('alt')).toBe('');
    expect(image?.getAttribute('width')).toBe('40');
    expect(container.querySelector('span')?.dataset.missing).toBe('false');
  });

  it('draws nothing without an image', () => {
    const { container } = render(<Face url={null} />);

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('span')?.dataset.missing).toBe('true');
  });

  it('goes when the image fails, and tells the caller', () => {
    const { container } = render(<Face url="/images/a.webp" />);
    const image = container.querySelector('img');
    if (image) fireEvent.error(image);

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('span')?.dataset.missing).toBe('true');
  });

  it('tries a new address again', () => {
    const { container, rerender } = render(<Face url="/images/a.webp" />);
    const image = container.querySelector('img');
    if (image) fireEvent.error(image);

    rerender(<Face url="/images/b.webp" />);

    expect(container.querySelector('img')?.getAttribute('src')).toBe('/images/b.webp');
  });
});
