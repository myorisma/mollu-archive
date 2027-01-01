import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { TacticDocument } from '../../api';
import { TacticNames } from '../../tactic/names';
import { EXAMPLE, GIMMICKS, NAMES, readFixture, STUDENTS } from '../../testing/tacticFixtures';
import { type PressedCards, pressCard, TacticView } from './TacticView';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** The view with its state where the read screen keeps it. */
function View({ document, names = NAMES }: { document: TacticDocument; names?: TacticNames }) {
  const [party, setParty] = useState(0);
  const [pressed, setPressed] = useState<PressedCards>(new Map());
  // The 편성 card names link to the students (68.4): a router around it.
  return (
    <MemoryRouter>
      <TacticView
        document={document}
        names={names}
        party={party}
        onPartyChange={setParty}
        pressed={pressed}
        onPress={(index, stepId) => setPressed((now) => pressCard(now, index, stepId))}
      />
    </MemoryRouter>
  );
}

const card = (name: string) => screen.getByRole('button', { name });

/**
 * The text a screen reader reads in [element], roughly: what is hidden from it left out, and a
 * picture by its name.
 */
function heard(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  for (const picture of copy.querySelectorAll('[role="img"][aria-label]')) {
    picture.textContent = picture.getAttribute('aria-label');
  }
  return copy.textContent ?? '';
}
const pressedCards = () =>
  screen
    .queryAllByRole('button', { pressed: true })
    .filter((button) => button.classList.contains('card-toggle'))
    .map((button) => button.closest('li')?.id);

describe('TacticView', () => {
  it('draws the example: three cards, the divider and the memo, not the variant', () => {
    const { container } = render(<View document={EXAMPLE} />);

    const cards = [...container.querySelectorAll('.card-toggle')];
    expect(cards.map((button) => button.closest('li')?.id)).toEqual([
      'card-s1',
      'card-s2',
      'card-s4',
    ]);
    expect(container.querySelector('.step-divider')?.textContent).toBe('2페이즈');
    expect(screen.getByText('치명타가 안 뜨면 다시 시작').className).toBe('step-memo');
    // The example stores a variant on a skill block: kept in the document, never drawn
    // (direction.md 4.2 "스킬 이름(변형)").
    expect(
      EXAMPLE.parties[0].steps.some((step) => JSON.stringify(step).includes('변형 이름')),
    ).toBe(true);
    expect(container.textContent).not.toContain('변형 이름');
    expect(container.querySelector('.block-variant')).toBeNull();
  });

  it('names each card by its timing, holding the letters its band shows', () => {
    const { container } = render(<View document={EXAMPLE} />);

    expect(card('코스트 6.5')).toBeTruthy();
    expect(card('남은 시간 3분 30초, 03:30.000')).toBeTruthy();
    expect(card('시점 없음')).toBeTruthy();
    for (const button of container.querySelectorAll('.card-toggle')) {
      const value = button.querySelector('.timing-value');
      const shown = value?.textContent ?? '';
      expect(button.textContent).toContain(shown);
      // The whole timing as the tooltip, for the open card that cuts it (PR 127 review).
      if (value) expect(value.getAttribute('title')).toBe(shown);
    }
    // A card with no timing gets the empty band, still a button.
    expect(card('시점 없음').querySelector('.timing-band.is-empty')).not.toBeNull();
  });

  it('says whom each skill targets, with the kind for a gimmick and a written-in one', () => {
    const { container } = render(<View document={EXAMPLE} />);

    const spoken = [...container.querySelectorAll('.target-spoken')].map(
      (text) => text.textContent,
    );
    expect(spoken).toEqual([
      ', 대상 시험학생일',
      ', 대상 보스',
      ', 대상 시험 부위, 기믹',
      ', 대상 좌 컨트롤러, 직접 입력',
    ]);
    // The drawn target is hidden from screen readers; the text above says it.
    for (const target of container.querySelectorAll('.block-target')) {
      expect(target.querySelector('.target-chevron')?.getAttribute('aria-hidden')).toBe('true');
      expect(target.querySelector('.target-drawn')?.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('reads a skill block as its kind and its student, and a written-in block as such', () => {
    const { container } = render(<View document={EXAMPLE} />);

    // No letters say the kind (direction.md 4.2): the hidden text does.
    const first = container.querySelector('.block-ex');
    expect(first?.querySelector('.block-tag')).toBeNull();
    expect(first?.querySelector('.block-spoken')?.textContent).toBe('EX 시험학생이(수영복)');
    expect(first?.querySelector('.student-figure')?.getAttribute('aria-hidden')).toBe('true');
    const custom = container.querySelector('.block-custom');
    expect(custom?.textContent).toBe('직접 입력, 목록에 없는 기믹');
  });

  it('names a switched-off gimmick, tags one the player does, and stands in for an unknown one', () => {
    const document: TacticDocument = {
      schemaVersion: 2,
      parties: [
        {
          members: [],
          startSkills: [],
          steps: [
            {
              kind: 'card',
              id: 's1',
              timing: { type: 'none' },
              blocks: [
                { type: 'gimmick', id: 'b1', gimmickId: 32 },
                { type: 'gimmick', id: 'b2', gimmickId: 99 },
                { type: 'gimmick', id: 'b3', gimmickId: 31 },
              ],
            },
          ],
        },
      ],
    };
    const { container } = render(<View document={document} />);

    const blocks = [...container.querySelectorAll('.block-gimmick')];
    expect(blocks.map((block) => block.textContent)).toEqual([
      '플레이어 조작, 시험 부위',
      '알 수 없는 기믹',
      '시험 공용 블록',
    ]);
    // The hand in place of the tag "조작", hidden: the words before it say it.
    expect(blocks[0].querySelector('.block-tag')).toBeNull();
    expect(blocks[0].querySelector('.player-hand')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText('학생이 없습니다.')).toBeTruthy();
  });

  it('shows the members by slot with the borrowed one marked, the start skills and health', () => {
    const { container } = render(<View document={EXAMPLE} />);

    // Formation cards, not pressed: no button in the party line.
    const strikers = screen.getByRole('list', { name: '스트라이커' });
    expect(within(strikers).getAllByRole('listitem').map(heard)).toEqual([
      '시험학생일, 5성, 전무 3성',
    ]);
    expect(within(strikers).queryByRole('button')).toBeNull();
    const specials = screen.getByRole('list', { name: '스페셜' });
    // The borrowed one's "A" badge is a picture named 조력자; the variant goes without brackets.
    expect(within(specials).getByRole('img', { name: '조력자' })).toBeTruthy();
    expect(heard(within(specials).getByRole('listitem'))).toBe('조력자시험학생이수영복');
    expect(specials.querySelector('.fcard-variant')?.textContent).toBe('수영복');
    // The attack type colors the card; the start order glows on it.
    const cards = [...container.querySelectorAll('.fboard .fcard')];
    expect(cards.map((each) => [each.getAttribute('data-type'), each.className])).toEqual([
      ['explosion', 'fcard is-hand'],
      ['mystic', 'fcard is-hand'],
    ]);

    // The "시작 스킬 순서" row: the order, then the empty places.
    const row = screen.getByRole('list', { name: '시작 스킬 순서 · 2/5' });
    expect(within(row).getAllByRole('listitem').map(heard)).toEqual([
      '1번 시험학생일',
      '2번 시험학생이(수영복)',
      '시작 스킬 빈 자리',
      '시작 스킬 빈 자리',
      '시작 스킬 빈 자리',
    ]);
    expect(row.querySelector('[draggable], button')).toBeNull();
    // Each empty place's "EMPTY" drops to the middle of its box (direction.md 3.4).
    expect(
      [...row.querySelectorAll('.skill-empty-box > .num')].map((each) => each.textContent),
    ).toEqual(['EMPTY', 'EMPTY', 'EMPTY']);
    expect(screen.getByText(/^시작 체력/).textContent).toBe('시작 체력 111줄/1000만');
  });

  it('gives every unstyled list its list role, for WebKit', () => {
    const { container } = render(<View document={EXAMPLE} />);

    const lists = [...container.querySelectorAll('ol, ul')];
    expect(lists.length).toBeGreaterThan(3);
    for (const list of lists) expect(list.getAttribute('role')).toBe('list');
  });

  it('adds the tactic role to two students of one name, seen and said', () => {
    const { container } = render(<View document={readFixture('read-two-parties')} />);

    const block = container.querySelector('.block-basic');
    expect(block?.querySelector('.block-spoken')?.textContent).toBe(
      '기본 스킬 시험호시노(무장) · 탱커',
    );
    expect(block?.querySelector('.target-spoken')?.textContent).toBe(
      ', 대상 시험호시노(무장) · 딜러',
    );
    // No names under faces (direction.md 29.5): the role is in a face's name bubble, and in the
    // name that stands for a missing face.
    expect(block?.querySelector('.student-name:not(.is-fallback)')).toBeNull();
    const seen = [...(block?.querySelectorAll('.face-tile, .student-name.is-fallback') ?? [])].map(
      (each) => each.getAttribute('data-name') ?? each.textContent,
    );
    expect(seen).toEqual(['시험호시노(무장) · 탱커', '시험호시노(무장) · 딜러']);
  });

  it('shows "파티가 없습니다." without tabs for a document with no party', () => {
    render(<View document={{ schemaVersion: 2, parties: [] }} />);

    expect(screen.getByText('파티가 없습니다.')).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
  });
});

describe('the parties', () => {
  it('show the chosen one and hide the others, named by place when they have no name', () => {
    // A document saved before 시작 체력 was required still reads without it (Q17).
    const document = readFixture('read-two-parties');
    delete document.parties[1].startHp;
    const { container } = render(<View document={document} />);

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['앞 파티', '파티2']);
    const panels = [...container.querySelectorAll('[role="tabpanel"]')];
    expect(panels.map((panel) => panel.id)).toEqual(['party-panel-1', 'party-panel-2']);
    expect(panels.map((panel) => panel.hasAttribute('hidden'))).toEqual([false, true]);
    expect(panels[1].getAttribute('aria-labelledby')).toBe('party-tab-2');

    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    expect(panels.map((panel) => panel.hasAttribute('hidden'))).toEqual([true, false]);
    // The second party has no start health and no start skill: those lines are left out.
    expect(panels[1].querySelector('.start-hp')).toBeNull();
    expect(panels[1].querySelector('.start-skills')).toBeNull();
    expect(panels[0].querySelector('.start-hp')?.textContent).toBe('시작 체력 12.5줄/800만');
  });
});

describe('the pressed card', () => {
  it('is one, moves to another card, and lets go on a second press', () => {
    render(<View document={EXAMPLE} />);
    expect(pressedCards()).toEqual([]);

    fireEvent.click(card('코스트 6.5'));
    expect(pressedCards()).toEqual(['card-s1']);
    expect(document.getElementById('card-s1')?.classList.contains('is-pressed')).toBe(true);

    fireEvent.click(card('시점 없음'));
    expect(pressedCards()).toEqual(['card-s4']);
    expect(document.getElementById('card-s1')?.classList.contains('is-pressed')).toBe(false);

    fireEvent.click(card('시점 없음'));
    expect(pressedCards()).toEqual([]);
  });

  it("is kept for each party: coming back shows the party's own", () => {
    render(<View document={readFixture('read-two-parties')} />);

    fireEvent.click(card('남은 시간 2분 59.25초, 02:59.250'));
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(card('시점 없음'));
    expect(pressedCards()).toEqual(['card-s3']);

    fireEvent.click(screen.getByRole('tab', { name: '앞 파티' }));
    expect(pressedCards()).toEqual(['card-s1']);
    // Only one card of the screen is marked: the other party's panel is hidden.
    expect(document.querySelectorAll('.tactic-card.is-pressed:not([hidden] *)')).toHaveLength(1);
  });
});

describe('the names by the faces', () => {
  // direction.md 29.7: "이름 보기" was removed; the faces never show their names.
  it('has no name button, and ignores a choice this browser stored before', () => {
    window.localStorage.setItem('mollu-archive.names', 'shown');
    const { container } = render(<View document={EXAMPLE} />);

    expect(screen.queryByRole('button', { name: '이름 보기' })).toBeNull();
    expect(container.querySelector('.tactic-view')?.hasAttribute('data-names')).toBe(false);
    expect(container.querySelector('.party-bar')?.children).toHaveLength(1);
  });

  it('keeps the name of a student whose face is missing or failed', () => {
    const { container } = render(<View document={EXAMPLE} />);

    // 20001 has no image: its names stand where the faces would be.
    const first = container.querySelector('.block-ex .student-figure');
    expect(first?.querySelector('img')).toBeNull();
    expect(first?.querySelector('.student-name')?.classList.contains('is-fallback')).toBe(true);

    // 10001 has one: no name is drawn under it (direction.md 29.5), until its image fails.
    const target = container.querySelector('.block-target .student-figure');
    expect(target?.querySelector('.student-name')).toBeNull();
    const image = target?.querySelector('img');
    if (image) fireEvent.error(image);
    expect(target?.querySelector('.student-name')?.classList.contains('is-fallback')).toBe(true);
  });

  it('never hides what a screen reader hears', () => {
    const names = new TacticNames(STUDENTS, GIMMICKS);
    render(<View document={EXAMPLE} names={names} />);

    expect(screen.getAllByText(', 대상 시험학생일')).toHaveLength(1);
    expect(heard(screen.getByRole('list', { name: '스트라이커' }))).toBe(
      '시험학생일, 5성, 전무 3성',
    );
  });
});

// Plan step 9, section 4.6: the members' specs (direction.md 5.7).
describe('the members’ specs', () => {
  it('draws the unique weapon star on the card when there is one, and says both', () => {
    render(<View document={EXAMPLE} />);

    const [first] = within(screen.getByRole('list', { name: '스트라이커' })).getAllByRole(
      'listitem',
    );
    const stars = first.querySelector('.fcard-stars');
    expect(stars?.getAttribute('aria-hidden')).toBe('true');
    // The unique weapon's star alone, since there is one.
    expect([...(stars?.querySelectorAll('.fcard-digit') ?? [])].map((d) => d.textContent)).toEqual([
      '3',
    ]);
    expect(stars?.querySelector('.is-weapon')).not.toBeNull();
    expect(within(first).getByText(', 5성, 전무 3성').className).toBe('visually-hidden');
    // The special has none: no stars.
    const specials = screen.getByRole('list', { name: '스페셜' });
    expect(specials.querySelector('.fcard-stars')).toBeNull();
  });

  it('keeps a hidden h3 right before the folded 학생 상세 스펙, under the h2 of the party (45)', () => {
    const { container } = render(<View document={EXAMPLE} />);

    const details = container.querySelector('details.spec-details') as HTMLDetailsElement;
    const heading = details.previousElementSibling as HTMLElement;
    expect(heading.tagName).toBe('H3');
    expect(heading.textContent).toBe('학생 상세 스펙');
    expect(heading.className).toBe('visually-hidden');
    const levels = [...container.querySelectorAll('h2, h3')].map((h) => h.tagName);
    expect(levels.slice(0, 2)).toEqual(['H2', 'H3']);
    expect(container.querySelector('h2#party-heading')?.textContent).toBe('파티');
  });

  it('folds a table of every member, strikers first, with dashes for the empty', () => {
    const { container } = render(<View document={EXAMPLE} />);

    const details = container.querySelector('details.spec-details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.querySelector('summary')?.textContent).toBe('학생 상세 스펙');
    const rows = [...details.querySelectorAll('tr')].map((row) =>
      [...row.children].map((cell) => cell.textContent),
    );
    expect(rows).toEqual([
      [
        '학생',
        'Lv',
        '성급',
        '전무 레벨',
        '스킬 EX/기본/강화/서브',
        '장비',
        '애용품',
        '인연',
        '능력 개방 체력/공격/치유',
      ],
      [
        '시험학생일',
        '—없음',
        '35성, 전무 3성',
        '—없음',
        '5/10/—/—',
        '—없음',
        '—없음',
        '—없음',
        '—없음',
      ],
      ['시험학생이(수영복)', ...Array(8).fill('—없음')],
    ]);
  });

  it('draws the 편성 card’s one star in the 성급 cell and says both stars (direction.md 34.1)', () => {
    const { container } = render(<View document={EXAMPLE} />);
    const [first, second] = [...container.querySelectorAll('.spec-details tbody tr')].map(
      (row) => row.querySelectorAll('td')[1],
    );
    const star = first.querySelector('.spec-star .fcard-stars');
    expect(star?.getAttribute('aria-hidden')).toBe('true');
    // The unique weapon's 3 over the student's 5, as on the card.
    expect(star?.querySelector('.fcard-star.is-weapon .fcard-digit')?.textContent).toBe('3');
    expect(first.querySelector(':scope > .visually-hidden')?.textContent).toBe('5성, 전무 3성');
    // No star grade: the dash, no box.
    expect(second.querySelector('.spec-star')).toBeNull();
    expect(second.textContent).toBe('—없음');
  });

  it('gives .num to the table values of digits alone, not to "5성" or the dashes (3.4)', () => {
    const { container } = render(<View document={EXAMPLE} />);
    const cells = [...container.querySelectorAll('.spec-details tbody tr:first-child td')];
    expect(cells.map((cell) => cell.querySelector('.num')?.textContent ?? null)).toEqual([
      null,
      null,
      null,
      '5/10/—/—',
      null,
      null,
      null,
      null,
    ]);
  });

  it('tags a member with 퍼펙트 적용 "퍼펙트" in the table, in the tag look of the read screen', () => {
    const document = structuredClone(EXAMPLE);
    document.parties[0].members[0].perfect = true;
    const { container } = render(<View document={document} />);

    const rows = [...container.querySelectorAll('.spec-details tbody tr')];
    const tag = rows[0].querySelector('th .plate-tag');
    expect(tag?.textContent).toBe('퍼펙트');
    expect(tag?.className).toBe('plate-tag is-good is-soft is-m is-plain');
    expect(rows[0].querySelector('th')?.textContent).toBe('시험학생일 퍼펙트');
    expect(rows[1].querySelector('.plate-tag')).toBeNull();
  });

  it('shows the 퍼펙트 values of a member with 퍼펙트 적용 over its stored spec (S4)', () => {
    const document = structuredClone(EXAMPLE);
    document.parties[0].members[0].perfect = true;
    // 10001 has a unique item; 20001 has none, so 퍼펙트 gives it no tier.
    document.parties[0].members[1] = { ...document.parties[0].members[1], spec: {}, perfect: true };
    const { container } = render(<View document={document} />);

    const rows = [...container.querySelectorAll('.spec-details tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].map((cell) => cell.textContent),
    );
    const top = ['90', '45성, 전무 4성', 'Lv60', '5/10/10/10', 'T10 T10 T10'];
    expect(rows[0]).toEqual([...top, '2단계', '—없음', '—없음']);
    expect(rows[1]).toEqual([...top, '—없음', '—없음', '—없음']);
    // The cards take the 퍼펙트 star too: the weapon's 4.
    expect(container.querySelectorAll('.fcard .fcard-stars')).toHaveLength(2);
  });

  it('draws neither for a party with nothing written', () => {
    const document = structuredClone(EXAMPLE);
    document.parties[0].members[0].spec = { skills: {} };
    const { container } = render(<View document={document} />);

    expect(container.querySelector('.chip-spec')).toBeNull();
    expect(container.querySelector('.spec-details')).toBeNull();
  });
});

// Plan step 8: what the read screen draws of the editor's basics. A document of its own:
// the example has none of these.
describe("step 8's additions", () => {
  const STEP8_STUDENTS = [
    {
      id: 1,
      name: '시험호시노(무장)',
      tacticRole: 'tanker',
      imageUrl: '/images/1.webp',
      formNo: 1,
    },
    { id: 2, name: '시험호시노(무장)', tacticRole: 'dealer', imageUrl: null, formNo: 2 },
    { id: 3, name: '시험학생', tacticRole: 'dealer', imageUrl: '/images/3.webp', formNo: null },
    { id: 4, name: '시험학생사', tacticRole: 'dealer', imageUrl: null, formNo: null },
    { id: 5, name: '시험학생오', tacticRole: 'dealer', imageUrl: null, formNo: null },
  ] as const;
  const STEP8_GIMMICKS = [
    { id: 1, name: '퍼즈컨', playerAction: true, arrowBefore: true, studentTarget: false },
    { id: 2, name: '오토', playerAction: true, arrowBefore: false, studentTarget: false },
  ];
  const names = new TacticNames(STEP8_STUDENTS, STEP8_GIMMICKS);
  const DOCUMENT: TacticDocument = {
    schemaVersion: 2,
    parties: [
      {
        members: [
          { slot: 'striker1', studentId: 1, assist: false },
          { slot: 'striker2', studentId: 2, assist: false },
          { slot: 'striker3', studentId: 3, assist: false },
          { slot: 'striker4', studentId: 4, assist: false },
          { slot: 'special1', studentId: 5, assist: false },
        ],
        startSkills: [1, 2, 3, 4, 5],
        steps: [
          {
            kind: 'card',
            id: 'c1',
            timing: { type: 'auto' },
            blocks: [
              { type: 'gimmick', id: 'g1', gimmickId: 1 },
              { type: 'ex', id: 'e1', studentId: 1 },
            ],
          },
          {
            kind: 'card',
            id: 'c2',
            timing: { type: 'immediate' },
            blocks: [
              { type: 'ex', id: 'e2', studentId: 3, target: { kind: 'student', studentId: 2 } },
              { type: 'gimmick', id: 'g2', gimmickId: 1 },
              { type: 'gimmick', id: 'g3', gimmickId: 2 },
            ],
          },
        ],
      },
    ],
  };

  it('writes Auto and 즉시 in the band, and names the card by them', () => {
    const { container } = render(<View document={DOCUMENT} names={names} />);

    expect(card('Auto, 자동 전투에 맡김')).toBeTruthy();
    expect(card('즉시, 앞 카드 바로 뒤')).toBeTruthy();
    expect(
      [...container.querySelectorAll('.timing-band')].map((band) => [
        band.classList.contains('is-empty'),
        band.querySelector('.timing-value.slant')?.textContent,
      ]),
    ).toEqual([
      [false, 'Auto'],
      [false, '즉시'],
    ]);
  });

  it('draws no arrow before a block, even where its gimmick has one (direction.md 32.9)', () => {
    const { container } = render(<View document={DOCUMENT} names={names} />);

    const blocks = [...container.querySelectorAll('.block-list > li')];
    expect(blocks).toHaveLength(5);
    expect(blocks.some((block) => block.classList.contains('has-arrow'))).toBe(false);
    expect(blocks[0].textContent).toBe('플레이어 조작, 퍼즈컨');
    expect(blocks[0].querySelectorAll('[aria-hidden="true"]')).toHaveLength(1);
  });

  it('puts the form badge on the face and the number after the name, said as "폼 1"', () => {
    const { container } = render(<View document={DOCUMENT} names={names} />);

    const ex = container.querySelector('#card-c1 .block-ex');
    // The face of form 1 with its badge, hidden as the whole figure is.
    const frame = ex?.querySelector('.student-figure .face-frame.face-frame-44');
    expect(frame?.querySelector('img')?.getAttribute('src')).toBe('/images/1.webp');
    expect(frame?.querySelector('.form-badge')?.textContent).toBe('1');
    expect(frame?.querySelector('.form-badge')?.getAttribute('aria-hidden')).toBe('true');
    // No name under the face (direction.md 29.5).
    expect(ex?.querySelector('.student-name')).toBeNull();
    expect(ex?.querySelector('.block-spoken')?.textContent).toBe('EX 시험호시노(무장) 폼 1');

    // Form 2 has no face: no badge, its name with the number stands in its place.
    const target = container.querySelector('#card-c2 .block-target');
    expect(target?.querySelector('.form-badge')).toBeNull();
    expect(target?.querySelector('.student-name-form')?.textContent).toBe('2');
    expect(container.querySelector('#card-c2 .target-spoken')?.textContent).toBe(
      ', 대상 시험호시노(무장) 폼 2',
    );

    // A student with one form: the face alone, as before.
    const plain = container.querySelector('#card-c2 .block-ex .student-figure');
    expect(plain?.querySelector('.face-frame, .form-badge, .student-name-form')).toBeNull();
    expect(plain?.querySelector('img.student-face')).toBeTruthy();
  });

  it('puts the form mark after the name, not pressed, said as "폼 n번"', () => {
    render(<View document={DOCUMENT} names={names} />);

    const strikers = screen.getByRole('list', { name: '스트라이커' });
    const [first, second, third] = within(strikers).getAllByRole('listitem');
    expect(first.querySelector('.form-mark .form-no')?.textContent).toBe('1번');
    expect(first.querySelector('.form-plate')?.getAttribute('aria-hidden')).toBe('true');
    expect(heard(first)).toBe('시험호시노무장, 폼 1번');
    expect(heard(second)).toBe('시험호시노무장, 폼 2번');
    expect(within(strikers).queryByRole('button')).toBeNull();
    // A student with one form has no mark.
    expect(third.querySelector('.form-mark')).toBeNull();
  });

  it('glows the three in hand yellow and the rest sky, on the cards and in the row', () => {
    const { container } = render(<View document={DOCUMENT} names={names} />);

    const glow = (cards: NodeListOf<Element>) =>
      [...cards].map((each) =>
        each.classList.contains('is-hand')
          ? 'hand'
          : each.classList.contains('is-next')
            ? 'next'
            : '',
      );
    expect(glow(container.querySelectorAll('.fboard .fcard'))).toEqual([
      'hand',
      'hand',
      'hand',
      'next',
      'next',
    ]);
    const row = screen.getByRole('list', { name: '시작 스킬 순서 · 5/5' });
    expect(glow(row.querySelectorAll('.fcard-mini'))).toEqual([
      'hand',
      'hand',
      'hand',
      'next',
      'next',
    ]);
    expect(within(row).getAllByRole('listitem').map(heard)).toEqual([
      '1번 시험호시노(무장) 폼 1',
      '2번 시험호시노(무장) 폼 2',
      '3번 시험학생',
      '4번 시험학생사',
      '5번 시험학생오',
    ]);
  });
});
