import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EMPTY_FILTER, type ListFilter } from '../../tactic/listFilter';
import { TacticNames } from '../../tactic/names';
import { FilterPanel, FoldedPanel } from './FilterPanel';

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
    );
    const headings = container.querySelectorAll('h2');
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toBe('택틱 조건');
    expect(headings[0].closest('details')).toBeNull();
    expect(
      container.querySelector('details')?.querySelector('section')?.getAttribute('aria-labelledby'),
    ).toBe(headings[0].id);
  });

  it('says the bosses are loading in the box, not "전체", while they load (51.4)', () => {
    render(<Panel start={EMPTY_FILTER} loading />);
    const box = screen.getByRole('combobox', { name: '보스' });
    expect(box.textContent).toContain('불러오는 중');
    expect(box.getAttribute('aria-disabled')).toBe('true');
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

  // direction.md 51.2: the word-only toggles take the field look; the 지형 and 방어 타입 icon toggles keep
  // theirs (51.0).
  it('marks the word-only toggle rows, not the icon ones', () => {
    const { container } = render(<Panel start={EMPTY_FILTER} owner />);
    const row = (name: string) =>
      screen
        .getByText(name, { selector: '.filter-label' })
        .parentElement?.querySelector('.segments');
    for (const name of ['콘텐츠', '공개 범위', '좋아요']) {
      expect(row(name)?.classList.contains('is-words'), name).toBe(true);
    }
    for (const name of ['지형', '방어 타입']) {
      expect(row(name)?.classList.contains('is-words'), name).toBe(false);
    }
    // With 등급 기준 in the detail rows.
    expect(container.querySelectorAll('.segments.is-words')).toHaveLength(4);
  });
});
