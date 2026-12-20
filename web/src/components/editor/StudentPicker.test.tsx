import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Student } from '../../api';
import type { NamedStudent } from '../../tactic/names';
import { type PickChoice, SEARCH_HINT, StudentPicker } from './StudentPicker';

afterEach(cleanup);

function student(id: number, name: string, aliases: string[] = []): Student {
  return {
    aliases,
    id,
    name,
    attackType: 'explosion',
    defenseType: 'light',
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    imageUrl: null,
    exTags: [],
    hasUniqueItem: false,
  };
}

const toNamed = (each: Student): NamedStudent => ({
  id: each.id,
  name: each.name,
  role: null,
  formNo: null,
  label: each.name,
  imageUrl: null,
  attackType: each.attackType,
  tacticRole: null,
  hasUniqueItem: each.hasUniqueItem,
});

const STUDENTS = [
  student(1, '시로코'),
  student(2, '시로코(수영복)'),
  student(3, '히나'),
  student(4, '하나코'),
  student(5, '아코'),
];

/** The list with a student that has an alias. */
const WITH_ALIAS: PickChoice[] = [...STUDENTS, student(6, '호시노(수영복)', ['수시노'])].map(
  (each) => ({ student: each }),
);

const box = () => screen.getByRole('combobox', { name: '이름으로 찾기' });
const type = (text: string) => fireEvent.change(box(), { target: { value: text } });
const options = () => screen.queryAllByRole('option');
const optionNames = () => options().map((each) => each.textContent);
const status = () => document.querySelector('.picker-status')?.textContent;
const activeOption = () => {
  const id = box().getAttribute('aria-activedescendant');
  return id ? document.getElementById(id) : null;
};

function single(
  onPick = vi.fn(),
  choices: PickChoice[] = STUDENTS.map((each) => ({ student: each })),
) {
  render(
    <StudentPicker
      title="파티1 스트라이커 고르기"
      choices={choices}
      toNamed={toNamed}
      onPick={onPick}
      onClose={() => {}}
    />,
  );
  return onPick;
}

/** A list picker that keeps its own picks, as FilterPanel does. */
function Many({ limit = 10 }: { limit?: number }) {
  const [picked, setPicked] = useState<number[]>([]);
  return (
    <StudentPicker
      title="포함 학생 선택"
      choices={STUDENTS.map((each) => ({
        student: each,
        pressed: picked.includes(each.id),
        off:
          !picked.includes(each.id) && picked.length >= limit
            ? `${limit}명까지 고를 수 있습니다.`
            : undefined,
      }))}
      toNamed={toNamed}
      onPick={(each) =>
        setPicked((now) =>
          now.includes(each.id) ? now.filter((id) => id !== each.id) : [...now, each.id],
        )
      }
      onClose={() => {}}
      done="선택 완료"
      many
    />
  );
}

/** A button that opens the picker and names itself as the one to go back to, as PartySetup does. */
function Opened() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)}>
        자리 고르기
      </button>
      {open && (
        <StudentPicker
          title="파티1 스트라이커 고르기"
          choices={STUDENTS.map((each) => ({ student: each }))}
          toNamed={toNamed}
          onPick={() => setOpen(false)}
          onClose={() => setOpen(false)}
          returnFocus={button}
        />
      )}
    </>
  );
}

describe('StudentPicker', () => {
  it('lists no one before a name is typed, only the hint', () => {
    single();
    expect(options()).toHaveLength(0);
    expect(status()).toBe(SEARCH_HINT);
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().getAttribute('aria-activedescendant')).toBeNull();
    expect(document.querySelector('.picker-status')?.getAttribute('aria-live')).toBe('polite');
  });

  it('is a combobox over a listbox', () => {
    single();
    type('시로');
    const list = screen.getByRole('listbox');
    expect(box().getAttribute('aria-controls')).toBe(list.id);
    expect(box().getAttribute('aria-autocomplete')).toBe('list');
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(list.getAttribute('aria-multiselectable')).toBeNull();
  });

  it('shows the matching students as rows, with how many', () => {
    single();
    type('ㅅㄹㅋ');
    expect(optionNames()).toEqual(['시로코선택', '시로코(수영복)선택']);
    expect(status()).toBe('2명');
  });

  it('finds a student by an alias and says which one in the row and its name', () => {
    single(vi.fn(), WITH_ALIAS);
    type('수시');
    expect(optionNames()).toEqual(['호시노(수영복)별칭 수시노선택']);
    // Named by its own words, not an aria-label. jsdom runs the boxes together;
    // Chromium's own name, with its space, is checked by e2e/editor-wrap.spec.ts.
    expect(options()[0].hasAttribute('aria-label')).toBe(false);
    expect(screen.getByRole('option', { name: /^호시노\(수영복\) ?별칭 수시노$/ })).toBeTruthy();
    expect(document.querySelector('.picker-row-alias')?.textContent).toBe('별칭 수시노');
    expect(document.querySelector('.picker-row')?.classList.contains('has-alias')).toBe(true);
  });

  it('shows no alias on a row the name found', () => {
    single(vi.fn(), WITH_ALIAS);
    type('수영복 호시');
    expect(optionNames()).toEqual(['호시노(수영복)선택']);
    expect(screen.getByRole('option', { name: '호시노(수영복)' })).toBeTruthy();
    expect(document.querySelector('.picker-row-alias')).toBeNull();
  });

  it('names the aliases in the hint', () => {
    expect(SEARCH_HINT).toBe('이름, 별칭, 초성으로 찾습니다. 예: 시로코, 수시노, ㅅㄹㅋ');
  });

  it('keeps the state pill out of the row name', () => {
    single();
    type('히나');
    expect(screen.getByRole('option', { name: '히나' })).toBeTruthy();
  });

  it('says so when no one matches', () => {
    single();
    type(' 미카 ');
    expect(options()).toHaveLength(0);
    expect(status()).toBe('‘미카’에 맞는 학생이 없습니다.');
    expect(box().getAttribute('aria-expanded')).toBe('false');
  });

  it('draws only 20 and asks to narrow when more match', () => {
    const many = Array.from({ length: 51 }, (_, at) => ({
      student: student(100 + at, `학생${String(at).padStart(2, '0')}(수영복)`),
    }));
    single(vi.fn(), many);
    type('수영복');
    expect(options()).toHaveLength(20);
    expect(status()).toBe('51명 가운데 20명만 보여 줍니다. 검색어를 더 입력해 좁혀 보세요.');
  });

  it('makes the first row active and moves with the arrows, stopping at the ends', () => {
    single();
    type('ㅎ');
    expect(optionNames()).toEqual(['하나코선택', '히나선택']);
    expect(activeOption()?.textContent).toBe('하나코선택');
    fireEvent.keyDown(box(), { key: 'ArrowUp' });
    expect(activeOption()?.textContent).toBe('하나코선택');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(activeOption()?.textContent).toBe('히나선택');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(activeOption()?.textContent).toBe('히나선택');
    expect(activeOption()?.classList.contains('is-active')).toBe(true);
  });

  it('goes back to the first row when the query changes', () => {
    single();
    type('ㅎ');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    type('ㅎㄴ');
    expect(activeOption()?.textContent).toBe('하나코선택');
  });

  it('presses the active row on Enter', () => {
    const onPick = single();
    type('ㅎ');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onPick).toHaveBeenCalledWith(STUDENTS[2]);
  });

  it('leaves the keys to the input method while a syllable is being composed', () => {
    const onPick = single();
    type('ㅎ');
    // The Enter (and an arrow) that ends a Hangul syllable reach the box while it is composed.
    fireEvent.keyDown(box(), { key: 'ArrowDown', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    fireEvent.keyDown(box(), { key: 'Enter', keyCode: 229 });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('presses a row on a click', () => {
    const onPick = single();
    type('아코');
    fireEvent.click(screen.getByRole('option', { name: '아코' }));
    expect(onPick).toHaveBeenCalledWith(STUDENTS[4]);
  });

  it('shows an off row with its reason in its name, and does not pick it', () => {
    const onPick = single(vi.fn(), [
      { student: STUDENTS[0], off: '제외 학생에 있습니다.' },
      { student: STUDENTS[1] },
    ]);
    type('시로코');
    const off = screen.getByRole('option', { name: /^시로코 ?제외 학생에 있습니다\.$/ });
    expect(off.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(off);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onPick).not.toHaveBeenCalled();
  });

  it('lets the arrows rest on an off row (no skipping), where Enter does nothing', () => {
    // The party place: 시로코 is in this party, 시로코(수영복) in party 2, 하나코 may be picked.
    const onPick = single(vi.fn(), [
      { student: STUDENTS[0], off: '이 파티에 있습니다.' },
      { student: STUDENTS[1], off: '파티2에 있습니다.' },
      { student: STUDENTS[3] },
    ]);
    type('코');
    expect(optionNames()).toEqual([
      '시로코이 파티에 있습니다.',
      '시로코(수영복)파티2에 있습니다.',
      '하나코선택',
    ]);
    expect(activeOption()?.getAttribute('aria-disabled')).toBe('true');
    fireEvent.keyDown(box(), { key: 'Enter' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(activeOption()?.textContent).toBe('시로코(수영복)파티2에 있습니다.');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onPick).not.toHaveBeenCalled();
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onPick).toHaveBeenCalledExactlyOnceWith(STUDENTS[3]);
  });

  it('closes at the small white 닫기 when nothing is picked (direction.md 5.2)', () => {
    single();
    expect(screen.getByRole('button', { name: '닫기' }).className).toBe('ig-sub is-small');
  });

  it('keeps the query and the window in a list picker, and shows the picked ones', () => {
    render(<Many />);
    expect(screen.queryByText('선택한 학생')).toBeNull();
    type('시로');
    expect(screen.getByRole('listbox').getAttribute('aria-multiselectable')).toBe('true');
    expect(optionNames()).toEqual(['시로코편성', '시로코(수영복)편성']);
    fireEvent.keyDown(box(), { key: 'Enter' });
    const first = screen.getByRole('option', { name: '시로코' });
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(first.textContent).toBe('시로코✓ 선택됨');
    expect((box() as HTMLInputElement).value).toBe('시로');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    const picked = within(screen.getByRole('list', { name: '선택한 학생' }));
    expect(picked.getAllByRole('button').map((each) => each.getAttribute('aria-label'))).toEqual([
      '시로코 빼기',
      '시로코(수영복) 빼기',
    ]);
    const out = picked.getByRole('button', { name: '시로코 빼기' });
    out.focus();
    fireEvent.click(out);
    expect(document.activeElement).toBe(box());
    expect(screen.getByRole('option', { name: '시로코' }).getAttribute('aria-selected')).toBe(
      'false',
    );
    expect(screen.getByRole('button', { name: '선택 완료' }).className).toBe('ig-final is-small');
  });

  it('is the search kind of ig-field: 지우기 empties the query and keeps the focus (51.2a)', () => {
    single();
    expect(box().previousElementSibling?.getAttribute('aria-hidden')).toBe('true');
    expect(box().parentElement?.className).toBe('ig-field picker-search-input');
    type('시로');
    fireEvent.click(screen.getByRole('button', { name: '지우기' }));
    expect((box() as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(box());
    expect(options()).toHaveLength(0);
  });

  it('turns the rest off at the limit', () => {
    render(<Many limit={1} />);
    type('시로');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(
      screen
        .getByRole('option', { name: /^시로코\(수영복\) ?1명까지 고를 수 있습니다\.$/ })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('says the assist picker pick with its own word', () => {
    render(
      <StudentPicker
        title="조력자 선택"
        choices={[{ student: STUDENTS[2], pressed: true }]}
        toNamed={toNamed}
        onPick={() => {}}
        onClose={() => {}}
        done="선택 완료"
        pickedWord="조력자"
      />,
    );
    expect(screen.queryByText('선택한 학생')).toBeNull();
    type('히나');
    expect(optionNames()).toEqual(['히나✓ 조력자']);
  });

  // WebKit does not focus a clicked button: the focus is on the body when the window opens, and Esc
  // would leave it there.
  it('gives the focus back to the button that opened it on Esc', () => {
    render(<Opened />);
    const opener = screen.getByRole('button', { name: '자리 고르기' });
    fireEvent.click(opener);
    expect(document.activeElement).toBe(box());
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps the place of a face the student has none of, so the names line up', () => {
    single();
    type('시로코');
    for (const row of options()) {
      expect(row.querySelector('img')).toBeNull();
      expect(row.querySelector('.picker-row-face.is-empty')).not.toBeNull();
    }
  });
});
