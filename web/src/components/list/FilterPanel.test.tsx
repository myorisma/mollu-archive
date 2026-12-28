import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Icons } from '../../api';
import { EMPTY_FILTER, type ListFilter } from '../../tactic/listFilter';
import { TacticNames } from '../../tactic/names';
import { IconsGiven } from '../GameIcons';
import { ClearButton, FilterPanel, FoldedPanel } from './FilterPanel';

afterEach(cleanup);

function Panel({
  start,
  owner = false,
  loading = false,
}: {
  start: ListFilter;
  owner?: boolean;
  loading?: boolean;
}) {
  const [filter, setFilter] = useState(start);
  const [open, setOpen] = useState(false);
  return (
    <FilterPanel
      filter={filter}
      data={{ bosses: [], students: [], names: new TacticNames([], []) }}
      change={setFilter}
      detail={{ open, setOpen }}
      liked={owner}
      visibility={owner}
      loading={loading}
    />
  );
}

const picked: ListFilter = { ...EMPTY_FILTER, minParties: 2 };

describe('FilterPanel', () => {
  it('has a hidden level-2 heading "택틱 조건" that names the panel', () => {
    render(<Panel start={EMPTY_FILTER} />);
    expect(screen.getByRole('heading', { level: 2, name: '택틱 조건' })).toBeTruthy();
    expect(screen.getByRole('region', { name: '택틱 조건' })).toBeTruthy();
  });

  it('on the phone the heading stands before the closed fold, once', () => {
    const { container } = render(
      <FoldedPanel
        filter={EMPTY_FILTER}
        data={{ bosses: [], students: [], names: new TacticNames([], []) }}
        change={() => {}}
        detail={{ open: false, setOpen: () => {} }}
      />,
      { wrapper: MemoryRouter },
    );
    const headings = container.querySelectorAll('h2');
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe('택틱 조건');
    expect(headings[0].closest('details')).toBeNull();
    expect(
      container.querySelector('details')?.querySelector('section')?.getAttribute('aria-labelledby'),
    ).toBe(headings[0].id);
  });

  it("draws the closed fold's difficulty chip in English, heard with the Korean after (100)", () => {
    const { container } = render(
      <FoldedPanel
        filter={{ ...EMPTY_FILTER, difficulty: 'hard' }}
        data={{ bosses: [], students: [], names: new TacticNames([], []) }}
        change={() => {}}
        detail={{ open: false, setOpen: () => {} }}
      />,
      { wrapper: MemoryRouter },
    );
    const pill = container.querySelector('.filter-summary .cond');
    const english = pill?.querySelector('[lang="en"]');
    expect([english?.textContent, english?.getAttribute('aria-hidden')]).toEqual(['HARD', null]);
    expect(pill?.textContent).toBe('HARD하드×');
    expect(screen.getByRole('button', { name: '하드 빼기' })).toBeTruthy();
  });

  it('says the bosses are loading in the box, not "전체", while they load (51.4)', () => {
    render(<Panel start={EMPTY_FILTER} loading />);
    const box = screen.getByRole('combobox', { name: '보스' });
    expect(box.textContent).toContain('불러오는 중');
    expect(box.getAttribute('aria-disabled')).toBe('true');
  });

  it('lays the game pattern over 상세 조건 and the pickers, as on every ig-sub (51.2c, 5.2)', () => {
    const icons = {
      terrain: {},
      type: {},
      button: { subPattern: '/images/ui/button/sub.png', okPattern: null, finalPattern: null },
    } as Icons;
    render(
      <IconsGiven icons={icons}>
        <Panel start={EMPTY_FILTER} />
      </IconsGiven>,
    );
    for (const name of [/^상세 조건/, '포함 학생 선택', '제외 학생 선택', '조력자 선택']) {
      const button = screen.getByRole('button', { name, hidden: true });
      expect(button.classList.contains('has-art'), String(name)).toBe(true);
      expect(button.style.getPropertyValue('--icon')).toBe('url("/images/ui/button/sub.png")');
    }
  });

  it('says that 포함 학생 counts an assist and that 조력자 is the assist only', () => {
    render(<Panel start={EMPTY_FILTER} />);
    const note = (name: string) => {
      const id = screen
        .getByRole('button', { name, hidden: true })
        .getAttribute('aria-describedby');
      return document.getElementById(id ?? '')?.textContent;
    };
    expect(note('포함 학생 선택')).toBe('모두 들어 있는 택틱(조력자 포함)입니다. 최대 10명');
    expect(note('조력자 선택')).toBe('이 학생을 조력자로 쓴 택틱만 찾습니다.');
  });

  it('has no reset while nothing is picked', () => {
    render(<Panel start={EMPTY_FILTER} />);
    expect(screen.queryByRole('button', { name: '조건 초기화' })).toBeNull();
  });

  it('draws the reset in the detail row once a condition is picked', () => {
    const { container } = render(<Panel start={picked} />);
    const reset = screen.getByRole('button', { name: '조건 초기화' });
    expect(reset.textContent).toBe('초기화');
    expect(container.querySelector('.filter-detail-bar')?.contains(reset)).toBe(true);
  });

  it('a press clears the conditions and focuses 상세 조건', () => {
    render(<Panel start={picked} />);
    fireEvent.click(screen.getByRole('button', { name: '조건 초기화' }));
    expect(screen.queryByRole('button', { name: '조건 초기화' })).toBeNull();
    const toggle = screen.getByRole('button', { name: /^상세 조건/ });
    expect(toggle.textContent).toBe('상세 조건');
    expect(document.activeElement).toBe(toggle);
  });

  // direction.md 40.1b: the two dropdowns stand together, in the Tab order too.
  it('puts 난이도 right after 보스', () => {
    const { container } = render(<Panel start={EMPTY_FILTER} />);
    const fields = [...container.querySelectorAll('.filter-row > *')];
    expect(
      fields.slice(0, 5).map((field) => field.firstElementChild?.firstChild?.textContent),
    ).toEqual(['보스', '난이도', '콘텐츠', '지형', '방어 타입']);
  });

  // direction.md 51.2c: every toggle row, words or icons, is the joined toggle plate, and the filter
  // actions are ig-sub; the empty-result reset is the quiet danger text action.
  it('puts every toggle row on the joined plate and the actions on ig-sub', () => {
    const { container } = render(<Panel start={EMPTY_FILTER} owner />);
    const row = (name: string) =>
      screen
        .getByText(name, { selector: '.filter-label' })
        .parentElement?.querySelector('.segments');
    for (const name of ['콘텐츠', '지형', '방어 타입', '공개 범위', '좋아요']) {
      expect(row(name)?.classList.contains('is-plate'), name).toBe(true);
    }
    // With 등급 기준 in the detail rows, and no word track left.
    expect(container.querySelectorAll('.segments.is-plate')).toHaveLength(6);
    expect(container.querySelector('.is-words')).toBeNull();
    // The radio row has the toggle groups' equal columns under 40rem too.
    const grade = screen.getByRole('radiogroup', { name: '등급 기준', hidden: true });
    expect(grade.classList.contains('toggle-segments')).toBe(true);
    expect(grade.style.getPropertyValue('--columns')).toBe(String(grade.children.length));
    expect(screen.getByRole('button', { name: /^상세 조건/ }).className).toBe(
      'ig-sub is-filter filter-detail-toggle',
    );
    for (const name of ['포함 학생 선택', '제외 학생 선택', '조력자 선택']) {
      expect(screen.getByRole('button', { name, hidden: true }).className, name).toBe(
        'ig-sub is-filter',
      );
    }
    expect(container.querySelector('.tool-button')).toBeNull();
  });

  it('draws the empty-result reset as the quiet danger text action', () => {
    render(<ClearButton filter={EMPTY_FILTER} change={() => {}} />);
    expect(screen.getByRole('button', { name: '조건 초기화' }).className).toBe(
      'text-action text-action-danger',
    );
  });
});
