import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    <MemoryRouter>
      <ul>
        <StudentCard student={student(collectionUrl)} mine={undefined} onPress={() => {}} />
      </ul>
    </MemoryRouter>,
  );
  const card = container.querySelector('li') as HTMLElement;
  return {
    image: () => card.querySelector('img'),
    picture: () => card.querySelector('.portrait-pic') as HTMLElement,
  };
}

describe('StudentCard', () => {
  it('presses the picture and links the name to the student (68.4)', () => {
    const press = vi.fn();
    render(
      <MemoryRouter>
        <ul>
          <StudentCard
            student={{ ...student(null), name: '시험학생가(수영복)' }}
            mine={undefined}
            onPress={press}
          />
        </ul>
      </MemoryRouter>,
    );
    const link = screen.getByRole('link', { name: '시험학생가(수영복) 학생 정보' });
    expect(link.getAttribute('href')).toBe('/students/91001');
    const button = screen.getByRole('button', {
      name: '시험학생가(수영복), 미보유, 눌러서 보유로 추가',
    });
    expect(button.contains(link)).toBe(false);
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
    fireEvent.click(link);
    expect(press).toHaveBeenCalledTimes(1);
  });

  it('is one toggle with no link while picking (84.4)', () => {
    const { container } = render(
      <MemoryRouter>
        <ul>
          <StudentCard student={student(null)} mine={undefined} picked={false} onPress={() => {}} />
        </ul>
      </MemoryRouter>,
    );
    expect(container.querySelector('a')).toBeNull();
    expect(screen.getByRole('button', { name: '시험학생가, 미보유' })).toBeTruthy();
  });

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
