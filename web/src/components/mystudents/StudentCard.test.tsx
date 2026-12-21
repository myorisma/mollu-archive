import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Student } from '../../api';
import { StudentCard } from './StudentCard';

afterEach(cleanup);

function student(collectionUrl: string | null): Student {
  return {
    id: 91001,
    name: '시험학생가',
    role: 'striker',
    attackType: 'explosion',
    defenseType: 'light',
    tacticRole: null,
    releasedJp: true,
    releasedGlobal: true,
    imageUrl: '/images/students/icon/91001.webp',
    collectionUrl,
    formNo: null,
    hasUniqueItem: false,
    linkedStudentId: null,
    aliases: [],
    exTags: [],
    position: null,
    releasedOn: null,
    starGrade: null,
  };
}

function renderCard(collectionUrl: string | null) {
  const { container } = render(
    <ul>
      <StudentCard student={student(collectionUrl)} mine={undefined} onPress={() => {}} />
    </ul>,
  );
  const card = container.querySelector('li') as HTMLElement;
  return {
    image: () => card.querySelector('img'),
    picture: () => card.querySelector('.portrait-pic') as HTMLElement,
  };
}

describe('StudentCard', () => {
  it('shows the upper-body picture as the home and 미래시 do when it has one (direction.md 67.2)', () => {
    const { image, picture } = renderCard('/images/students/collection/91001.webp');

    expect(image()?.getAttribute('src')).toBe('/images/students/collection/91001.webp');
    expect(image()?.className).toBe('portrait-image');
    expect(image()?.getAttribute('loading')).toBe('lazy');
    expect(picture().className).toContain('is-collection');
  });

  it('shows the face icon without an upper-body picture', () => {
    const { image, picture } = renderCard(null);

    expect(image()?.getAttribute('src')).toBe('/images/students/icon/91001.webp');
    expect(image()?.className).toBe('portrait-face');
    expect(picture().className).toContain('is-face');
  });
});
