import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Gimmick, TacticDocument } from '../api';
import { COPIER_STUDENT_ID } from '../tactic/copy';
import { draftOf } from '../tactic/editor/draftReader';
import { COST_RANGE_TEXT } from '../tactic/editor/fieldErrors';
import { pickBoss } from '../testing/bossPicker';
import {
  COMMON_GIMMICKS,
  EDIT_BOSS,
  EDIT_STUDENTS,
  EMPTY_DOCUMENT,
  editResponse,
  editServer,
  RETREAT_GIMMICK,
} from '../testing/editorFixtures';
import { heldAnswer, isOff, notLoggedIn, problem, type Sent, settle } from '../testing/fakeServer';
import { EXAMPLE } from '../testing/tacticFixtures';
import { tacticStore } from '../testing/tacticStore';
import { doneToast, toastTexts } from '../testing/toasts';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const PUT = 'PUT /api/v1/tactics/T1';

/** The editor of T1 in a memory router, once it has loaded and its effects have run. */
async function openEditor() {
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
  render(<App router={router} />);
  await screen.findByRole('textbox', { name: '택틱 제목' });
  // The title box can be there before the effects, which open the windows among other things.
  await act(() => settle());
  return router;
}

/** Leaves the editor through the router, past the "편집기에서 나갈까요?" dialog. */
async function leaveEditor(router: Awaited<ReturnType<typeof openEditor>>) {
  await act(() => router.navigate('/'));
  fireEvent.click(
    within(screen.getByRole('dialog', { name: '편집기에서 나갈까요?' })).getByRole('button', {
      name: '나가기',
    }),
  );
}

function serveExample(
  routes: Parameters<typeof editServer>[0] = {},
  document: TacticDocument = EXAMPLE,
) {
  return editServer(routes, editResponse(document));
}

function rejection(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify({ status, detail: 'A fixed English text.', ...body }), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

const saveButton = () => screen.getByRole('button', { name: '저장' });
const typeTitle = (title: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: '택틱 제목' }), {
    target: { value: title },
  });
const puts = (sent: Sent[]) => sent.filter((request) => request.method === 'PUT');

/**
 * Every text the bar's polite line (the save's, direction.md 5.8) shows from now on, in order, the
 * one it shows now first: what a screen reader may be told. Each mutation gives the text the line
 * had before it (React rewrites a lone text node in place, so a characterData record's old value
 * is the line's text), and two renders in one task are two entries. Empty texts are left out.
 */
function recordPolite() {
  const line = document.querySelector('.editor-state > [aria-live="polite"]:not(.draft-failed)');
  if (line === null) throw new Error('No polite line in the edit bar');
  const records: MutationRecord[] = [];
  const observer = new MutationObserver((each) => records.push(...each));
  observer.observe(line, {
    childList: true,
    subtree: true,
    characterData: true,
    characterDataOldValue: true,
  });
  return {
    /** The texts so far; stops recording. */
    stop: (): string[] => {
      records.push(...observer.takeRecords());
      observer.disconnect();
      const before = records.map((record) =>
        record.type === 'characterData'
          ? (record.oldValue ?? '')
          : // A removed node keeps the text it had when it went.
            [...record.removedNodes].map((node) => node.textContent ?? '').join(''),
      );
      const texts: string[] = [];
      for (const text of [...before, line.textContent ?? '']) {
        if (text !== '' && texts.at(-1) !== text) texts.push(text);
      }
      return texts;
    },
  };
}

/** A save's answer: the title as stored, "{boss name} 택틱" for an empty one (spec 8). */
const savedAnswer = (revision: number) => (request: Sent) => {
  const { title } = (request.body as { tactic: { title: string } }).tactic;
  return Response.json({
    revision,
    updatedAt: '2026-11-28T02:00:00Z',
    title: title.trim() === '' ? `${EDIT_BOSS.name} 택틱` : title,
    droppedPictureIds: [],
  });
};

/**
 * The example with a copy block of 10001 at the end of card s1 (the one with a memo), and the
 * copier in the party's second special slot when [copier]: as the party's own student, or as the
 * assist (the tactic's one assist, so the example's own assist becomes a plain member).
 */
function copyDocument(copier: boolean | 'assist'): TacticDocument {
  const [party] = EXAMPLE.parties;
  const assist = copier === 'assist';
  return {
    ...EXAMPLE,
    parties: [
      {
        ...party,
        members: copier
          ? [
              ...party.members.map((member) => (assist ? { ...member, assist: false } : member)),
              { slot: 'special2', studentId: COPIER_STUDENT_ID, assist },
            ]
          : party.members,
        steps: party.steps.map((step) =>
          step.kind === 'card' && step.id === 's1'
            ? { ...step, blocks: [...step.blocks, { type: 'copy', id: 'c1', studentId: 10001 }] }
            : step,
        ),
      },
    ],
  };
}

/** The example with 10004, who has EX step tags (TAGS_10004), in the party's second striker slot. */
function taggedDocument(): TacticDocument {
  const [party] = EXAMPLE.parties;
  return {
    ...EXAMPLE,
    parties: [
      {
        ...party,
        members: [...party.members, { slot: 'striker2', studentId: 10004, assist: false }],
      },
    ],
  };
}

const exGroup = () =>
  within(screen.getByRole('complementary', { name: '블록 추가' })).getByRole('group', {
    name: 'EX 스킬',
  });

const COPY_WARNING = '이 파티에 리오가 없어 사본을 쓸 수 없습니다.';
const copyGroup = () =>
  within(screen.getByRole('complementary', { name: '블록 추가' })).queryByRole('group', {
    name: '사본',
  });

describe('EditorPage', () => {
  it('shows the way to the login to a visitor', async () => {
    editServer({ 'GET /api/v1/me': notLoggedIn });
    const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
    render(<App router={router} />);

    // A member's page sends a guest home with the notice (spec 7, 2026-12-04).
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/');
  });

  it('opens a tactic with no student on the party board, no window or panel open, not dirty', async () => {
    editServer();
    await openEditor();

    // direction.md 27: nothing opens by itself on first entry.
    const empty = screen.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 선택' });
    // "EMPTY" alone in its box drops to the middle (direction.md 3.4).
    expect(empty.querySelector('.fcard-empty-box .num')?.textContent).toBe('EMPTY');
    await act(() => settle());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: '학생 편성' })).toBeNull();
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
  });

  // direction.md 5.8 and 51.3: a text action back to the read page on a top line of its own, above
  // the sticky bar (not in it), a same-tab link.
  it('links back to the tactic page above the editor bar, and leaves at once when nothing is unsaved', async () => {
    editServer();
    const router = await openEditor();

    const back = screen.getByRole('link', { name: '택틱 페이지로 가기' });
    expect(back.getAttribute('href')).toBe('/tactics/T1');
    expect(back.getAttribute('target')).toBeNull();
    expect(back.classList.contains('text-action')).toBe(true);
    expect(back.closest('.editor-bar')).toBeNull();
    // Before the bar, so Tab reaches it before the title.
    expect(
      back.compareDocumentPosition(document.querySelector('.editor-bar') as Element) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(back);
    await act(() => settle());
    expect(router.state.location.pathname).toBe('/tactics/T1');
  });

  it('asks before leaving by the tactic page link while an edit is unsaved', async () => {
    editServer();
    const router = await openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: '택틱 제목' }), {
      target: { value: '바뀐 제목' },
    });

    fireEvent.click(screen.getByRole('link', { name: '택틱 페이지로 가기' }));
    const dialog = await screen.findByRole('dialog', { name: '편집기에서 나갈까요?' });
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');
    fireEvent.click(within(dialog).getByRole('button', { name: '계속 편집' }));
    await act(() => settle());
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');
  });

  it('lists 택틱 정보 as 점수, 시즌, 참고 영상, 설명 (direction.md 38.5)', async () => {
    editServer();
    await openEditor();

    const cover = document.querySelector('details.cover');
    expect(cover?.querySelector('.summary-hint')?.textContent).toBe(
      '점수, 시즌 태그, 참고 영상, 설명',
    );
    const labels = [...(cover?.querySelectorAll('.cover-grid > .field') ?? [])].map(
      (field) => field.querySelector('label, .boss-picker-label')?.textContent,
    );
    expect(labels).toEqual(['점수', '시즌', '참고 영상', '설명']);
    // The description stays two cells wide, last.
    expect(
      cover?.querySelector('.cover-grid > .field:last-child')?.classList.contains('wide'),
    ).toBe(true);
  });

  it('opens a tactic with students on its cards', async () => {
    serveExample();
    await openEditor();

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: '코스트 6.5' })).toBeTruthy();
  });

  it('keeps the palette off until a card is chosen', async () => {
    serveExample();
    await openEditor();

    const palette = screen.getByRole('complementary', { name: '블록 추가' });
    expect(
      within(palette).getByText(
        '카드를 고르면 눌러서 추가할 수 있습니다. 끌어서 카드 안이나 카드 사이에 놓을 수도 있습니다.',
      ),
    ).toBeTruthy();
    // All but the empty boss group's "직접 입력", which only moves the focus.
    const buttons = within(palette)
      .getAllByRole('button')
      .filter((button) => button.textContent !== '직접 입력');
    expect(buttons.length).toBeGreaterThan(0);
    expect(buttons.every(isOff)).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    expect(within(palette).getByText(/추가할 곳:/)).toBeTruthy();
    const ex = within(palette).getByRole('group', { name: 'EX 스킬' });
    expect(
      within(ex)
        .getAllByRole('button')
        .some((button) => !isOff(button)),
    ).toBe(true);
  });

  // direction.md 5.8 "Palette buttons", "Palette rows": one frame for every skill chip, the kind
  // tag at the row's end.
  it('draws the skill chips in one frame, each row ending in its kind tag', async () => {
    serveExample();
    await openEditor();

    const palette = screen.getByRole('complementary', { name: '블록 추가' });
    const ex = within(within(palette).getByRole('group', { name: 'EX 스킬' })).getAllByRole(
      'button',
    );
    const basic = within(within(palette).getByRole('group', { name: '기본 스킬' })).getAllByRole(
      'button',
    );
    expect(ex.length).toBeGreaterThan(0);
    expect(ex.map((chip) => chip.className)).toEqual(ex.map(() => 'pal pal-skill pal-ex'));
    expect(basic.map((chip) => chip.className)).toEqual(basic.map(() => 'pal pal-skill pal-basic'));
    // direction.md 5.8 "Palette rows": no tab on the face; the row ends in the EX row's digit key
    // (29.8) and the kind tag, both drawn for the eye only, so the chips are named by the student.
    for (const chip of [...ex, ...basic]) expect(chip.querySelector('.label-tab')).toBeNull();
    const end = (chip: HTMLElement) =>
      Array.from(chip.querySelectorAll('.pal-end > *'), (each) => [
        each.className,
        each.textContent,
        each.getAttribute('aria-hidden'),
      ]);
    expect(ex.map(end)).toEqual(
      ex.map((chip) => [
        ['pal-key', chip.getAttribute('aria-keyshortcuts'), 'true'],
        ['plate-tag is-limited is-solid is-s is-plain', 'EX', 'true'],
      ]),
    );
    expect(basic.map(end)).toEqual(
      basic.map(() => [['plate-tag is-muted is-soft is-s is-plain', '기본', 'true']]),
    );
    // The boss line's difficulty (direction.md 69): a soft m tag, 인세인 and up bad. The content is
    // a word in its kind ink with the strip piece, not a tag (direction.md 88.7).
    expect(
      [...document.querySelectorAll('.boss-line .plate-tag')].map((tag) => [
        tag.className,
        tag.textContent,
      ]),
    ).toEqual([['plate-tag is-bad is-soft is-m is-plain', 'INSANE인세인']]);
    expect(document.querySelector('.boss-line .plate-tag [lang="en"]')?.textContent).toBe('INSANE');
    expect(
      [...document.querySelectorAll('.boss-line .kind-word')].map((word) => [
        word.className,
        word.textContent,
      ]),
    ).toEqual([['kind-word k-total has-piece', '총력전']]);
    const name = (chip: HTMLElement) => chip.querySelector('.student-name')?.textContent;
    expect(basic.map(name)).toEqual(ex.map(name));
    // direction.md 5.8 "Palette pieces": no 조력자 mark in the palette, seen or heard (the example
    // has an assist).
    expect(palette.textContent).not.toContain('조력');
  });

  // direction.md 5.8 "EX 단계 태그 버튼": only for a student of the party.
  it('offers no EX step tag of a student who is not in the party', async () => {
    serveExample();
    await openEditor();

    expect(exGroup().querySelector('.pal-ex-tag')).toBeNull();
    expect(within(exGroup()).queryByRole('button', { name: /충전/ })).toBeNull();
  });

  it('offers the tags under the student’s EX chip, in the admin’s order', async () => {
    serveExample({}, taggedDocument());
    await openEditor();

    const family = exGroup().querySelector('.pal-ex-family') as HTMLElement;
    const buttons = within(family).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([
      '시험학생사2EX',
      '시험학생사 1충전EX',
      '시험학생사 2충전EX',
    ]);
    expect(buttons.map((button) => button.className)).toEqual([
      'pal pal-skill pal-ex',
      'pal pal-skill pal-ex-tag',
      'pal pal-skill pal-ex-tag',
    ]);
    // The EX kind tag at the row's end, no keycap and no tab (direction.md 5.8 "Palette rows"),
    // drawn for the eye only: the chip is named by the student and the tag.
    expect(within(family).getByRole('button', { name: '시험학생사 2충전' })).toBe(buttons[2]);
    expect(buttons[1].querySelector('.plate-tag.is-limited')?.getAttribute('aria-hidden')).toBe(
      'true',
    );
    expect(buttons[1].querySelector('.pal-key, .label-tab')).toBeNull();
    // The other members have no tags and no family.
    expect(exGroup().querySelectorAll('.pal-ex-family')).toHaveLength(1);
  });

  it('puts an EX block with the tag in, and saves it', async () => {
    const server = serveExample({ [PUT]: savedAnswer(4) }, taggedDocument());
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    fireEvent.click(within(exGroup()).getByRole('button', { name: '시험학생사 1충전' }));
    expect(screen.getByText('EX 1충전 시험학생사 블록을 추가했습니다.')).toBeTruthy();
    const card = screen.getByRole('button', { name: '코스트 6.5' }).closest('li') as HTMLElement;
    const added = card.querySelectorAll('li.block-ex');
    const last = added[added.length - 1];
    expect(last.querySelector('.block-spoken')?.textContent).toBe('EX 1충전 시험학생사');
    expect(last.querySelector('.label-tab')?.textContent).toBe('충전1');
    // A tag's block is one block: no plain EX comes after it by itself (spec 6.3).
    expect(added).toHaveLength(3);

    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    const sent = puts(server.sent)[0].body as { tactic: { document: TacticDocument } };
    const s1 = sent.tactic.document.parties[0].steps[0];
    expect(s1.kind === 'card' ? s1.blocks.at(-1) : null).toMatchObject({
      type: 'ex',
      studentId: 10004,
      exTagId: 801,
    });
  });

  // Spec 6.3 "사본 블록", direction.md 5.8 "사본 묶음".
  it('offers a copy of each member but the copier, only when the party has the copier', async () => {
    serveExample({}, copyDocument(true));
    await openEditor();

    const group = copyGroup();
    if (!group) throw new Error('no copy group');
    const chips = within(group).getAllByRole('button');
    expect(chips).toHaveLength(2);
    expect(chips.map((chip) => chip.className)).toEqual(chips.map(() => 'pal pal-skill pal-copy'));
    expect(chips.map((chip) => chip.querySelector('.student-name')?.textContent)).toEqual([
      '시험학생일',
      '시험학생이(수영복)',
    ]);
    for (const chip of chips) {
      expect(
        chip.querySelector('.plate-tag.is-archive.is-solid')?.getAttribute('aria-hidden'),
      ).toBe('true');
    }

    // A chip puts a copy of its student at the end of the chosen card.
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    fireEvent.click(chips[1]);
    const card = screen.getByRole('button', { name: '코스트 6.5' }).closest('li') as HTMLElement;
    const copies = card.querySelectorAll('li.block-copy .block-spoken');
    expect(Array.from(copies, (each) => each.textContent)).toEqual([
      '사본 시험학생일',
      '사본 시험학생이(수영복)',
    ]);
    expect(screen.getByText('사본 시험학생이(수영복) 블록을 추가했습니다.')).toBeTruthy();
  });

  // The copier counts as a member when it is the assist, too (spec 6.3 "사본 블록").
  it('offers the copy group when the copier is the assist', async () => {
    serveExample({}, copyDocument('assist'));
    await openEditor();

    const group = copyGroup();
    if (!group) throw new Error('no copy group');
    expect(
      within(group)
        .getAllByRole('button')
        .map((chip) => chip.querySelector('.student-name')?.textContent),
    ).toEqual(['시험학생일', '시험학생이(수영복)']);
    expect(screen.queryByText(COPY_WARNING)).toBeNull();
  });

  it('has no copy group without the copier, and warns on a card that holds a copy', async () => {
    serveExample({}, copyDocument(false));
    await openEditor();

    expect(copyGroup()).toBeNull();
    // The card is drawn closed; the warning comes under its memo, and the block stays.
    const warning = screen.getByText(COPY_WARNING);
    const memo = screen.getByText('치명타가 안 뜨면 다시 시작');
    expect(warning.closest('li')).toBe(memo.closest('li'));
    expect(memo.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(warning.querySelector('.copy-warning-mark')?.getAttribute('aria-hidden')).toBe('true');
    expect(warning.closest('li')?.querySelector('li.block-copy')).not.toBeNull();
    // One card holds a copy, so one warning.
    expect(screen.getAllByText(COPY_WARNING)).toHaveLength(1);
  });

  it('warns once the copier is taken out, stops when it is back, and saves either way', async () => {
    const server = serveExample({ [PUT]: savedAnswer(4) }, copyDocument(true));
    await openEditor();
    expect(screen.queryByText(COPY_WARNING)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '시험리오 빼기' }));
    expect(screen.getByText(COPY_WARNING)).toBeTruthy();
    expect(copyGroup()).toBeNull();
    // The chosen card shows it too, under its memo field.
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const memoField = screen.getByRole('textbox', { name: '메모' });
    const warning = screen.getByText(COPY_WARNING);
    expect(
      memoField.compareDocumentPosition(warning) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Not a refusal: the save goes, the copy block in it.
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    const sent = puts(server.sent)[0].body as { tactic: { document: TacticDocument } };
    const s1 = sent.tactic.document.parties[0].steps[0];
    expect(s1.kind === 'card' && s1.blocks.some((block) => block.type === 'copy')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'EMPTY, 스페셜 2번 빈 자리 선택' }));
    const panel = screen.getByRole('region', { name: '학생 편성' });
    fireEvent.change(within(panel).getByRole('combobox', { name: '이름으로 찾기' }), {
      target: { value: '시험리오' },
    });
    fireEvent.click(within(panel).getByRole('option', { name: /^시험리오/ }));
    expect(screen.queryByText(COPY_WARNING)).toBeNull();
    expect(copyGroup()).not.toBeNull();
  });

  it('offers the common blocks that are on, and names a switched-off one on a card', async () => {
    editServer(
      {},
      editResponse(EXAMPLE),
      COMMON_GIMMICKS.map((each) => (each.id === 31 ? { ...each, active: false } : each)),
    );
    await openEditor();

    // Gimmick 31 is off now: the card keeps it, with the mark, and the palette does not offer it.
    expect(screen.getByText('시험 공용 블록 (사용 안 함)')).toBeTruthy();
    const palette = screen.getByRole('complementary', { name: '블록 추가' });
    expect(within(palette).queryByText(/시험 공용 블록/)).toBeNull();
  });

  it('says the band keeps its value while the cost field is empty', async () => {
    serveExample();
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    fireEvent.change(screen.getByLabelText('코스트 값'), { target: { value: '' } });
    expect(document.querySelector('.timing-hint')?.textContent).toContain(
      '비워 두면 밴드의 값(6.5)은 그대로입니다.',
    );
  });

  it('changes the timing only when the value reads', async () => {
    serveExample();
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const value = screen.getByLabelText('코스트 값');
    fireEvent.change(value, { target: { value: 'abc' } });
    expect(document.querySelector('.timing-hint')?.textContent).toContain(
      '6.5처럼 숫자로 입력해 주세요.',
    );
    expect(screen.getByRole('button', { name: '코스트 6.5' })).toBeTruthy();

    fireEvent.change(value, { target: { value: '7' } });
    expect(screen.getByRole('button', { name: '코스트 7' })).toBeTruthy();

    const kinds = screen.getByRole('radiogroup', { name: '시점 종류' });
    fireEvent.click(within(kinds).getByRole('radio', { name: '시간' }));
    // No value yet: the band keeps the cost until one reads.
    expect(screen.getByRole('button', { name: '코스트 7' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('남은 시간 값'), { target: { value: '02:10.500' } });
    expect(screen.getByRole('button', { name: /^남은 시간 .*02:10\.500$/ })).toBeTruthy();

    fireEvent.click(within(kinds).getByRole('radio', { name: 'Auto' }));
    expect(screen.getByRole('button', { name: /^Auto,/ })).toBeTruthy();
    const hint = () => document.querySelector('.timing-hint')?.textContent;
    // How to clear shows while there is something to clear.
    expect(hint()).toBe('자동 전투에 맡기는 때입니다. 고른 것을 다시 누르면 없음이 됩니다.');

    // No 시점 초기화: the picked kind pressed again goes back to none (T7).
    expect(screen.queryByRole('button', { name: '시점 초기화' })).toBeNull();
    fireEvent.click(within(kinds).getByRole('radio', { name: 'Auto' }));
    expect(screen.queryByRole('button', { name: /^Auto,/ })).toBeNull();
    expect(
      within(kinds)
        .getAllByRole('radio')
        .some((radio) => (radio as HTMLInputElement).checked),
    ).toBe(false);
    expect(hint()).toBe("고르지 않으면 '없음'(빈 밴드)입니다.");

    fireEvent.click(within(kinds).getByRole('radio', { name: '즉시' }));
    expect(screen.getByRole('button', { name: /^즉시,/ })).toBeTruthy();
    // Space on the checked one, which fires no click, also goes back to none.
    fireEvent.keyDown(within(kinds).getByRole('radio', { name: '즉시' }), { key: ' ' });
    expect(screen.queryByRole('button', { name: /^즉시,/ })).toBeNull();
    expect(screen.getByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
  });

  // QA of PR 132: the shared number sentence could not name the cap, so the cost has its own, said
  // while typing as the spec ranges are, and for the server's refusal alike.
  it('takes a cost of 11 and says the cap at the field for 11.001 and 12', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const value = screen.getByLabelText('코스트 값');
    const hint = () => document.querySelector('.timing-hint')?.textContent ?? '';

    fireEvent.change(value, { target: { value: '11' } });
    expect(screen.getByRole('button', { name: '코스트 11' })).toBeTruthy();
    expect(value.getAttribute('aria-invalid')).toBeNull();
    expect(hint()).not.toContain(COST_RANGE_TEXT);

    for (const over of ['11.001', '12']) {
      fireEvent.change(value, { target: { value: over } });
      expect(screen.getByRole('button', { name: `코스트 ${over}` })).toBeTruthy();
      expect(value.getAttribute('aria-invalid')).toBe('true');
      expect(hint()).toContain('코스트는 0 이상 11 이하, 소수점 아래 세 자리까지입니다.');
      // Said once in the card: at the field, not again above the blocks.
      const card = value.closest('li') as HTMLElement;
      expect(within(card).getAllByText(COST_RANGE_TEXT, { exact: false })).toHaveLength(1);
      expect(screen.getByRole('button', { name: '수정할 곳 1곳' })).toBeTruthy();
    }
    fireEvent.change(value, { target: { value: '10' } });
    expect(value.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByRole('button', { name: /^수정할 곳/ })).toBeNull();
  });

  // PR 144 review: the open card says the cost error at its field, not in a .field-error.
  it('takes "수정할 곳" to the cost field of the card, open or closed', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    fireEvent.change(screen.getByLabelText('코스트 값'), { target: { value: '12' } });
    const fix = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
        await settle();
      });

    await fix();
    expect(document.activeElement).toBe(screen.getByLabelText('코스트 값'));

    fireEvent.click(screen.getByRole('button', { name: '코스트 12' }));
    expect(screen.queryByLabelText('코스트 값')).toBeNull();
    await fix();
    expect(document.activeElement).toBe(screen.getByLabelText('코스트 값'));
  });

  it('says the range for a number the cost cannot be, and the cap only under 코스트', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const value = screen.getByLabelText('코스트 값');
    const hint = () => document.querySelector('.timing-hint')?.textContent ?? '';
    for (const typed of ['-1', '6.1234']) {
      fireEvent.change(value, { target: { value: typed } });
      expect(hint()).toContain(COST_RANGE_TEXT);
      expect(value.getAttribute('aria-invalid')).toBe('true');
    }
    fireEvent.change(value, { target: { value: 'abc' } });
    expect(hint()).toContain('6.5처럼 숫자로 입력해 주세요.');

    // The content still holds cost 12 under 시간: the time field is not the wrong one.
    fireEvent.change(value, { target: { value: '12' } });
    const kinds = screen.getByRole('radiogroup', { name: '시점 종류' });
    fireEvent.click(within(kinds).getByRole('radio', { name: '시간' }));
    const time = screen.getByLabelText('남은 시간 값');
    expect(hint()).not.toContain(COST_RANGE_TEXT);
    expect(time.getAttribute('aria-invalid')).toBeNull();
    const card = time.closest('li') as HTMLElement;
    expect(within(card).getAllByText(COST_RANGE_TEXT, { exact: false })).toHaveLength(1);
  });

  it("says the cost's cap for the server's refusal, until the timing is changed", async () => {
    serveExample({
      [PUT]: () =>
        rejection(400, {
          code: 'tacticRejected',
          errors: [
            {
              path: '/tactic/document/parties/0/steps/0/timing/value',
              reason: 'numberOutOfRange',
            },
          ],
        }),
    });
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const value = screen.getByLabelText('코스트 값');
    fireEvent.change(value, { target: { value: '7' } });
    await act(async () => {
      fireEvent.click(saveButton());
      await settle();
    });
    expect(document.querySelector('.error.editor-panel')?.textContent).toContain(COST_RANGE_TEXT);
    expect(value.getAttribute('aria-invalid')).toBe('true');

    fireEvent.change(value, { target: { value: '8' } });
    expect(value.getAttribute('aria-invalid')).toBeNull();
    expect(document.querySelector('.error.editor-panel')).toBeNull();
  });

  it('offers the strikers, the boss and the gimmicks as targets', async () => {
    serveExample();
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    // The first block (20001's EX on 10001) of the chosen card: its target goes with "−", and
    // its "+" opens the picker (direction.md 29.6).
    const card = document.getElementById('card-s1') as HTMLElement;
    fireEvent.click(
      within(card).getByRole('button', { name: 'EX 시험학생이(수영복) 대상 시험학생일 빼기' }),
    );
    fireEvent.click(
      within(card).getByRole('button', { name: 'EX 시험학생이(수영복) 대상 고르기' }),
    );

    const list = screen.getByRole('list', { name: '대상 후보' });
    const offered = within(list)
      .getAllByRole('button')
      .map((button) => button.textContent);
    // 10001 the striker; not 20001, a special. Gimmick 32 is off, but the document uses it.
    expect(offered).toEqual(['시험학생일', '보스', '시험 부위 (사용 안 함) (기믹)']);
    // The "+" opens it without "대상 없음".
    expect(screen.queryByRole('button', { name: '대상 없음' })).toBeNull();
  });

  // direction.md 29.6: no menu on a target; "−" takes it out and "+" picks one again.
  it('takes a target out with "−" and picks one again with "+"', async () => {
    serveExample();
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const card = document.getElementById('card-s1') as HTMLElement;
    expect(within(card).queryByRole('button', { name: /대상 바꾸기|▾/ })).toBeNull();
    const button = () => card.querySelector('[data-focus="block-b1"]') as HTMLElement;
    expect(button().closest('li')?.classList.contains('is-framed')).toBe(true);

    await act(async () => {
      fireEvent.click(
        within(card).getByRole('button', { name: 'EX 시험학생이(수영복) 대상 시험학생일 빼기' }),
      );
    });
    const add = within(card).getByRole('button', { name: 'EX 시험학생이(수영복) 대상 고르기' });
    expect(add.getAttribute('aria-haspopup')).toBe('dialog');
    expect(document.activeElement).toBe(add);
    expect(doneToast()).toBe('대상을 뺐습니다.');
    // The pale frame stays round the face and the "+" (Fd).
    expect(add.closest('li')?.className).toContain('is-framed is-pale');

    fireEvent.click(add);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '보스' }));
    });
    expect(button().textContent).toContain('EX 시험학생이(수영복), 대상 보스');
    expect(document.activeElement).toBe(button());
    expect(
      within(card).queryByRole('button', { name: 'EX 시험학생이(수영복) 대상 고르기' }),
    ).toBeNull();
  });

  // direction.md 56.2: only a gimmick with the student target flag has the "+", and its picker
  // offers the party's members only.
  it('gives 퇴각 a "+" that picks one of the party, and other gimmicks none', async () => {
    const withRetreat = structuredClone(EXAMPLE);
    const first = withRetreat.parties[0].steps[0];
    if (first.kind !== 'card') throw new Error('s1 is a card');
    first.blocks.push(
      { type: 'gimmick', id: 'r1', gimmickId: 34 },
      { type: 'gimmick', id: 'r2', gimmickId: 31 },
    );
    editServer({}, editResponse(withRetreat), [...COMMON_GIMMICKS, RETREAT_GIMMICK]);
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const card = document.getElementById('card-s1') as HTMLElement;
    expect(within(card).queryByRole('button', { name: '시험 공용 블록 대상 고르기' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: '시험 퇴각 대상 고르기' }));

    const list = screen.getByRole('list', { name: '대상 후보' });
    const offered = within(list)
      .getAllByRole('button')
      .map((button) => button.textContent);
    // The striker, then the special (the assist too); no 보스, gimmick or written-in one.
    expect(offered).toEqual(['시험학생일', '시험학생이(수영복)']);
    expect(screen.queryByRole('textbox', { name: '직접 입력' })).toBeNull();
    await act(async () => {
      fireEvent.click(within(list).getByRole('button', { name: /시험학생이\(수영복\)/ }));
    });
    const block = card.querySelector('[data-focus="block-r1"]') as HTMLElement;
    expect(block.textContent).toContain('시험 퇴각, 대상 시험학생이(수영복)');
    expect(document.activeElement).toBe(block);
    expect(
      within(card).getByRole('button', { name: '시험 퇴각 대상 시험학생이(수영복) 빼기' }),
    ).toBeTruthy();
  });

  // Spec 6.3 "Second target of an EX block", direction.md 56.3: a tag of targetCount 2.
  it('takes two targets on an EX whose tag takes two, with a "−" each', async () => {
    const two = structuredClone(EXAMPLE);
    two.parties[0].members.push(
      { slot: 'striker2', studentId: 10004, assist: false },
      { slot: 'striker3', studentId: 10005, assist: false },
      { slot: 'striker4', studentId: 10006, assist: false },
    );
    const first = two.parties[0].steps[0];
    if (first.kind !== 'card') throw new Error('s1 is a card');
    first.blocks.push(
      {
        type: 'ex',
        id: 't1',
        studentId: 10004,
        exTagId: 803,
        target: { kind: 'student', studentId: 10001 },
        secondTarget: { kind: 'student', studentId: 10005 },
      },
      { type: 'ex', id: 't2', studentId: 10004, exTagId: 803, target: { kind: 'boss' } },
    );
    editServer(
      {},
      editResponse(two, {
        exTags: [
          {
            id: 803,
            name: '지정',
            mark: 'designate',
            number: null,
            modeState: null,
            order: 3,
            targetCount: 2,
          },
        ],
      }),
    );
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const card = document.getElementById('card-s1') as HTMLElement;
    const block = card.querySelector('[data-focus="block-t1"]') as HTMLElement;
    const tool = (name: string) => within(card).queryByRole('button', { name });
    expect(block.textContent).toContain('EX 지정 시험학생사, 대상 시험학생일, 시험학생오');
    // A boss saved before gets no second place.
    expect(tool('EX 지정 시험학생사 대상 보스 빼기')).toBeTruthy();
    expect(within(card).queryAllByRole('button', { name: /두 번째 대상 고르기/ })).toHaveLength(0);

    // The first out: the second takes its place, and the focus goes to the "−" left.
    await act(async () => {
      fireEvent.click(tool('EX 지정 시험학생사 대상 시험학생일 빼기') as HTMLElement);
    });
    expect(block.textContent).toContain('EX 지정 시험학생사, 대상 시험학생오');
    expect(document.activeElement).toBe(tool('EX 지정 시험학생사 대상 시험학생오 빼기'));

    // The second "+" opens the picker with the one set pressed; the next press applies both.
    const add = tool('EX 지정 시험학생사 두 번째 대상 고르기') as HTMLElement;
    expect(add.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(add);
    const list = screen.getByRole('list', { name: '대상 후보' });
    expect(
      within(list)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['시험학생일', '시험학생사', '시험학생오', '시험학생육']);
    expect(
      within(list).getByRole('button', { name: '시험학생오' }).getAttribute('aria-pressed'),
    ).toBe('true');
    await act(async () => {
      fireEvent.click(within(list).getByRole('button', { name: '시험학생육' }));
    });
    expect(screen.queryByRole('list', { name: '대상 후보' })).toBeNull();
    expect(block.textContent).toContain('EX 지정 시험학생사, 대상 시험학생오, 시험학생육');

    // The second out: the focus goes to the first's "−".
    await act(async () => {
      fireEvent.click(tool('EX 지정 시험학생사 대상 시험학생육 빼기') as HTMLElement);
    });
    expect(document.activeElement).toBe(tool('EX 지정 시험학생사 대상 시험학생오 빼기'));
    // The last out: the focus goes to the "+".
    await act(async () => {
      fireEvent.click(tool('EX 지정 시험학생사 대상 시험학생오 빼기') as HTMLElement);
    });
    expect(document.activeElement).toBe(tool('EX 지정 시험학생사 대상 고르기'));
  });

  // Spec 6.3, direction.md 56.3: the first "+" of a two-target tag picks both in one opening, and
  // one undo takes both out; 「1명으로 정하기」 sets one.
  it('picks two targets from the first "+", undone in one step, or one with 1명으로 정하기', async () => {
    const two = structuredClone(EXAMPLE);
    two.parties[0].members.push(
      { slot: 'striker2', studentId: 10004, assist: false },
      { slot: 'striker3', studentId: 10005, assist: false },
    );
    const first = two.parties[0].steps[0];
    if (first.kind !== 'card') throw new Error('s1 is a card');
    first.blocks.push(
      { type: 'ex', id: 't1', studentId: 10004, exTagId: 803 },
      { type: 'ex', id: 't2', studentId: 10004, exTagId: 803 },
    );
    editServer(
      {},
      editResponse(two, {
        exTags: [
          {
            id: 803,
            name: '지정',
            mark: 'designate',
            number: null,
            modeState: null,
            order: 3,
            targetCount: 2,
          },
        ],
      }),
    );
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const card = document.getElementById('card-s1') as HTMLElement;
    const spoken = (id: string) =>
      (card.querySelector(`[data-focus="block-${id}"]`) as HTMLElement).textContent;
    const [add1, add2] = within(card).getAllByRole('button', {
      name: 'EX 지정 시험학생사 대상 고르기',
    });
    const pick = async (name: string) => {
      const list = screen.getByRole('list', { name: '대상 후보' });
      await act(async () => {
        fireEvent.click(within(list).getByRole('button', { name }));
      });
    };

    fireEvent.click(add1);
    expect(document.querySelector('.picker-count')?.textContent).toBe('0/2');
    await pick('시험학생오');
    await pick('시험학생일');
    expect(spoken('t1')).toContain('EX 지정 시험학생사, 대상 시험학생오, 시험학생일');
    // One undo step for both.
    await act(async () => {
      fireEvent.click(
        within(card.closest('.steps-box') as HTMLElement).getByRole('button', {
          name: '실행 취소',
        }),
      );
    });
    expect(spoken('t1')).not.toContain('대상');

    fireEvent.click(add2);
    await pick('시험학생일');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '1명으로 정하기' }));
    });
    expect(screen.queryByRole('list', { name: '대상 후보' })).toBeNull();
    expect(spoken('t2')).toContain('EX 지정 시험학생사, 대상 시험학생일');
    expect(spoken('t2')).not.toContain('시험학생일,');
  });

  it('saves, and says so', async () => {
    const server = serveExample({
      [PUT]: savedAnswer(4),
    });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
    const body = puts(server.sent)[0].body as { revision: number; tactic: { title: string } };
    expect(body.revision).toBe(3);
    expect(body.tactic.title).toBe('새 제목');
  });

  // direction.md 5.8: the bar's polite line goes "저장하는 중" and then quiet. Never the unsaved
  // line in between, or a screen reader hears it right after the save.
  it('never says the unsaved line between 저장하는 중 and the saved notice', async () => {
    serveExample({ [PUT]: savedAnswer(4) });
    await openEditor();
    typeTitle('새 제목');
    const spoken = recordPolite();

    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    await act(() => settle());
    // Before: the unsaved line. Then the save's line, then nothing: the notice tells the rest.
    expect(spoken.stop()).toEqual(['저장하지 않은 편집 내용이 있습니다', '저장하는 중']);
  });

  // After a save that did not go through, the edits are still unsaved: the line says so again.
  it.each([
    ['refused', () => rejection(400, { code: 'tacticRejected', errors: [] })],
    ['conflict', () => rejection(409, { code: 'revisionConflict', currentRevision: 5 })],
    ['failed', () => new Response('', { status: 502 })],
  ])('says the unsaved line again after a %s save', async (_, answer) => {
    serveExample({ [PUT]: answer });
    await openEditor();
    typeTitle('새 제목');
    const spoken = recordPolite();

    fireEvent.click(saveButton());
    await act(() => settle());
    expect(spoken.stop()).toEqual([
      '저장하지 않은 편집 내용이 있습니다',
      '저장하는 중',
      '저장하지 않은 편집 내용이 있습니다',
    ]);
  });

  // direction.md 5.8 "Edit bar buttons" and 29.1: the yellow final, off while nothing is unsaved.
  it('keeps 저장 off with its hint while nothing is unsaved, and a press then sends nothing', async () => {
    const server = serveExample({ [PUT]: savedAnswer(4) });
    await openEditor();
    const hint = () => {
      const id = saveButton().getAttribute('aria-describedby');
      return id === null ? null : document.getElementById(id)?.textContent;
    };
    expect(saveButton().classList).toContain('ig-final');
    expect(isOff(saveButton())).toBe(true);
    expect(hint()).toBe('저장할 편집 내용이 없습니다.');

    await act(async () => {
      fireEvent.click(saveButton());
      await settle();
    });
    expect(puts(server.sent)).toEqual([]);
    expect(toastTexts()).not.toContain('저장했습니다.');

    const original = screen.getByRole<HTMLInputElement>('textbox', { name: '택틱 제목' }).value;
    typeTitle('새 제목');
    expect(isOff(saveButton())).toBe(false);
    expect(hint()).toBeNull();
    // Typed back to the saved title: nothing to save again.
    typeTitle(original);
    expect(isOff(saveButton())).toBe(true);
    typeTitle('새 제목');
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    expect(puts(server.sent)).toHaveLength(1);
    expect(isOff(saveButton())).toBe(true);
    expect(hint()).toBe('저장할 편집 내용이 없습니다.');
  });

  // Spec 8: an emptied title is saved as "{boss name} 택틱", and the field shows what was saved.
  it.each(['', '   '])('shows the temporary name after saving the title %j', async (empty) => {
    serveExample({ [PUT]: savedAnswer(4) });
    await openEditor();
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: '택틱 제목' });
    expect(field.placeholder).toBe(`비우면 '${EDIT_BOSS.name} 택틱'으로 저장됩니다.`);

    typeTitle(empty);
    expect(screen.getByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    expect(field.value).toBe(`${EDIT_BOSS.name} 택틱`);
    expect(document.title).toBe(`${EDIT_BOSS.name} 택틱 편집 · 몰루 아카이브`);
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
  });

  it('keeps a title typed while the save of the emptied one was on its way', async () => {
    const save = heldAnswer();
    const server = serveExample({ [PUT]: save.answer });
    await openEditor();

    typeTitle('');
    fireEvent.click(saveButton());
    // Typed once the save is on its way with the empty title.
    await act(() => settle());
    expect((puts(server.sent)[0].body as { tactic: { title: string } }).tactic.title).toBe('');
    typeTitle('그사이 쓴 제목');
    await act(async () => {
      save.release(
        Response.json({
          revision: 4,
          updatedAt: '2026-11-28T02:00:00Z',
          title: '시험 보스 택틱',
          droppedPictureIds: [],
        }),
      );
      await settle();
    });
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: '택틱 제목' }).value).toBe(
      '그사이 쓴 제목',
    );
    expect(await screen.findByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
  });

  // Spec 6.3 "Starting HP", 6.5: two optional numbers, and the score and clear time as text.
  it('saves the starting HP as bars and ten thousands, the score and the party clear time as text', async () => {
    const server = serveExample({
      [PUT]: savedAnswer(4),
    });
    await openEditor();

    const bars = screen.getByRole('textbox', { name: '줄' }) as HTMLInputElement;
    const man = screen.getByRole('textbox', { name: '만' }) as HTMLInputElement;
    expect([bars.value, man.value]).toEqual(['111', '1000']);
    fireEvent.change(bars, { target: { value: '' } });
    fireEvent.change(man, { target: { value: '3800.5' } });
    expect(screen.queryByRole('textbox', { name: '원작자' })).toBeNull();
    fireEvent.change(screen.getByRole('textbox', { name: '점수' }), { target: { value: '4006+' } });
    fireEvent.change(screen.getByRole('textbox', { name: /클리어 타임$/ }), {
      target: { value: '약 3분' },
    });
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));

    const sent = puts(server.sent)[0].body as {
      tactic: { document: TacticDocument } & Record<string, unknown>;
    };
    expect(sent.tactic.document.schemaVersion).toBe(2);
    expect(sent.tactic.document.parties[0].startHp).toEqual({ man: 3800.5 });
    expect(sent.tactic.score).toBe('4006+');
    expect(sent.tactic.document.parties[0].clearTime).toBe('약 3분');
    expect(sent.tactic).not.toHaveProperty('clearTime');
    expect(sent.tactic).not.toHaveProperty('originalAuthor');
  });

  it('takes the starting HP away when both fields are emptied', async () => {
    const server = serveExample({
      [PUT]: savedAnswer(4),
    });
    await openEditor();

    fireEvent.change(screen.getByRole('textbox', { name: '줄' }), { target: { value: '' } });
    fireEvent.change(screen.getByRole('textbox', { name: '만' }), { target: { value: ' ' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    const sent = puts(server.sent)[0].body as { tactic: { document: TacticDocument } };
    expect(sent.tactic.document.parties[0]).not.toHaveProperty('startHp');
  });

  it('lists what the server refused', async () => {
    serveExample({
      [PUT]: () =>
        rejection(400, {
          code: 'tacticRejected',
          errors: [{ path: '/videoUrl', reason: 'invalidVideoUrl' }],
        }),
    });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    expect(await screen.findByText('수정할 곳이 있어 저장하지 못했습니다. 1곳')).toBeTruthy();
    expect(screen.getByRole('alert').querySelectorAll('li').length).toBe(1);
    // The panel is far above a scrolled "저장": the focus goes to it.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('alert')));
    expect(screen.getByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
  });

  it('shows the conflict after a 409, and again on the next save after 내 편집 내용 남기기', async () => {
    const server = serveExample({
      [PUT]: () => rejection(409, { code: 'revisionConflict', currentRevision: 5 }),
    });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    const reload = await screen.findByRole('button', { name: '다시 불러오기' });
    await waitFor(() => expect(document.activeElement).toBe(reload));
    // The partner first, the yes on the right (direction.md 5.2a).
    expect(
      [...(reload.parentElement?.querySelectorAll('button') ?? [])].map((each) => each.textContent),
    ).toEqual(['내 편집 내용 남기기', '다시 불러오기']);

    fireEvent.click(screen.getByRole('button', { name: '내 편집 내용 남기기' }));
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull();
    expect((screen.getByRole('textbox', { name: '택틱 제목' }) as HTMLInputElement).value).toBe(
      '새 제목',
    );

    // The queue drops a write over the old revision: no second PUT, the same panel.
    saveButton().focus();
    fireEvent.click(saveButton());
    const again = await screen.findByRole('button', { name: '다시 불러오기' });
    await waitFor(() => expect(document.activeElement).toBe(again));
    expect(puts(server.sent).length).toBe(1);
    expect(screen.queryByText(/저장하지 못했습니다/)).toBeNull();
  });

  it('reloads after a conflict, and the next save goes over the new revision', async () => {
    // The first load has revision 3; the reload after the conflict has 5.
    const loads = () => server.requests().filter((each) => each.endsWith('/T1/edit')).length;
    const server = serveExample({
      [PUT]: (request) =>
        puts(server.sent).length === 1
          ? rejection(409, { code: 'revisionConflict', currentRevision: 5 })
          : savedAnswer(6)(request),
      'GET /api/v1/tactics/T1/edit': () =>
        Response.json(editResponse(EXAMPLE, { revision: loads() === 1 ? 3 : 5 })),
    });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));
    const confirm = screen.getByRole('dialog', { name: '다시 불러오기' });
    fireEvent.click(within(confirm).getByRole('button', { name: '다시 불러오기' }));
    await settle();

    expect((screen.getByRole('textbox', { name: '택틱 제목' }) as HTMLInputElement).value).toBe(
      '시험 택틱',
    );
    typeTitle('다시 쓴 제목');
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    expect((puts(server.sent)[1].body as { revision: number }).revision).toBe(5);
  });

  it('ends the session on a 401', async () => {
    serveExample({ [PUT]: () => problem(401, 'unauthenticated') });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    // The session ended on the page: home, with the notice and 로그인 opening the popup (spec 7).
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    const login = await within(screen.getByRole('main')).findByRole('button', { name: '로그인' });
    expect(login.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('leaves the editor when the tactic is no longer the author’s', async () => {
    serveExample({ [PUT]: () => problem(403, 'notAuthor') });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    expect(
      await screen.findByRole('heading', { name: '이 택틱을 수정할 수 없습니다' }),
    ).toBeTruthy();
  });

  it("shows the lists' failure over a boss gimmicks 404 that came first", async () => {
    const students = heldAnswer();
    serveExample({
      'GET /api/v1/students': students.answer,
      'GET /api/v1/bosses/e2e-boss/gimmicks': () => problem(404),
    });
    render(<App router={createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] })} />);
    await act(() => settle());
    await act(async () => {
      students.release(problem(500));
      await settle();
    });

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      '택틱을 불러오지 못했습니다',
    );
  });

  it('loads again from 다시 불러오기, and puts the focus on 저장', async () => {
    let reads = 0;
    serveExample({
      'GET /api/v1/students': () =>
        reads++ === 0 ? problem(500) : Response.json({ students: [], anyReleasedOn: true }),
    });
    render(<App router={createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] })} />);

    const retry = await screen.findByRole('button', { name: '다시 불러오기' });
    fireEvent.click(retry);

    await screen.findByRole('textbox', { name: '택틱 제목' });
    await waitFor(() => expect(document.activeElement).toBe(saveButton()));
  });

  it('puts the focus on the h1 when 다시 불러오기 finds the tactic gone', async () => {
    let reads = 0;
    serveExample({
      'GET /api/v1/tactics/T1/edit': () =>
        reads++ === 0 ? problem(500) : problem(404, 'tacticNotFound'),
    });
    render(<App router={createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] })} />);

    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));

    const gone = await screen.findByRole('heading', { name: '없는 택틱입니다' });
    await waitFor(() => expect(document.activeElement).toBe(gone));
  });

  it('says that the tactic is gone on a 404', async () => {
    serveExample({ [PUT]: () => problem(404, 'tacticNotFound') });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    await settle();
    expect(screen.queryByRole('textbox', { name: '택틱 제목' })).toBeNull();
  });

  it('keeps the edits when the save fails otherwise', async () => {
    serveExample({ [PUT]: () => new Response('', { status: 502 }) });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    await settle();
    const failed = screen.getByText('저장하지 못했습니다. 잠시 뒤 다시 저장해 주세요.');
    // An error toast (65.5 "From 2027-01-02"), no panel; the focus is not moved to it.
    expect(failed.closest('.toast.is-error')).not.toBeNull();
    expect(document.querySelector('.editor-panel')).toBeNull();
    expect(document.activeElement?.closest('.toast')).toBeNull();
    expect(screen.getByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
  });

  // The write limits (spec 11.4): a pressed save over them says how long to wait.
  it('says how long to wait when a pressed save is over the write limits', async () => {
    serveExample({
      [PUT]: () =>
        new Response(JSON.stringify({ status: 429, code: 'tooManyRequests' }), {
          status: 429,
          headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '30' },
        }),
    });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    await settle();
    expect(
      screen.getByText('저장하지 못했습니다. 요청이 많습니다. 30초 뒤에 다시 해 주세요.'),
    ).toBeTruthy();
  });

  it('has no delete: it is at the end of the read screen (direction.md 29.7)', async () => {
    serveExample();
    await openEditor();
    expect(screen.queryByRole('button', { name: '택틱 삭제' })).toBeNull();
    expect(screen.queryByRole('heading', { name: '택틱 삭제' })).toBeNull();
  });

  it('asks before a move by the router leaves edits not saved', async () => {
    serveExample();
    const router = await openEditor();

    // Nothing changed: the move goes.
    await act(() => router.navigate('/me'));
    expect(router.state.location.pathname).toBe('/me');
    await act(() => router.navigate('/tactics/T1/edit'));
    await screen.findByRole('textbox', { name: '택틱 제목' });

    typeTitle('새 제목');
    await act(() => router.navigate('/'));
    const dialog = screen.getByRole('dialog', { name: '편집기에서 나갈까요?' });
    fireEvent.click(within(dialog).getByRole('button', { name: '계속 편집' }));
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');

    await leaveEditor(router);
    await settle();
    expect(router.state.location.pathname).toBe('/');
  });

  it('gives the focus back to the menu button after 계속 편집 on an item of the drawer', async () => {
    serveExample();
    const router = await openEditor();
    typeTitle('새 제목');
    const header = screen.getByRole('banner');
    const toggle = within(header).getByRole('button', { name: '메뉴' });
    fireEvent.click(toggle);
    const item = within(screen.getByRole('dialog', { name: '메뉴' })).getByRole('link', {
      name: '내 택틱',
    });
    item.focus();

    await act(async () => {
      fireEvent.click(item);
    });
    const dialog = screen.getByRole('dialog', { name: '편집기에서 나갈까요?' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(within(dialog).getByRole('button', { name: '계속 편집' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');
    expect(document.activeElement).toBe(toggle);
  });

  it.each([
    ['the sidebar', false, () => document.querySelector('.frame-side') as HTMLElement],
    ['the drawer', true, () => document.querySelector('.frame-drawer-dialog') as HTMLElement],
  ])('asks before 로그아웃 of %s leaves edits not saved', async (_, drawer, place) => {
    const { sent } = serveExample({ 'POST /logout': () => new Response(null, { status: 204 }) });
    const router = await openEditor();
    if (drawer) {
      fireEvent.click(within(screen.getByRole('banner')).getByRole('button', { name: '메뉴' }));
    }
    const logout = () => within(place()).getByRole('button', { name: '로그아웃' });
    const logouts = () => sent.filter((request) => request.url === '/logout');
    typeTitle('새 제목');

    // 계속 편집: no logout, the editor as it was, the focus back on 로그아웃.
    logout().focus();
    await act(async () => {
      fireEvent.click(logout());
    });
    let dialog = screen.getByRole('dialog', { name: '편집기에서 나갈까요?' });
    expect(within(dialog).getByText(/저장하지 않은 편집 내용이 있습니다./)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '계속 편집' }));
    await act(() => settle());
    expect(screen.queryByRole('dialog', { name: '편집기에서 나갈까요?' })).toBeNull();
    expect(logouts()).toEqual([]);
    expect((screen.getByRole('textbox', { name: '택틱 제목' }) as HTMLInputElement).value).toBe(
      '새 제목',
    );
    expect(document.activeElement).toBe(logout());

    // 떠나기: the logout goes on, and the visitor goes home.
    await act(async () => {
      fireEvent.click(logout());
    });
    dialog = screen.getByRole('dialog', { name: '편집기에서 나갈까요?' });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: '나가기' }));
      await settle();
    });
    expect(logouts()).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: '편집기에서 나갈까요?' })).toBeNull();
    expect(router.state.location.pathname).toBe('/');
  });

  it('logs out at once from the editor with nothing to lose', async () => {
    const { sent } = serveExample({ 'POST /logout': () => new Response(null, { status: 204 }) });
    const router = await openEditor();
    const sidebar = document.querySelector('.frame-side') as HTMLElement;

    await act(async () => {
      fireEvent.click(within(sidebar).getByRole('button', { name: '로그아웃' }));
      await settle();
    });

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sent.filter((request) => request.url === '/logout')).toHaveLength(1);
    expect(router.state.location.pathname).toBe('/');
  });

  it('holds a reload or a closed tab while edits are not saved', async () => {
    serveExample();
    await openEditor();

    const before = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(false);

    typeTitle('새 제목');
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(true);
  });
});

describe('EditorPage palette: the boss gimmicks', () => {
  const BOSS_URL = 'GET /api/v1/bosses/e2e-boss/gimmicks';
  const OTHER_URL = 'GET /api/v1/bosses/other-boss/gimmicks';
  const OTHER_BOSS = { ...EDIT_BOSS, key: 'other-boss', name: '다른 보스' };

  function gimmick(id: number, name: string, changes: Partial<Gimmick> = {}): Gimmick {
    return {
      id,
      name,
      active: true,
      arrowBefore: false,
      category: null,
      displayOrder: id,
      playerAction: false,
      studentTarget: false,
      ...changes,
    };
  }

  // In the server's display order. 32 is the one the example's document uses.
  const OF_THE_BOSS = [
    gimmick(105, '시험 장치', { playerAction: true, arrowBefore: true }),
    gimmick(32, '시험 부위', { active: false }),
    gimmick(104, '시험 바람'),
  ];
  const listOf = (gimmicks: Gimmick[]) => () => Response.json({ gimmicks });
  const palette = () => screen.getByRole('complementary', { name: '블록 추가' });
  const group = (name: string) => within(palette()).getByRole('group', { name });
  const customInput = () =>
    within(palette()).getByRole('textbox', { name: '직접 입력 블록 내용' }) as HTMLInputElement;
  const note = () => group('보스 기믹').querySelector('.palette-note')?.textContent ?? null;

  it('puts the boss’s gimmicks that are on before the common blocks', async () => {
    serveExample({ [BOSS_URL]: listOf(OF_THE_BOSS) });
    await openEditor();

    const groups = within(palette())
      .getAllByRole('group')
      .map((each) => document.getElementById(each.getAttribute('aria-labelledby') ?? ''))
      .map((label) => label?.firstChild?.textContent);
    expect(groups).toEqual(['EX 스킬', '기본 스킬', '보스 기믹', '공용 블록', '직접 입력']);
    // The server's order; the switched-off 32 is not offered.
    const chips = within(group('보스 기믹')).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual([
      '플레이어 조작, 시험 장치',
      '시험 바람',
    ]);
    expect(note()).toBeNull();
  });

  it('draws "grip hand name" in both groups, reads it as the block does, and puts it', async () => {
    editServer({ [BOSS_URL]: listOf(OF_THE_BOSS) }, editResponse(EXAMPLE), [
      gimmick(7, '시험 조작 공용', { playerAction: true }),
    ]);
    await openEditor();

    const device = within(palette()).getByRole('button', { name: /^플레이어 조작, ?시험 장치$/ });
    // The leading arrow is off (direction.md 32.9): the grip's dots, then the hand.
    const drawn = [...device.querySelectorAll('[aria-hidden="true"]')].map((each) => [
      each.tagName,
      each.getAttribute('class'),
    ]);
    expect(drawn).toEqual([
      ['svg', null],
      ['SPAN', 'player-hand'],
    ]);
    expect(
      within(group('공용 블록')).getByRole('button', { name: /^플레이어 조작, ?시험 조작 공용$/ }),
    ).toBeTruthy();
    expect(
      within(group('보스 기믹'))
        .getByRole('button', { name: '시험 바람' })
        .querySelector('.player-hand'),
    ).toBeNull();

    // A press puts the block at the end of the chosen card.
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    const card = document.getElementById('card-s1') as HTMLElement;
    const before = card.querySelectorAll('.block').length;
    fireEvent.click(device);
    const blocks = card.querySelectorAll('.block');
    expect(blocks.length).toBe(before + 1);
    expect(blocks[before].className).not.toContain('has-arrow');
    expect(blocks[before].textContent).toContain('시험 장치');
  });

  it('turns the chips and the written-in field off without a chosen card', async () => {
    serveExample({ [BOSS_URL]: listOf(OF_THE_BOSS) });
    await openEditor();

    const why = within(palette()).getByText(
      '카드를 고르면 눌러서 추가할 수 있습니다. 끌어서 카드 안이나 카드 사이에 놓을 수도 있습니다.',
    );
    const chips = within(group('보스 기믹')).getAllByRole('button');
    for (const control of [...chips, customInput()]) {
      expect(isOff(control)).toBe(true);
      expect(control.getAttribute('aria-describedby')).toBe(why.id);
    }
    expect(customInput().readOnly).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
    expect(isOff(customInput())).toBe(false);
    expect(customInput().readOnly).toBe(false);
    expect(customInput().getAttribute('aria-describedby')).toBeNull();
  });

  it.each([
    ['no gimmick', []],
    ['only switched-off ones', [gimmick(32, '시험 부위', { active: false })]],
  ])('says so for a boss with %s, with the way to the written-in field', async (_, list) => {
    serveExample({ [BOSS_URL]: listOf(list) });
    await openEditor();

    expect(note()).toBe('이 보스의 기믹은 아직 없습니다. 직접 입력으로 추가해 주세요.');
    // On without a chosen card too: the off field says why.
    const link = within(group('보스 기믹')).getByRole('button', { name: '직접 입력' });
    expect(isOff(link)).toBe(false);
    fireEvent.click(link);
    expect(document.activeElement).toBe(customInput());
  });

  it('shows no gimmick of the boss before while the new list comes, and says when it did not', async () => {
    const held = heldAnswer();
    serveExample({
      [BOSS_URL]: listOf(OF_THE_BOSS),
      'GET /api/v1/bosses': () => Response.json({ bosses: [EDIT_BOSS, OTHER_BOSS] }),
      [OTHER_URL]: held.answer,
    });
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '보스 조건 바꾸기' }));
    const dialog = screen.getByRole('dialog', { name: '보스 조건 바꾸기' });
    pickBoss(dialog, '다른 보스');
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));

    expect(note()).toBe('보스 기믹을 불러오는 중입니다.');
    expect(within(group('보스 기믹')).queryAllByRole('button')).toEqual([]);

    await act(async () => {
      held.release(problem(500));
      await settle();
    });
    expect(note()).toBe(
      '보스 기믹을 불러오지 못했습니다. 직접 입력으로 추가하거나, 저장한 뒤 화면을 새로 고쳐 주세요.',
    );
  });

  it('puts the new boss’s gimmicks once its list comes', async () => {
    const held = heldAnswer();
    serveExample({
      [BOSS_URL]: listOf(OF_THE_BOSS),
      'GET /api/v1/bosses': () => Response.json({ bosses: [EDIT_BOSS, OTHER_BOSS] }),
      [OTHER_URL]: held.answer,
    });
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '보스 조건 바꾸기' }));
    const dialog = screen.getByRole('dialog', { name: '보스 조건 바꾸기' });
    pickBoss(dialog, '다른 보스');
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));

    await act(async () => {
      held.release(Response.json({ gimmicks: [gimmick(41, '다른 보스 장치')] }));
      await settle();
    });
    const chips = within(group('보스 기믹')).getAllByRole('button');
    expect(chips.map((chip) => chip.textContent)).toEqual(['다른 보스 장치']);
    expect(note()).toBeNull();
  });

  // Spec 8: a boss change renames the old boss's temporary name; the field shows the new one.
  it('shows the new boss’s temporary name after the boss change is saved', async () => {
    const base = editResponse(EXAMPLE);
    const server = editServer(
      {
        [BOSS_URL]: listOf(OF_THE_BOSS),
        'GET /api/v1/bosses': () => Response.json({ bosses: [EDIT_BOSS, OTHER_BOSS] }),
        [OTHER_URL]: listOf([]),
        [PUT]: (request) => {
          const sent = (request.body as { tactic: { title: string; bossKey: string } }).tactic;
          const renamed =
            sent.bossKey === OTHER_BOSS.key && sent.title === `${EDIT_BOSS.name} 택틱`
              ? `${OTHER_BOSS.name} 택틱`
              : sent.title;
          return Response.json({
            revision: 4,
            updatedAt: '2026-11-28T02:00:00Z',
            title: renamed,
            droppedPictureIds: [],
          });
        },
      },
      { ...base, tactic: { ...base.tactic, title: `${EDIT_BOSS.name} 택틱` } },
    );
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '보스 조건 바꾸기' }));
    const dialog = screen.getByRole('dialog', { name: '보스 조건 바꾸기' });
    pickBoss(dialog, '다른 보스');
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
    await act(() => settle());
    fireEvent.click(saveButton());

    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    const sent = puts(server.sent)[0].body as { tactic: { title: string; bossKey: string } };
    expect(sent.tactic).toMatchObject({ title: '시험 보스 택틱', bossKey: 'other-boss' });
    const field = screen.getByRole<HTMLInputElement>('textbox', { name: '택틱 제목' });
    expect(field.value).toBe('다른 보스 택틱');
    expect(field.placeholder).toBe("비우면 '다른 보스 택틱'으로 저장됩니다.");
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
  });
});

describe('EditorPage with nothing yet', () => {
  it('starts from one empty party', async () => {
    editServer({}, editResponse(EMPTY_DOCUMENT));
    await openEditor();

    expect(screen.getByRole('tab', { name: '파티1' })).toBeTruthy();
  });
});

// Plan step 9, section 6, test 8 (the autosave's part): the state lines, the draft the editor
// opens with and the way back, and what a write in the background does to the screen.
describe('EditorPage with the automatic draft', () => {
  /** The editor over a server that keeps the tactic, so that drafts and saves really land. */
  function serveStore(
    changes: Partial<ReturnType<typeof editResponse>> = {},
    routes: Parameters<typeof editServer>[0] = {},
    document: TacticDocument = EXAMPLE,
  ) {
    const base = editResponse(document, changes);
    const store = tacticStore(base.tactic);
    store.row.draft = base.draft;
    store.row.draftSavedAt = base.draftSavedAt ?? null;
    // The editor's reads, with the store's writes and its tactic to edit over them.
    const stored = globalThis.fetch;
    editServer(routes, base);
    const loaded = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      return url.startsWith('/api/v1/tactics/T1') ? stored(input, init) : loaded(input, init);
    });
    return store;
  }

  /** From here the clock moves only when the test says so. */
  const holdClock = () =>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: false });

  async function wait(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
    });
  }

  const lines = () =>
    [...document.querySelectorAll('.editor-state > span')]
      .map((each) => each.textContent)
      .filter((text) => text !== '');
  /** The quiet line of the saved content, saved 2026-11-27 14:07 in Seoul (direction.md 5.8). */
  const OPENED_LINE = expect.stringMatching(/^저장됨 .*2026\.11\.27 14:07$/);
  const DRAFT_AT = '2026-11-28T05:05:00Z';
  const DRAFTED = {
    draft: draftOf({ ...editResponse(EXAMPLE).tactic, title: '초안 제목' }) as never,
    draftSavedAt: DRAFT_AT,
  };

  it('says nothing at first, then waits, sends and says when it kept the draft', async () => {
    const store = serveStore();
    await openEditor();
    expect(lines()).toEqual([OPENED_LINE]);

    holdClock();
    typeTitle('새 제목');
    expect(lines()).toEqual(['저장하지 않은 편집 내용이 있습니다', '임시저장 전']);
    store.hold();
    await wait(2_000);
    expect(lines()).toEqual(['저장하지 않은 편집 내용이 있습니다', '임시저장하는 중']);
    expect(isOff(saveButton())).toBe(false);
    store.release();
    await wait(0);
    expect(lines()[1]).toMatch(/^임시저장됨 .*14:05$/);
    expect(store.writes()).toEqual(['draft 새 제목 @3']);

    fireEvent.click(saveButton());
    await wait(0);
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatch(/^저장됨 .*14:05$/);
    // Until the next edit.
    typeTitle('또');
    expect(lines()).toEqual(['저장하지 않은 편집 내용이 있습니다', '임시저장 전']);
  });

  // A reload or a closed tab (audit 2026-12-18): the draft goes at once, in a request that
  // outlives the page, not after the 2 s pause.
  it.each([
    ['beforeunload', window],
    ['pagehide', window],
    ['visibilitychange', document],
  ] as const)('sends the draft at once, kept alive, on %s', async (type, target) => {
    const store = serveStore();
    const served = globalThis.fetch;
    const drafts: (RequestInit | undefined)[] = [];
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/v1/tactics/T1/draft') drafts.push(init);
      return served(input, init);
    });
    await openEditor();
    holdClock();
    typeTitle('새 제목');

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    target.dispatchEvent(new Event(type, { cancelable: true }));
    hidden.mockRestore();
    await wait(0);

    expect(store.writes()).toEqual(['draft 새 제목 @3']);
    expect(drafts.map((init) => init?.keepalive)).toEqual([true]);
  });

  it('tells a failed draft in a live region of its own', async () => {
    const store = serveStore();
    await openEditor();
    holdClock();
    store.troubles.push(500);
    typeTitle('새 제목');
    await wait(2_000);

    const failed = screen.getByText('임시저장하지 못했습니다. 10초 뒤 다시 합니다');
    expect(failed.getAttribute('aria-live')).toBe('polite');
    expect(failed.className).toBe('draft-failed');
  });

  // Spec 6.1 and 14 item 79, direction.md 5.8 "Draft notice" (from 2026-12-06).
  const titleBox = () => screen.getByRole('textbox', { name: '택틱 제목' }) as HTMLInputElement;
  const notice = () => document.querySelector<HTMLElement>('.draft-notice');
  const noticeText = () => notice()?.querySelector('.draft-text')?.textContent;
  const noticeButtons = () =>
    [...(notice()?.querySelectorAll('.draft-actions button') ?? [])].map(
      (each) => each.textContent,
    );
  const OFFER =
    /^2026년 11월 28일 14:05에 저장하지 않은 편집 내용이 있습니다\. 아래는 저장된 내용입니다\. 이어서 편집할지 버릴지 선택하면 편집할 수 있습니다\.$/;
  const HINT =
    '먼저 이어서 편집 또는 버리기를 선택해 주세요. 저장된 내용은 미리보기로 볼 수 있습니다.';
  /** Lets the answers that are ready reach the screen, whether the clock is held or not. */
  const flush = () =>
    act(async () => {
      for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
    });
  const press = async (name: string) => {
    fireEvent.click(screen.getByRole('button', { name }));
    await flush();
  };
  async function confirmDiscard() {
    await press('버리기');
    const dialog = screen.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
    fireEvent.click(within(dialog).getByRole('button', { name: '버리기' }));
    await flush();
  }

  it('opens the saved content with the offer above it, locked, and sends nothing', async () => {
    const store = serveStore(DRAFTED);
    const router = await openEditor();
    expect(titleBox().value).toBe('시험 택틱');
    expect(noticeText()).toMatch(OFFER);
    expect(noticeButtons()).toEqual(['버리기', '이어서 편집']);
    // direction.md 29.1, 5.2 "Four colours by role": the blue step and the red danger, both compact.
    const [drop, go] = notice()?.querySelectorAll('.draft-actions button') ?? [];
    expect([...go.classList]).toEqual(expect.arrayContaining(['ig-ok', 'is-compact']));
    expect([...drop.classList]).toEqual(expect.arrayContaining(['ig-danger', 'is-compact']));
    expect(notice()?.tagName).toBe('SECTION');
    expect(notice()?.getAttribute('role')).toBeNull();
    expect(screen.getByRole('region', { name: /에 저장하지 않은 편집 내용이 있습니다\.$/ })).toBe(
      notice(),
    );
    // The focus starts on the notice itself, not on a button.
    expect(document.activeElement).toBe(notice());
    expect(lines()).toEqual([OPENED_LINE]);

    // The editing regions are inert; the party tabs, 미리보기 and 공유 are not.
    expect(titleBox().hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.palette-content')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.growth-table')?.hasAttribute('inert')).toBe(true);
    expect(document.querySelector('.growth-scroll')?.closest('[inert]')).toBeNull();
    expect(screen.getAllByRole('tab')[0].closest('[inert]')).toBeNull();
    expect(screen.getByRole('button', { name: '공유 설정' }).closest('[inert]')).toBeNull();
    expect(isOff(saveButton())).toBe(true);
    expect(isOff(screen.getByRole('button', { name: '+ 파티 추가' }))).toBe(true);
    expect(document.querySelector('.editor-lock.is-locked')).not.toBeNull();

    holdClock();
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    // No leave window: nothing is unsaved.
    await act(() => router.navigate('/'));
    expect(screen.queryByRole('dialog', { name: '편집기에서 나갈까요?' })).toBeNull();
    expect(store.writes()).toEqual([]);
  });

  it('ignores changes and saves while locked, as a backstop, and shows the hint', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    holdClock();
    typeTitle('잠긴 채 입력');
    expect(titleBox().value).toBe('시험 택틱');
    // A press inside the inert content, as jsdom does not stop it.
    fireEvent.click(screen.getAllByRole('button', { name: /파티 삭제/ })[0]);
    expect(screen.queryByRole('dialog')).toBeNull();

    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(saveButton());
    expect(document.activeElement).toBe(notice());
    expect(notice()?.querySelector('.draft-hint')?.textContent).toBe(HINT);
    fireEvent.click(screen.getByRole('button', { name: '+ 파티 추가' }));
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    expect(lines()).toEqual([OPENED_LINE]);
  });

  // direction.md 5.8 "Locked editor", variant E (2026-12-06).
  it('puts a chip on the lock whose button does the press while locked, only while locked', async () => {
    serveStore(DRAFTED);
    await openEditor();
    const chip = document.querySelector('.editor-lock.is-locked > .lock-tag .lock-chip');
    expect(chip?.textContent).toBe('저장된 내용 · 읽기 전용 · 선택하러 가기');
    const go = screen.getByRole('button', { name: '선택하러 가기' });
    expect(go.closest('[inert]')).toBeNull();

    (document.activeElement as HTMLElement | null)?.blur();
    expect(notice()?.querySelector('.draft-hint')?.textContent).toBe('');
    fireEvent.click(go);
    expect(document.activeElement).toBe(notice());
    expect(notice()?.querySelector('.draft-hint')?.textContent).toBe(HINT);

    await press('이어서 편집');
    expect(document.querySelector('.lock-tag')).toBeNull();
    expect(screen.queryByRole('button', { name: '선택하러 가기' })).toBeNull();
  });

  it('keeps a hidden h2 right before the folded 택틱 정보 (45)', async () => {
    serveStore(DRAFTED);
    await openEditor();
    const heading = document.querySelector('details.cover')?.previousElementSibling;
    expect(heading?.tagName).toBe('H2');
    expect(heading?.textContent).toBe('택틱 정보');
    expect(heading?.className).toBe('visually-hidden');
  });

  it('keeps a hidden h3 right before the folded 학생 상세 스펙, under the party h2 (45)', async () => {
    serveStore(DRAFTED);
    await openEditor();
    const heading = document.querySelector('details.growth')?.previousElementSibling;
    expect(heading?.tagName).toBe('H3');
    expect(heading?.textContent).toBe('학생 상세 스펙');
    expect(heading?.className).toBe('visually-hidden');
  });

  it('opens and closes the section while locked, with only the table inert (as 택틱 정보)', async () => {
    serveStore(DRAFTED);
    await openEditor();
    expect(
      (document.querySelector('details.growth > summary') as HTMLElement).closest('[inert]'),
    ).toBeNull();
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.click(document.querySelector('details.growth > summary') as HTMLElement);
    await flush();
    expect(document.querySelector<HTMLDetailsElement>('details.growth')?.open).toBe(false);
    // A press on the summary is no press on the lock: no hint, the focus not taken to the notice.
    expect(notice()?.querySelector('.draft-hint')?.textContent).toBe('');
    expect(document.activeElement).not.toBe(notice());
  });

  it('lets 택틱 정보 open and close while locked, with only its fields inert', async () => {
    serveStore(DRAFTED);
    await openEditor();
    const cover = document.querySelector<HTMLDetailsElement>('details.cover');
    const summary = cover?.querySelector('summary');
    expect(summary?.className).toBe('fold-summary');
    expect(summary?.closest('[inert]')).toBeNull();
    expect(cover?.querySelector('.cover-grid')?.hasAttribute('inert')).toBe(true);
    expect(screen.getByLabelText('설명').closest('[inert]')).not.toBeNull();

    (document.activeElement as HTMLElement | null)?.blur();
    expect(cover?.open).toBe(false);
    fireEvent.click(summary as HTMLElement);
    await flush();
    expect(cover?.open).toBe(true);
    // Not a press on the lock: no hint, and the focus stays.
    expect(notice()?.querySelector('.draft-hint')?.textContent).toBe('');
    expect(document.activeElement).not.toBe(notice());
    fireEvent.click(summary as HTMLElement);
    await flush();
    expect(cover?.open).toBe(false);

    await press('이어서 편집');
    expect(document.querySelector('.cover-grid')?.hasAttribute('inert')).toBe(false);
  });

  it('continues the draft with "이어서 편집", sends nothing, then drafts the first edit', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    holdClock();
    await press('이어서 편집');

    expect(titleBox().value).toBe('초안 제목');
    expect(titleBox().hasAttribute('inert')).toBe(false);
    expect(document.querySelector('.editor-lock.is-locked')).toBeNull();
    expect(noticeText()).toBe(
      '임시저장본(2026년 11월 28일 14:05)을 이어서 편집하고 있습니다. 택틱 페이지에는 저장해야 보입니다.',
    );
    expect(noticeButtons()).toEqual(['저장된 내용 보기', '버리기']);
    expect(lines()[0]).toBe('저장하지 않은 편집 내용이 있습니다');
    expect(lines()[1]).toMatch(/^임시저장됨 .*14:05$/);
    expect(screen.getByText('임시저장본을 열었습니다.')).toBeTruthy();
    // Never 저장: a second Enter must not publish the old draft.
    expect(document.activeElement).toBe(notice());
    await wait(60_000);
    expect(store.writes()).toEqual([]);

    typeTitle('초안 고침');
    expect(noticeButtons()).toEqual(['버리기']);
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 초안 고침 @3']);

    await act(async () => {
      fireEvent.click(saveButton());
      await wait(0);
    });
    expect(store.writes()).toEqual(['draft 초안 고침 @3', 'save 초안 고침 @4']);
    expect(notice()).toBeNull();
    expect(store.row.draft).toBeNull();
  });

  it('goes back to the offer with "저장된 내용 보기", before any edit, with no request', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    holdClock();
    await press('이어서 편집');
    await press('저장된 내용 보기');
    expect(titleBox().value).toBe('시험 택틱');
    expect(noticeText()).toMatch(OFFER);
    expect(document.activeElement).toBe(notice());
    expect(lines()).toEqual([OPENED_LINE]);
    await wait(60_000);
    expect(store.writes()).toEqual([]);
  });

  it('asks before "버리기", then empties the draft only once the server has answered', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    await press('버리기');
    const dialog = screen.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
    expect(dialog.querySelector('.dialog-body')?.textContent).toBe(
      '저장하지 않은 편집 내용이 사라지고, 되돌릴 수 없습니다. 저장된 내용은 바뀌지 않습니다.',
    );
    expect(document.activeElement?.textContent).toBe('취소');
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    expect(store.writes()).toEqual([]);
    expect(noticeText()).toMatch(OFFER);

    store.hold();
    await confirmDiscard();
    // Not optimistic: still the offer, its buttons waiting.
    expect(noticeText()).toMatch(OFFER);
    expect(
      [...(notice()?.querySelectorAll('.draft-actions button') ?? [])].every((each) =>
        isOff(each as HTMLElement),
      ),
    ).toBe(true);
    store.release();
    await flush();

    expect(store.writes()).toEqual(['discard @3']);
    expect(store.row.draft).toBeNull();
    expect(notice()).toBeNull();
    expect(toastTexts()).toContain('임시저장본을 버렸습니다.');
    expect(titleBox().hasAttribute('inert')).toBe(false);
    expect(lines()).toEqual([OPENED_LINE]);
    expect(document.activeElement).toBe(saveButton());
  });

  it('says a failed "버리기" in the notice and changes nothing', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    store.troubles.push(500);
    await confirmDiscard();
    // An error toast (65.5), not a line in the notice.
    expect(document.querySelector('.toast.is-error .toast-text')?.textContent).toBe(
      '임시저장본을 버리지 못했습니다. 잠시 뒤 다시 눌러 주세요.',
    );
    expect(within(notice() as HTMLElement).queryByRole('alert')).toBeNull();
    expect(noticeText()).toMatch(OFFER);
    expect(titleBox().hasAttribute('inert')).toBe(true);
    expect(store.row.draft).toEqual(DRAFTED.draft);
  });

  it('takes a failed "버리기" away once a save that works empties the draft', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    await press('이어서 편집');
    store.troubles.push(500);
    await confirmDiscard();
    expect(document.querySelector('.toast.is-error')).not.toBeNull();

    fireEvent.click(saveButton());
    await flush();
    expect(store.row.draft).toBeNull();
    expect(toastTexts()).toContain('저장했습니다.');
    await waitFor(() => expect(document.querySelector('.toast.is-error')).toBeNull());
  });

  it('takes a failed "버리기" away once a lost save is found to have landed', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    await press('이어서 편집');
    store.troubles.push(500);
    await confirmDiscard();
    const failed = () =>
      [...document.querySelectorAll('.toast.is-error .toast-text')].filter((each) =>
        each.textContent?.startsWith('임시저장본을 버리지 못했습니다.'),
      );
    expect(failed()).toHaveLength(1);

    // The save lands but its answer is lost; the next draft meets 409, reads, and finds it ours.
    holdClock();
    typeTitle('저장한 글');
    store.troubles.push('lost');
    fireEvent.click(saveButton());
    await wait(0);
    typeTitle('그 뒤');
    await wait(2_000);
    expect(store.row.tactic.title).toBe('저장한 글');
    // Past the toast's fade out.
    await wait(200);
    expect(failed()).toHaveLength(0);
  });

  it('says how long to wait when "버리기" is over the write limits', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    store.troubles.push({ status: 429, code: 'tooManyRequests', retryAfter: 90 });
    await confirmDiscard();
    expect(document.querySelector('.toast.is-error .toast-text')?.textContent).toBe(
      '임시저장본을 버리지 못했습니다. 요청이 많습니다. 2분 뒤에 다시 해 주세요.',
    );
    expect(store.row.draft).toEqual(DRAFTED.draft);
  });

  it('reads the tactic again when another place wrote it while locked, with no conflict panel', async () => {
    const store = serveStore(DRAFTED);
    const router = await openEditor();
    store.row.revision = 7;
    store.row.draft = draftOf({ ...editResponse(EXAMPLE).tactic, title: '다른 기기 초안' });
    await confirmDiscard();
    await flush();

    // A done toast that stays until 닫기 (65.4, 65.5).
    expect(doneToast()).toMatch(/다른 곳에서 이 택틱이 바뀌어 임시저장본을 버리지 않았습니다\./);
    expect(document.querySelector('.toast.is-lasting')).not.toBeNull();
    expect(document.querySelector('.conflict-panel')).toBeNull();
    expect(noticeText()).toMatch(/에 저장하지 않은 편집 내용이 있습니다\./);
    expect(document.activeElement).toBe(notice());
    await press('이어서 편집');
    expect(titleBox().value).toBe('다른 기기 초안');
    // It is the editor's: leaving the editor takes it away (design, PR 688).
    await leaveEditor(router);
    await waitFor(() => expect(document.querySelector('.toast.is-lasting')).toBeNull());
  });

  it('clears the failed save line when 버리기 finds that save landed (65.5)', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    await press('이어서 편집');
    typeTitle('저장한 글');
    store.troubles.push('lost');
    fireEvent.click(saveButton());
    await flush();
    expect(screen.getByText(/저장하지 못했습니다\. 잠시 뒤 다시 저장해 주세요\./)).toBeTruthy();

    await confirmDiscard();
    expect(doneToast()).toBe(
      '앞서 누른 저장이 이미 반영되어 있었습니다. 저장된 내용을 불러왔습니다.',
    );
    await waitFor(() => expect(screen.queryByText(/저장하지 못했습니다/)).toBeNull());
  });

  it('raises no lasting toast when the editor was left before 버리기 came back', async () => {
    const store = serveStore(DRAFTED);
    const router = await openEditor();
    store.row.revision = 7;
    store.row.draft = draftOf({ ...editResponse(EXAMPLE).tactic, title: '다른 기기 초안' });
    store.hold();
    await confirmDiscard();
    await act(() => router.navigate('/'));
    const leave = screen.queryByRole('button', { name: '나가기' });
    if (leave) fireEvent.click(leave);
    await flush();
    expect(router.state.location.pathname).toBe('/');
    store.release();
    await flush();
    expect(document.querySelector('.toast.is-lasting')).toBeNull();
  });

  it('offers only "다시 불러오기" when that read fails', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    store.row.revision = 7;
    // The check after the 409 reads the tactic; the read that would show it fails.
    store.readTroubles.push('ok', 500);
    await confirmDiscard();
    await flush();
    expect(noticeButtons()).toEqual(['다시 불러오기']);
    // A fix-it link inside the message (direction.md 51.3).
    expect(notice()?.querySelector('.draft-actions button')?.className).toBe('text-action');
    expect(screen.queryByText('내 편집 내용 남기기')).toBeNull();

    await press('다시 불러오기');
    await flush();
    expect(noticeButtons()).toEqual(['버리기', '이어서 편집']);
  });

  it('says an unreadable draft, locks, keeps it, and lets 버리기 unlock', async () => {
    const store = serveStore({ draft: { v: 9 } as never, draftSavedAt: DRAFT_AT });
    await openEditor();
    expect(noticeText()).toBe(
      '임시저장본(2026년 11월 28일 14:05)을 열 수 없습니다. 아래는 저장된 내용입니다. 새로 고쳐도 열리지 않으면 임시저장본을 버려야 편집할 수 있습니다.',
    );
    expect(noticeButtons()).toEqual(['버리기']);
    expect(document.activeElement).toBe(notice());
    fireEvent.click(saveButton());
    expect(notice()?.querySelector('.draft-hint')?.textContent).toBe(
      '임시저장본을 버려야 편집할 수 있습니다. 저장된 내용은 미리보기로 볼 수 있습니다.',
    );
    holdClock();
    typeTitle('새 제목');
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    expect(store.row.draft).toEqual({ v: 9 });

    vi.useRealTimers();
    await confirmDiscard();
    expect(store.writes()).toEqual(['discard @3']);
    expect(titleBox().hasAttribute('inert')).toBe(false);
  });

  it('opens a draft over an empty saved 편성 directly, unlocked, and says so', async () => {
    const store = serveStore(DRAFTED, {}, EMPTY_DOCUMENT);
    await openEditor();
    expect(titleBox().value).toBe('초안 제목');
    expect(titleBox().hasAttribute('inert')).toBe(false);
    expect(noticeText()).toBe(
      '임시저장본(2026년 11월 28일 14:05)을 이어서 편집하고 있습니다. 저장된 편성은 아직 비어 있습니다. 택틱 페이지에는 저장해야 보입니다.',
    );
    expect(noticeButtons()).toEqual(['버리기']);
    holdClock();
    await wait(60_000);
    expect(store.writes()).toEqual([]);

    await press('버리기');
    const dialog = screen.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
    expect(dialog.querySelector('.dialog-body')?.textContent).toBe(
      '저장된 편성은 비어 있습니다. 버리면 저장하지 않은 편집 내용이 모두 사라지고, 되돌릴 수 없습니다.',
    );
  });

  it('asks to leave only after "이어서 편집", with the time of the draft', async () => {
    serveStore(DRAFTED);
    const router = await openEditor();
    await press('이어서 편집');
    await act(() => router.navigate('/'));

    const dialog = screen.getByRole('dialog', { name: '편집기에서 나갈까요?' });
    expect(dialog.querySelector('.dialog-body')?.textContent).toMatch(
      /^저장하지 않은 편집 내용이 있습니다\. 임시저장본\(2026년 11월 28일 14:05\)은 남아, 다음에 열면 이어서 편집할 수 있습니다\. 택틱 페이지에는 저장해야 보입니다\.$/,
    );
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons.map((each) => [each.textContent, each.className])).toEqual([
      ['계속 편집', 'ig-sub is-small dialog-cancel'],
      ['나가기', 'ig-final is-small'],
    ]);
    expect(document.activeElement).toBe(buttons[0]);
  });

  // QA of PR 89: a draft written or discarded elsewhere is not a save, and the notice under the
  // conflict panel must not say otherwise.
  const conflictTexts = () =>
    [...(document.querySelector('.conflict-panel')?.querySelectorAll('p') ?? [])]
      .slice(0, 2)
      .map((each) => each.textContent);
  const SAVED_ELSEWHERE = [
    '다른 곳에서 먼저 저장했습니다.',
    '다른 탭이나 기기에서 이 택틱을 먼저 저장했습니다. 덮어쓰지 않았습니다. 다른 곳의 내용을 불러오거나, 내 편집 내용을 남겨 두고 옮겨 적을 수 있습니다.',
  ];
  const DRAFTED_ELSEWHERE = [
    '다른 곳에서 먼저 편집했습니다.',
    '다른 탭이나 기기에서 이 택틱의 임시저장본을 먼저 바꿨습니다. 덮어쓰지 않았습니다. 다른 곳의 내용을 불러오거나, 내 편집 내용을 남겨 두고 옮겨 적을 수 있습니다.',
  ];

  it.each([
    [
      'saved it',
      SAVED_ELSEWHERE,
      (row: ReturnType<typeof tacticStore>['row']) => {
        row.tactic = { ...row.tactic, title: '다른 탭의 저장' };
        row.draft = null;
        row.draftSavedAt = null;
        row.updatedAt = '2026-11-29T06:00:00Z';
      },
    ],
    [
      'wrote its draft',
      DRAFTED_ELSEWHERE,
      (row: ReturnType<typeof tacticStore>['row']) => {
        row.draft = draftOf({ ...editResponse(EXAMPLE).tactic, title: '다른 탭 초안' });
        row.draftSavedAt = '2026-11-29T06:00:00Z';
      },
    ],
    [
      'discarded its draft',
      DRAFTED_ELSEWHERE,
      (row: ReturnType<typeof tacticStore>['row']) => {
        row.draft = null;
        row.draftSavedAt = null;
      },
    ],
    [
      // Only updatedAt tells this save: the content saved is the one this tab knows.
      'saved the same content',
      SAVED_ELSEWHERE,
      (row: ReturnType<typeof tacticStore>['row']) => {
        row.draft = null;
        row.draftSavedAt = null;
        row.updatedAt = '2026-11-29T06:00:00Z';
      },
    ],
  ])(
    'says another tab %s while this one continues the draft, and hides the notice',
    async (_, texts, write) => {
      const store = serveStore(DRAFTED);
      await openEditor();
      holdClock();
      await press('이어서 편집');
      store.row.revision += 1;
      write(store.row);
      typeTitle('초안 고침');
      await wait(2_000);

      expect(conflictTexts()).toEqual(texts);
      // Only the panel speaks: "…을 이어서 편집하고 있습니다" is not shown under it.
      expect(notice()).toBeNull();
      expect(screen.queryByText(/을 이어서 편집하고 있습니다/)).toBeNull();

      // Kept: the panel goes and the notice says again what is on the screen.
      await press('내 편집 내용 남기기');
      expect(document.querySelector('.conflict-panel')).toBeNull();
      expect(noticeText()).toMatch(
        /^임시저장본\(2026년 11월 28일 14:05\)을 이어서 편집하고 있습니다\./,
      );
    },
  );

  // "저장된 내용 보기" is gone after the first edit, and only an edit sends a draft: 버리기 is the
  // control of the notice that can hold the focus when the draft meets the conflict.
  it('moves a focus on the hidden notice to the conflict panel, not to the page', async () => {
    const store = serveStore(DRAFTED);
    await openEditor();
    holdClock();
    await press('이어서 편집');
    store.row.revision += 1;
    store.row.draft = draftOf({ ...editResponse(EXAMPLE).tactic, title: '다른 탭 초안' });
    typeTitle('초안 고침');
    const discard = screen.getByRole('button', { name: '버리기' });
    discard.focus();
    expect(notice()?.contains(document.activeElement)).toBe(true);
    await wait(2_000);

    expect(notice()).toBeNull();
    const panel = document.querySelector('.conflict-panel');
    expect(panel?.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.textContent).toBe('다시 불러오기');
    // What editor-bar.css keeps clear of the sticky bar (styles/editor-bar.test.ts).
    expect(document.activeElement?.matches('.editor-panel [data-focus]')).toBe(true);
  });

  it('says a pressed save met only another tab’s draft, and so do the reload dialog and line', async () => {
    const store = serveStore();
    await openEditor();
    typeTitle('새 제목');
    store.row.revision += 1;
    store.row.draft = draftOf({ ...editResponse(EXAMPLE).tactic, title: '다른 탭 초안' });
    store.row.draftSavedAt = '2026-11-29T06:00:00Z';
    await press('저장');

    expect(store.row.tactic.title).toBe('시험 택틱');
    expect(conflictTexts()).toEqual(DRAFTED_ELSEWHERE);
    await press('다시 불러오기');
    const dialog = screen.getByRole('dialog', { name: '다시 불러오기' });
    expect(dialog.querySelector('.dialog-body')?.textContent).toBe(
      '지금 편집 내용을 버리고, 다른 곳에서 바꾼 내용을 불러옵니다. 버린 내용은 되돌릴 수 없습니다.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: '다시 불러오기' }));
    await flush();
    expect(screen.getByText('다른 곳에서 바꾼 내용을 불러왔습니다.')).toBeTruthy();
    // The other tab's draft is offered, over the saved content.
    expect(noticeText()).toMatch(/에 저장하지 않은 편집 내용이 있습니다\./);
  });

  it('shows someone else’s write without taking the focus from the person typing', async () => {
    const store = serveStore();
    await openEditor();
    holdClock();
    store.row.revision = 9;
    store.row.tactic = { ...store.row.tactic, title: '다른 탭의 저장' };
    const title = screen.getByRole('textbox', { name: '택틱 제목' });
    title.focus();
    typeTitle('새 제목');
    await wait(2_000);

    expect(screen.getByText('다른 곳에서 먼저 저장했습니다.')).toBeTruthy();
    expect(screen.getByText('임시저장을 멈췄습니다')).toBeTruthy();
    expect(document.activeElement).toBe(title);
  });

  it.each([
    ['refused (400)', { status: 400, code: 'tacticRejected', errors: [] }],
    ['refused for a conflict', { status: 409, code: 'revisionConflict' }],
  ])('leaves the focus where the person went while a save was %s', async (_, trouble) => {
    const store = serveStore();
    await openEditor();
    holdClock();
    typeTitle('새 제목');
    store.hold();
    store.troubles.push(trouble);
    // A conflict is someone else's: the check after it finds another title.
    store.row.tactic = { ...store.row.tactic, title: '다른 탭의 저장' };
    saveButton().focus();
    fireEvent.click(saveButton());
    await wait(0);
    const title = screen.getByRole('textbox', { name: '택틱 제목' });
    title.focus();
    store.release();
    await wait(0);

    expect(document.querySelector('.editor-panel, .conflict-panel')).not.toBeNull();
    expect(document.activeElement).toBe(title);
  });

  // direction.md 29.1: 저장 is off with nothing to save, but not while the line asks for it.
  it('keeps 저장 on while the line says to press it, even with the saved content back', async () => {
    const store = serveStore();
    await openEditor();
    const original = titleBox().value;
    holdClock();
    store.troubles.push('lost');
    typeTitle('잃은 초안');
    await wait(2_000);
    typeTitle('다음');
    store.readTroubles.push('offline');
    await wait(10_000);
    expect(screen.getByText(/저장을 누르면 다시 확인합니다/)).toBeTruthy();

    typeTitle(original);
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
    expect(isOff(saveButton())).toBe(false);
    expect(saveButton().getAttribute('aria-describedby')).toBeNull();

    const reads = store.sent.filter((each) => each.method === 'GET').length;
    fireEvent.click(saveButton());
    await wait(0);
    expect(store.sent.filter((each) => each.method === 'GET').length).toBeGreaterThan(reads);
    expect(screen.queryByText(/저장을 누르면 다시 확인합니다/)).toBeNull();
  });

  it('sends the draft as it asks to leave, and warns when it cannot be kept', async () => {
    const store = serveStore();
    const router = await openEditor();
    store.troubles.push('offline');
    typeTitle('새 제목');
    await act(async () => {
      await router.navigate('/');
      await settle();
    });

    expect(store.writes()).toEqual(['draft 새 제목 @3']);
    const dialog = screen.getByRole('dialog', { name: '편집기에서 나갈까요?' });
    expect(within(dialog).getByText(/임시저장하지 못한 편집 내용은 사라집니다/)).toBeTruthy();
    const buttons = within(dialog).getAllByRole('button');
    expect(buttons.map((each) => [each.textContent, each.className])).toEqual([
      ['계속 편집', 'ig-sub is-small dialog-cancel'],
      ['나가기', 'ig-danger is-small'],
    ]);
    expect(document.activeElement).toBe(buttons[0]);
  });
});

// Plan 3.3, 3.4 and 4.1: the growth table under the party's slots, in place of the spec window.
describe('EditorPage: the growth table', () => {
  const ME = '시험학생일';
  const ASSIST = '시험학생이(수영복)';
  const cell = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement;
  /** The star cell: a radio group of 1성–5성 and 전무 1–4 (direction.md 27 "성급 star picker"). */
  const star = (who = ME) => screen.getByRole('radiogroup', { name: `${who} 성급` });
  const starRadio = (name: string, who = ME) => within(star(who)).getByRole('radio', { name });
  /** The value the cell holds, as the select had it: '' or '1'–'5' or 'w1'–'w4'. */
  const starValue = (who = ME) => {
    const label = within(star(who))
      .queryAllByRole('radio')
      .find((each) => each.getAttribute('aria-checked') === 'true')
      ?.getAttribute('aria-label');
    if (label === undefined || label === null) return '';
    return label.startsWith('전무') ? `w${label.slice(3)}` : label.replace('성', '');
  };
  /** A pointer's press on a star (detail 1, as a mouse gives). */
  const pressStar = (name: string, who = ME) =>
    fireEvent.click(starRadio(name, who), { detail: 1 });
  const enter = (name: string, value: string) =>
    fireEvent.change(cell(name), { target: { value } });
  const described = (element: HTMLElement) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent);
  /** The member in [slot] of the first party in the body of the last PUT. */
  const sentMember = (sent: Sent[], slot = 'striker1') => {
    const body = puts(sent).at(-1)?.body as { tactic: { document: TacticDocument } };
    return body.tactic.document.parties[0].members.find((each) => each.slot === slot);
  };
  const save = () =>
    act(async () => {
      fireEvent.click(saveButton());
      await settle();
    });

  /** The example with [spec] on the assist, who has no unique item. */
  function assistWith(spec: Record<string, unknown>): TacticDocument {
    const document = structuredClone(EXAMPLE);
    document.parties[0].members[1].spec = spec;
    return document;
  }

  it('has a row for each member in slot order, the assist too, with the values there', async () => {
    serveExample();
    await openEditor();

    const table = screen.getByRole('group', { name: '학생 상세 스펙' });
    // 학생 | 퍼펙트 적용 | groups, 애용품 the last column of 장비 (direction.md 27).
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual([
      '학생',
      '퍼펙트 적용',
      '기본 정보',
      '인연',
      '스킬',
      '장비',
      '능력 개방',
      '성급',
      'Lv',
      '전무 레벨',
      '랭크',
      'EX',
      '기본',
      '강화',
      '서브',
      '1',
      '2',
      '3',
      '애용품',
      '체력',
      '공격력',
      '치유력',
    ]);
    // The heads of digits or Latin capitals alone take .num (direction.md 3.4); "Lv" does not.
    expect([...table.querySelectorAll('thead .num')].map((head) => head.textContent)).toEqual([
      'EX',
      '1',
      '2',
      '3',
    ]);
    const heads = within(table)
      .getAllByRole('rowheader')
      .map((head) => head.textContent);
    expect(heads).toEqual([ME, `${ASSIST}, 조력자A`]);
    expect(starValue()).toBe('w3');
    expect(cell(`${ME} EX 스킬 1~5`).value).toBe('5');
    expect(cell(`${ME} 강화 스킬 1~10`).value).toBe('');
    expect(cell(`${ME} 레벨 1~90`).value).toBe('');
    const perfect = screen.getByRole('switch', { name: `${ME} 퍼펙트 적용` });
    expect(perfect.getAttribute('aria-checked')).toBe('false');
    expect(perfect.textContent).toBe('OFF');
    expect(screen.queryByRole('button', { name: /퍼펙트 넣기/ })).toBeNull();
    // No way to a spec window is left.
    expect(screen.queryByRole('button', { name: /스펙 고치기/ })).toBeNull();
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
  });

  it('shows the document again after an undo, over a text that is no number', async () => {
    serveExample();
    await openEditor();
    enter(`${ME} EX 스킬 1~5`, '3');
    enter(`${ME} EX 스킬 1~5`, '3a');
    const box = document.querySelector('.party-panel:not([hidden]) .steps-box') as HTMLElement;
    fireEvent.click(within(box).getByRole('button', { name: '실행 취소' }));
    expect(cell(`${ME} EX 스킬 1~5`).value).toBe('5');
  });

  it('picks the star and the weapon in one cell, and sends what is typed', async () => {
    const { sent } = serveExample();
    await openEditor();
    pressStar('전무 4');
    enter(`${ME} 레벨 1~90`, '88');
    enter(`${ME} 전무 레벨 1~60`, '60');
    enter(`${ME} EX 스킬 1~5`, '');
    enter(`${ME} 능력 개방 체력 0~25`, '0');
    expect(screen.getByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
    await save();

    expect(sentMember(sent)?.spec).toEqual({
      star: 5,
      weaponStar: 4,
      level: 88,
      weaponLevel: 60,
      skills: { basic: 10 },
      potential: { maxHp: 0 },
    });
  });

  it('clears the weapon level and the potential when the star goes under 5, and turns them off', async () => {
    const { sent } = serveExample();
    await openEditor();
    enter(`${ME} 전무 레벨 1~60`, '50');
    enter(`${ME} 능력 개방 공격력 0~25`, '3');
    pressStar('4성');

    // Nothing is said under the table after an action (direction.md 29.4).
    expect(screen.queryByText(/비웠습니다/)).toBeNull();
    for (const name of ['전무 레벨 1~60', '능력 개방 공격력 0~25', '능력 개방 치유력 0~25']) {
      const off = cell(`${ME} ${name}`);
      expect(off.value).toBe('');
      expect(off.getAttribute('aria-disabled')).toBe('true');
      expect(off.readOnly).toBe(true);
      expect(described(off)).toContain('5성부터 입력할 수 있습니다.');
    }
    // An empty star turns nothing off: pressed again, the lit last star empties the cell.
    pressStar('4성');
    expect(starValue()).toBe('');
    expect(cell(`${ME} 전무 레벨 1~60`).getAttribute('aria-disabled')).toBeNull();
    pressStar('3성');
    await save();
    expect(sentMember(sent)?.spec).toEqual({ star: 3, skills: { ex: 5, basic: 10 } });
  });

  it('takes a 전무 star on a 3성 row as 5성 and 전무 N, and empties with Delete', async () => {
    const { sent } = serveExample();
    await openEditor();
    pressStar('3성');
    expect(cell(`${ME} 전무 레벨 1~60`).getAttribute('aria-disabled')).toBe('true');
    // The 전무 stars are not off on a 3성 row: one press is 5성 and 전무 2, and opens the cells.
    expect(starRadio('전무 2').getAttribute('aria-disabled')).toBeNull();
    pressStar('전무 2');
    expect(starValue()).toBe('w2');
    expect(cell(`${ME} 전무 레벨 1~60`).getAttribute('aria-disabled')).toBeNull();
    enter(`${ME} 전무 레벨 1~60`, '40');
    await save();
    expect(sentMember(sent)?.spec).toEqual({
      star: 5,
      weaponStar: 2,
      weaponLevel: 40,
      skills: { ex: 5, basic: 10 },
    });

    starRadio('전무 2').focus();
    fireEvent.keyDown(starRadio('전무 2'), { key: 'Delete' });
    expect(starValue()).toBe('');
    expect(document.activeElement).toBe(starRadio('전무 2'));
    await save();
    expect(sentMember(sent)?.spec).toEqual({ weaponLevel: 40, skills: { ex: 5, basic: 10 } });
  });

  it('turns 퍼펙트 적용 on: the highest values shown over the stored ones, the unique item only for a student with one, the cells shut, and 실행 취소 takes it back', async () => {
    const withAssist = assistWith({ bondRank: 20, potential: { attack: 4 } });
    const stored = structuredClone(withAssist.parties[0].members[0].spec);
    const { sent } = serveExample({}, withAssist);
    await openEditor();
    const perfect = (who: string) => screen.getByRole('switch', { name: `${who} 퍼펙트 적용` });

    fireEvent.click(perfect(ME));
    expect(perfect(ME).getAttribute('aria-checked')).toBe('true');
    expect(perfect(ME).textContent).toBe('ON');
    expect(starValue()).toBe('w4');
    expect(cell(`${ME} 레벨 1~90`).value).toBe('90');
    expect(cell(`${ME} 애용품 티어 1~2`).value).toBe('2');
    // The cells it writes are shut, the bond and the potential stay open (direction.md 27).
    for (const name of [
      '레벨 1~90',
      '전무 레벨 1~60',
      'EX 스킬 1~5',
      '기본 스킬 1~10',
      '강화 스킬 1~10',
      '서브 스킬 1~10',
      '장비 1칸 티어 1~10',
      '장비 2칸 티어 1~10',
      '장비 3칸 티어 1~10',
      '애용품 티어 1~2',
    ]) {
      const shut = cell(`${ME} ${name}`);
      expect(shut.getAttribute('aria-disabled'), name).toBe('true');
      expect(shut.readOnly, name).toBe(true);
      expect(shut.className, name).toContain('is-locked');
      expect(described(shut), name).toContain('퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.');
    }
    expect(star().getAttribute('aria-disabled')).toBe('true');
    expect(described(star())).toContain('퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.');
    // All nine lit on the fog; a press keeps the value and puts the focus there, the keys that
    // pick or empty are stopped, and Tab goes on.
    expect(
      within(star())
        .getAllByRole('radio')
        .every((each) => each.classList.contains('is-on')),
    ).toBe(true);
    pressStar('3성');
    expect(starValue()).toBe('w4');
    expect(document.activeElement).toBe(starRadio('3성'));
    for (const key of ['ArrowLeft', 'ArrowDown', 'Home', 'Delete', 'Backspace']) {
      expect(fireEvent.keyDown(starRadio('3성'), { key }), key).toBe(false);
    }
    expect(starValue()).toBe('w4');
    expect(fireEvent.keyDown(starRadio('3성'), { key: 'Tab' })).toBe(true);
    for (const name of ['인연 랭크 1~100', '능력 개방 체력 0~25', '능력 개방 공격력 0~25']) {
      expect(cell(`${ME} ${name}`).getAttribute('aria-disabled'), name).toBeNull();
    }

    fireEvent.click(perfect(ASSIST));
    // No line under the table and no "되돌리기" of its own (direction.md 29.4).
    expect(screen.queryByText(/퍼펙트를 적용했습니다/)).toBeNull();
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull();
    // No unique item: the cell stays the hatched "not there" cell, not a shut one.
    const item = cell(`${ASSIST} 애용품 티어 1~2`);
    expect(item.className).not.toContain('is-locked');
    expect(item.closest('td')?.className).toContain('is-none');
    expect(cell(`${ASSIST} 레벨 1~90`).value).toBe('90');
    expect(cell(`${ASSIST} 인연 랭크 1~100`).value).toBe('20');
    await save();

    // Saved with ON: only the mark goes in; the stored values stay under it (S4).
    expect(sentMember(sent)?.spec).toEqual(stored);
    expect(sentMember(sent)?.perfect).toBe(true);
    expect(sentMember(sent, 'special1')?.spec).toEqual({ bondRank: 20, potential: { attack: 4 } });
    expect(sentMember(sent, 'special1')?.perfect).toBe(true);

    // An accidental ON is taken back by the document's 실행 취소 (29.4, 29.8): one entry.
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: '실행 취소' })[0]);
      await settle();
    });
    expect(perfect(ASSIST).getAttribute('aria-checked')).toBe('false');
    expect(cell(`${ASSIST} 레벨 1~90`).value).toBe('');
    expect(cell(`${ASSIST} 레벨 1~90`).getAttribute('aria-disabled')).toBeNull();
    expect(cell(`${ASSIST} 인연 랭크 1~100`).value).toBe('20');
    expect(cell(`${ASSIST} 능력 개방 공격력 0~25`).value).toBe('4');
    expect(cell(`${ME} 레벨 1~90`).value).toBe('90');
  });

  it('opens a saved 퍼펙트 적용 on at the 퍼펙트 values, and turning it off shows the stored ones and opens the cells', async () => {
    const saved = structuredClone(EXAMPLE);
    saved.parties[0].members[0] = {
      ...saved.parties[0].members[0],
      spec: { level: 70, star: 3, skills: { ex: 2 } },
      perfect: true,
    };
    const { sent } = serveExample({}, saved);
    await openEditor();
    const perfect = screen.getByRole('switch', { name: `${ME} 퍼펙트 적용` });
    expect(perfect.getAttribute('aria-checked')).toBe('true');
    expect(cell(`${ME} 레벨 1~90`).getAttribute('aria-disabled')).toBe('true');
    expect(cell(`${ME} 레벨 1~90`).value).toBe('90');
    expect(starValue()).toBe('w4');

    fireEvent.click(perfect);
    expect(screen.queryByText(/퍼펙트 적용을 껐습니다/)).toBeNull();
    expect(perfect.getAttribute('aria-checked')).toBe('false');
    expect(perfect.textContent).toBe('OFF');
    // No "되돌리기" for turning it off: nothing was overwritten, the stored values come back.
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull();
    const level = cell(`${ME} 레벨 1~90`);
    expect(level.getAttribute('aria-disabled')).toBeNull();
    expect(level.value).toBe('70');
    expect(starValue()).toBe('3');
    expect(cell(`${ME} EX 스킬 1~5`).value).toBe('2');
    expect(star().getAttribute('aria-disabled')).toBeNull();
    expect(within(star()).getAllByRole('radio')).toHaveLength(9);
    enter(`${ME} 레벨 1~90`, '85');
    await save();
    expect(sentMember(sent)).not.toHaveProperty('perfect');
    expect(sentMember(sent)?.spec).toEqual({ level: 85, star: 3, skills: { ex: 2 } });
  });

  // The section's fold, the 택틱 정보 one (direction.md 32.2, 32.8 Q19 가; 29.2).
  const specFold = () =>
    document.querySelector<HTMLDetailsElement>('.party-panel:not([hidden]) details.growth');
  const specSummary = () => specFold()?.querySelector('summary') as HTMLElement;
  // The toggle event comes a task after the click.
  const flush = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

  it('folds and unfolds the table like 택틱 정보, keeps the fold per party, and opens it for "수정할 곳"', async () => {
    serveExample();
    await openEditor();
    expect(specSummary().className).toBe('fold-summary');
    expect(specSummary().textContent).toBe(
      '학생 상세 스펙 성급, 레벨, 전무, 스킬, 장비, 애용품 · 퍼펙트 적용',
    );
    expect(specFold()?.open).toBe(true);
    const group = screen.getByRole('group', { name: '학생 상세 스펙' });
    expect(specFold()?.contains(group)).toBe(true);

    fireEvent.click(specSummary());
    await flush();
    expect(specFold()?.open).toBe(false);
    // jsdom draws no fold: the group is hidden as content of the shut details, outside its summary.
    expect(group.closest('details:not([open])')).toBe(specFold());
    expect(group.closest('summary')).toBeNull();

    fireEvent.click(specSummary());
    await flush();
    expect(specFold()?.open).toBe(true);

    // A wrong value in a folded table: "수정할 곳" opens it and goes to the cell.
    enter(`${ME} 레벨 1~90`, '91');
    fireEvent.click(specSummary());
    await flush();
    expect(specFold()?.open).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
      await settle();
    });
    expect(specFold()?.open).toBe(true);
    expect(document.activeElement).toBe(cell(`${ME} 레벨 1~90`));
  });

  it('keeps each fold with its party when a party before it is removed', async () => {
    const three = structuredClone(EXAMPLE);
    const [first] = three.parties;
    three.parties = ['가', '나', '다'].map((name) => ({ ...structuredClone(first), name }));
    serveExample({}, three);
    await openEditor();
    const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

    fireEvent.click(specSummary());
    await flush();
    tab('다');
    fireEvent.click(specSummary());
    await flush();
    tab('가');
    fireEvent.click(screen.getByRole('button', { name: '1파티 삭제' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '파티 삭제' }));

    // 나 is now the first party and stays open; 다 moved up and stays folded.
    expect(screen.getAllByRole('tab').map((each) => each.textContent)).toEqual(['나', '다']);
    expect(specFold()?.open).toBe(true);
    tab('다');
    expect(specFold()?.open).toBe(false);
  });

  it('keeps each fold with its party through the undo and the redo of a removal', async () => {
    const two = structuredClone(EXAMPLE);
    const [first] = two.parties;
    two.parties = ['가', '나'].map((name) => ({ ...structuredClone(first), name }));
    serveExample({}, two);
    await openEditor();
    const tabs = () => screen.getAllByRole('tab').map((each) => each.textContent);
    const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));
    const history = (name: '실행 취소' | '다시 실행') =>
      act(() => {
        fireEvent.click(screen.getAllByRole('button', { name })[0]);
      });

    fireEvent.click(specSummary());
    await flush();
    fireEvent.click(screen.getByRole('button', { name: '1파티 삭제' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '파티 삭제' }));
    expect(tabs()).toEqual(['나']);
    expect(specFold()?.open).toBe(true);

    // 가 comes back folded, at its own place; 나 stays open.
    await history('실행 취소');
    expect(tabs()).toEqual(['가', '나']);
    expect(screen.getByRole('tab', { name: '가' }).getAttribute('aria-selected')).toBe('true');
    expect(specFold()?.open).toBe(false);
    tab('나');
    expect(specFold()?.open).toBe(true);

    await history('다시 실행');
    expect(tabs()).toEqual(['나']);
    expect(specFold()?.open).toBe(true);
    await history('실행 취소');
    tab('가');
    expect(specFold()?.open).toBe(false);
  });

  it('marks 시작 체력 required only for a party with a student (Q17)', async () => {
    const two = structuredClone(EXAMPLE);
    two.parties = [
      { ...structuredClone(two.parties[0]), name: '가' },
      { ...structuredClone(two.parties[0]), name: '나', members: [], startSkills: [] },
    ];
    delete two.parties[1].startHp;
    serveExample({}, two);
    await openEditor();
    const required = () =>
      ['줄', '만'].map((name) =>
        screen.getByRole('textbox', { name }).getAttribute('aria-required'),
      );

    expect(required()).toEqual(['true', 'true']);
    fireEvent.click(screen.getByRole('tab', { name: '나' }));
    expect(required()).toEqual([null, null]);
  });

  it("closes each party's steps with its clear time field, the score on the last party (38.5)", async () => {
    const two = structuredClone(EXAMPLE);
    two.parties.push({ ...structuredClone(EXAMPLE.parties[0]), name: '2파티', steps: [] });
    const { sent } = serveExample({ [PUT]: savedAnswer(4) }, two);
    await openEditor();
    const steps = screen.getByRole('region', { name: /택틱 수정/ });
    // The shown party's steps box: each party has its own.
    const line = () =>
      screen
        .getByRole('region', { name: /택틱 수정/ })
        .querySelector('.steps-closing') as HTMLElement;
    const field = (name: string) =>
      within(line()).getByRole('textbox', { name: `${name} 클리어 타임` });
    // Always there, also with no time: a field and a lock, nothing to press; the first party has no
    // score, so its hint gives the example.
    expect(field('1파티').getAttribute('placeholder')).toBe('0:00.000');
    expect(line().querySelector('.fixed-divider-lock')).toBeTruthy();
    expect(within(line()).queryByRole('button')).toBeNull();
    const slot = steps.querySelector('.steps-add-slot') as HTMLElement;
    expect(slot.compareDocumentPosition(line()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(line().textContent).toContain('예: 0:52.300, 약 1분');

    fireEvent.change(screen.getByRole('textbox', { name: '점수' }), {
      target: { value: '39528000' },
    });
    expect(line().querySelector('.clear-time-score')).toBeNull();
    fireEvent.change(field('1파티'), { target: { value: '0:52.300' } });

    fireEvent.click(screen.getByRole('tab', { name: '2파티' }));
    expect(line().querySelector('.clear-time-score')?.textContent).toBe('점수 39,528,000');
    expect(line().textContent).toContain('마지막 파티에만 보여요.');
    fireEvent.change(field('2파티'), { target: { value: '0:47.666' } });
    // Emptied: the key goes (spec 6.3).
    fireEvent.change(field('2파티'), { target: { value: ' ' } });
    fireEvent.change(field('2파티'), { target: { value: '0:47.666' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));

    const body = puts(sent)[0].body as { tactic: { document: TacticDocument } };
    expect(body.tactic.document.parties.map((party) => party.clearTime)).toEqual([
      '0:52.300',
      '0:47.666',
    ]);
  });

  it('takes the party clear time away when its field is emptied (spec 6.3)', async () => {
    const timed = structuredClone(EXAMPLE);
    timed.parties[0].clearTime = '약 1분';
    const { sent } = serveExample({ [PUT]: savedAnswer(4) }, timed);
    await openEditor();
    const field = screen.getByRole('textbox', { name: '1파티 클리어 타임' }) as HTMLInputElement;
    expect(field.value).toBe('약 1분');
    fireEvent.change(field, { target: { value: '   ' } });
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));

    const body = puts(sent)[0].body as { tactic: { document: TacticDocument } };
    expect(body.tactic.document.parties[0]).not.toHaveProperty('clearTime');
  });

  it('shows a faded example card and dividers at 0 steps, never saved, gone after the first card (T10)', async () => {
    const empty = structuredClone(EXAMPLE);
    empty.parties[0].steps = [];
    const { sent } = serveExample({ [PUT]: savedAnswer(4) }, empty);
    await openEditor();
    const steps = screen.getByRole('region', { name: /택틱 수정/ });
    const examples = () => steps.querySelector('.steps-example');
    expect(within(steps).getByText('예시입니다. 첫 카드를 넣으면 사라집니다.')).toBeTruthy();
    const example = examples() as HTMLElement;
    // Drawn, but out of reach: no focus, no press, hidden from the tree.
    expect(example.hasAttribute('inert')).toBe(true);
    expect(example.getAttribute('aria-hidden')).toBe('true');
    expect(
      [...example.querySelectorAll('.step-divider-label')].map((each) => each.textContent),
    ).toEqual(['딜컷 2,000만', '2페이즈 전환']);
    expect(example.querySelectorAll('.tactic-card')).toHaveLength(1);
    expect(steps.querySelector('.steps-count')?.textContent).toContain('0/300');

    typeTitle('예시 없이');
    fireEvent.click(saveButton());
    await waitFor(() => expect(toastTexts()).toContain('저장했습니다.'));
    const body = puts(sent).at(-1)?.body as { tactic: { document: TacticDocument } };
    expect(body.tactic.document.parties[0].steps).toEqual([]);

    fireEvent.click(within(steps).getAllByRole('button', { name: '카드 추가' })[0]);
    expect(examples()).toBeNull();
    expect(within(steps).queryByText(/예시입니다/)).toBeNull();
  });

  it('puts 시작 체력 as the locked first divider of the steps, as "줄 / 만" (H3, Q20)', async () => {
    serveExample();
    await openEditor();
    const steps = screen.getByRole('region', { name: /택틱 수정/ });
    const hp = within(steps).getByRole('group', { name: '시작 체력' });
    const list = steps.querySelector('.edit-steps') as HTMLElement;
    // Above the list, not one of its steps: nothing to drag, move or delete.
    expect(hp.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(list.contains(hp)).toBe(false);
    expect(hp.querySelector('.drag-handle')).toBeNull();
    expect(within(hp).queryByRole('button')).toBeNull();
    expect(hp.querySelector('.fixed-divider-lock')).toBeTruthy();
    expect(within(hp).getByRole('textbox', { name: '줄' })).toBeTruthy();
    expect(within(hp).getByRole('textbox', { name: '만' })).toBeTruthy();
    expect(hp.textContent).toContain('줄/만');
    expect(hp.querySelector('.hint')).toBeNull();
  });

  it('asks for both 줄 and 만 of a tactic saved without them, and the save sends them (Q17)', async () => {
    const without = structuredClone(EXAMPLE);
    delete without.parties[0].startHp;
    const { sent } = serveExample({}, without);
    await openEditor();
    const hp = screen.getByRole('group', { name: '시작 체력' });
    const bars = within(hp).getByRole('textbox', { name: '줄' });
    const man = within(hp).getByRole('textbox', { name: '만' });
    for (const input of [bars, man]) {
      expect(input.getAttribute('aria-required')).toBe('true');
      expect(input.getAttribute('aria-invalid')).toBe('true');
    }
    const message = within(hp).getByText('시작 체력을 넣어 주세요.');
    // Both inputs are described by it, and 고칠 곳 goes to the first empty one (PR 128 review).
    const errorsBox = message.closest('[id]') as HTMLElement;
    for (const input of [bars, man]) {
      expect(input.getAttribute('aria-describedby')?.split(' ')).toContain(errorsBox.id);
    }
    const fix = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
        await settle();
      });
    await fix();
    expect(document.activeElement).toBe(bars);

    fireEvent.change(bars, { target: { value: '11' } });
    expect(within(hp).getByText('시작 체력을 넣어 주세요.')).toBeTruthy();
    await fix();
    expect(document.activeElement).toBe(man);
    fireEvent.change(man, { target: { value: '900' } });
    expect(bars.getAttribute('aria-describedby')).toBeNull();
    expect(within(hp).queryByText('시작 체력을 넣어 주세요.')).toBeNull();
    expect(bars.getAttribute('aria-invalid')).toBeNull();
    await save();
    const body = puts(sent).at(-1)?.body as { tactic: { document: TacticDocument } };
    expect(body.tactic.document.parties[0].startHp).toEqual({ bars: 11, man: 900 });
  });

  it("drops the server's 시작 체력 refusal once both values are in (PR 128 review)", async () => {
    const without = structuredClone(EXAMPLE);
    delete without.parties[0].startHp;
    serveExample(
      {
        [PUT]: () =>
          rejection(400, {
            code: 'tacticRejected',
            errors: [
              { path: '/tactic/document/parties/0/startHp', reason: 'startHpRequired' },
              {
                path: '/tactic/document/parties/0/members/0/spec/level',
                reason: 'numberOutOfRange',
              },
            ],
          }),
      },
      without,
    );
    await openEditor();
    enter(`${ME} 레벨 1~90`, '99');
    await save();
    const panel = () => document.querySelector('.error.editor-panel');
    expect(panel()?.querySelectorAll('li')).toHaveLength(2);
    const hp = screen.getByRole('group', { name: '시작 체력' });
    const bars = within(hp).getByRole('textbox', { name: '줄' });
    expect(within(hp).getByText('시작 체력을 넣어 주세요.')).toBeTruthy();

    fireEvent.change(bars, { target: { value: '11' } });
    fireEvent.change(within(hp).getByRole('textbox', { name: '만' }), { target: { value: '900' } });
    expect(within(hp).queryByText('시작 체력을 넣어 주세요.')).toBeNull();
    expect(bars.getAttribute('aria-invalid')).toBeNull();
    // The panel drops a met item at once, by the same rule, and goes with its last one.
    expect(panel()?.textContent).toContain('1곳');
    expect(panel()?.textContent).not.toContain('시작 체력');
    enter(`${ME} 레벨 1~90`, '90');
    expect(panel()).toBeNull();
  });

  it('says how to fix a stored value out of range under 퍼펙트, and 고칠 곳 goes to the switch', async () => {
    serveExample();
    await openEditor();
    enter(`${ME} 레벨 1~90`, '999');
    const perfect = screen.getByRole('switch', { name: `${ME} 퍼펙트 적용` });
    fireEvent.click(perfect);

    const level = cell(`${ME} 레벨 1~90`);
    expect(level.value).toBe('90');
    expect(screen.getByText('퍼펙트 적용을 끄고 고쳐 주세요. (저장된 값: 999)')).toBeTruthy();
    // The shut cells' reason is visible text, not only a screen reader's.
    const reason = screen.getByText('퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.');
    expect(reason.closest('[hidden]')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
      await settle();
    });
    expect(document.activeElement).toBe(perfect);

    fireEvent.click(perfect);
    expect(level.value).toBe('999');
    expect(screen.queryByText(/퍼펙트 적용을 끄고 고쳐 주세요/)).toBeNull();
  });

  it('turns the unique item off for a student with none, and counts a tier left there', async () => {
    serveExample({}, assistWith({ uniqueItemTier: 1 }));
    await openEditor();

    expect(cell(`${ME} 애용품 티어 1~2`).getAttribute('aria-disabled')).toBeNull();
    const item = cell(`${ASSIST} 애용품 티어 1~2`);
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(item.value).toBe('1');
    expect(item.getAttribute('aria-invalid')).toBe('true');
    expect(described(item)).toEqual([
      '애용품이 없는 학생입니다. 애용품 칸을 비워 주세요.',
      '애용품이 없는 학생입니다.',
    ]);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
      await settle();
    });
    expect(document.activeElement).toBe(item);
  });

  it('says why at a value out of range, counts it and goes back to it', async () => {
    serveExample();
    await openEditor();
    enter(`${ME} 레벨 1~90`, '91');
    const level = cell(`${ME} 레벨 1~90`);
    expect(level.getAttribute('aria-invalid')).toBe('true');
    expect(described(level)).toEqual(['레벨은 90까지입니다.']);
    enter(`${ME} 기본 스킬 1~10`, 'ten');
    expect(screen.getByText('숫자만 입력해 주세요.')).toBeTruthy();
    enter(`${ME} 기본 스킬 1~10`, '10');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
      await settle();
    });
    expect(document.activeElement).toBe(level);
    enter(`${ME} 레벨 1~90`, '90');
    expect(screen.queryByRole('button', { name: /^수정할 곳/ })).toBeNull();
  });

  it('writes the equipment from the front, and keeps the rest while a number is retyped', async () => {
    const { sent } = serveExample();
    await openEditor();
    const slot = (at: number) => cell(`${ME} 장비 ${at}칸 티어 1~10`);
    expect(slot(2).getAttribute('aria-disabled')).toBe('true');
    expect(slot(2).readOnly).toBe(true);
    expect(described(slot(2))).toEqual(['1칸을 먼저 입력하세요.']);
    enter(`${ME} 장비 1칸 티어 1~10`, '9');
    enter(`${ME} 장비 2칸 티어 1~10`, '8');
    enter(`${ME} 장비 3칸 티어 1~10`, '7');
    expect(slot(2).getAttribute('aria-disabled')).toBeNull();

    // Emptied and typed again before the cell is left: the others stay.
    enter(`${ME} 장비 1칸 티어 1~10`, '');
    expect(slot(2).getAttribute('aria-disabled')).toBe('true');
    expect(slot(2).value).toBe('8');
    enter(`${ME} 장비 1칸 티어 1~10`, '10');
    fireEvent.blur(slot(1));
    expect(slot(3).value).toBe('7');

    // Left empty: the slots behind go, with no line under the table (direction.md 29.4).
    enter(`${ME} 장비 1칸 티어 1~10`, '');
    fireEvent.blur(slot(1));
    expect(screen.queryByText(/비웠습니다/)).toBeNull();
    expect(slot(2).value).toBe('');
    expect(slot(3).value).toBe('');
    // Back to the saved content, which has no equipment: nothing to save, 저장 is off.
    expect(saveButton().getAttribute('aria-disabled')).toBe('true');
    enter(`${ME} 레벨 1~90`, '89');
    await save();
    expect(sentMember(sent)?.spec).not.toHaveProperty('equipmentTiers');
  });

  it.each([
    ['level', '레벨 1~90', 'numberOutOfRange', '올바르지 않은 숫자입니다.'],
    ['uniqueItemTier', '애용품 티어 1~2', 'noUniqueItem', '애용품이 없는 학생입니다.'],
  ])(
    'goes to the cell of a %s the server refused, until it is changed',
    async (path, name, reason, text) => {
      serveExample({
        [PUT]: () =>
          rejection(400, {
            code: 'tacticRejected',
            errors: [{ path: `/tactic/document/parties/0/members/0/spec/${path}`, reason }],
          }),
      });
      await openEditor();
      // In range here, refused there: as a server with a lower ceiling would.
      enter(`${ME} ${name}`, '2');
      await save();
      expect(screen.getByText(/1파티 · 학생 스펙:/).textContent).toContain(text);

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '수정할 곳 1곳' }));
        await settle();
      });
      expect(document.activeElement).toBe(cell(`${ME} ${name}`));
      expect(cell(`${ME} ${name}`).getAttribute('aria-invalid')).toBe('true');
      enter(`${ME} ${name}`, '1');
      expect(cell(`${ME} ${name}`).getAttribute('aria-invalid')).toBeNull();
      expect(screen.queryByRole('button', { name: /^수정할 곳/ })).toBeNull();
    },
  );
});

// Plan 3.2d: the parties' default names.
// Plan 3.2b, 3.4b: the formation cards, the start-skill mode and the "시작 스킬 순서" row.
describe('EditorPage: the formation cards', () => {
  const button = (name: string) => screen.getByRole('button', { name });
  const described = (element: HTMLElement) =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent);
  const skillRow = () => screen.getByRole('list', { name: /^시작 스킬 순서/ });
  const skillNames = () =>
    within(skillRow())
      .queryAllByRole('button')
      .map((each) => each.getAttribute('aria-label'));
  // The party's results are toasts (direction.md 65.5): the last one read.
  const status = () => doneToast();

  /** From here the clock moves only when the test says so. */
  const holdClock = () =>
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: false });

  async function wait(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
    });
  }

  /** Six members, none of them a start skill yet. */
  function fullDocument(): TacticDocument {
    const document = structuredClone(EXAMPLE);
    const [party] = document.parties;
    party.members = [
      ...party.members,
      { slot: 'striker2', studentId: 10004, assist: false },
      { slot: 'striker3', studentId: 10005, assist: false },
      { slot: 'striker4', studentId: 10006, assist: false },
      { slot: 'special2', studentId: 20002, assist: false },
    ];
    party.startSkills = [];
    return document;
  }

  /** 10001 as form 1, and its form 2, 10009, in the student list. */
  const FORM_STUDENTS = [
    ...EDIT_STUDENTS.map((each) =>
      each.id === 10001 ? { ...each, formNo: 1, linkedStudentId: 10009 } : each,
    ),
    { ...EDIT_STUDENTS[0], id: 10009, hasUniqueItem: false, formNo: 2, linkedStudentId: 10001 },
  ];
  const withForms = { 'GET /api/v1/students': () => Response.json({ students: FORM_STUDENTS }) };

  it('takes a pressed card out with its start skill, and puts it back', async () => {
    serveExample();
    await openEditor();
    expect(skillNames()).toEqual(['시작 스킬 1번 시험학생일', '시작 스킬 2번 시험학생이(수영복)']);

    fireEvent.click(button('시험학생일 빼기'));
    expect(status()).toBe('시험학생일을 뺐습니다.');
    const empty = button('EMPTY, 스트라이커 1번 빈 자리 선택');
    await waitFor(() => expect(document.activeElement).toBe(empty));
    expect(skillNames()).toEqual(['시작 스킬 1번 시험학생이(수영복)']);
    // Its blocks stay on the cards.
    expect(document.querySelectorAll('#card-s1 .block-ex')).toHaveLength(2);

    fireEvent.click(button('되돌리기'));
    expect(status()).toBe('시험학생일을 되돌렸습니다.');
    await waitFor(() => expect(document.activeElement).toBe(button('시험학생일 빼기')));
    // The slot, the start order and the spec are as they were.
    expect(skillNames()).toEqual(['시작 스킬 1번 시험학생일', '시작 스킬 2번 시험학생이(수영복)']);
    expect(described(button('시험학생일 빼기'))).toEqual(['5성, 전무 3성']);
  });

  it('keeps the action toast and its 되돌리기 with no timer, and no box (direction.md 29.4, 65.4)', async () => {
    serveExample();
    await openEditor();
    holdClock();
    fireEvent.click(button('시험학생일 빼기'));
    const undo = button('되돌리기');
    expect(undo.closest('.toast')).not.toBeNull();
    await wait(60_000);
    expect(toastTexts()).toEqual(['시험학생일을 뺐습니다.']);
    expect(button('되돌리기')).toBeTruthy();
  });

  it('keeps the action toast through an edit that is no 편성 change (29.4)', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(button('시험학생일 빼기'));
    expect(button('되돌리기')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '파티 이름 바꾸기' }));
    fireEvent.change(screen.getByRole('textbox', { name: '파티 이름' }), {
      target: { value: '새 이름' },
    });
    fireEvent.keyDown(screen.getByRole('textbox', { name: '파티 이름' }), { key: 'Enter' });
    expect(button('되돌리기')).toBeTruthy();
  });

  it('keeps the action toast through a step delete, each with its own 되돌리기 (29.4)', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(button('시험학생일 빼기'));
    fireEvent.click(screen.getAllByRole('button', { name: /카드 삭제$/ })[0]);
    expect(toastTexts()).toEqual(
      expect.arrayContaining(['시험학생일을 뺐습니다.', '카드를 지웠습니다.']),
    );
    expect(screen.getAllByRole('button', { name: '되돌리기' })).toHaveLength(2);
  });

  it('gives the focus back to the emptied slot when its 닫기 closes it', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(button('시험학생일 빼기'));
    await act(() => settle());
    const placed = document.activeElement?.getAttribute('data-focus');
    expect(placed).toBeTruthy();
    const close = within(document.querySelector('.toasts') as HTMLElement).getByRole('button', {
      name: '닫기',
    });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement?.getAttribute('data-focus')).toBe(placed);
  });

  it("takes the removal's action toast away when the editor is left (65.4)", async () => {
    serveExample();
    const router = await openEditor();
    fireEvent.click(button('시험학생일 빼기'));
    expect(button('되돌리기')).toBeTruthy();
    await leaveEditor(router);
    await waitFor(() => expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull());
  });

  it('puts 되돌리기 in the undo history as its own entry, so 실행 취소 stays in one line', async () => {
    serveExample();
    await openEditor();
    const undoAll = () => screen.getAllByRole('button', { name: '실행 취소' })[0];
    const redoAll = () => screen.getAllByRole('button', { name: '다시 실행' })[0];
    const steps = () => doneToast();
    fireEvent.click(button('시험학생일 빼기'));
    fireEvent.click(button('되돌리기'));
    expect(button('시험학생일 빼기')).toBeTruthy();

    // 실행 취소 takes back the 되돌리기 first: the student is out again, by its label.
    fireEvent.click(undoAll());
    expect(steps()).toBe('실행 취소: 되돌리기: 시험학생일 빼기');
    expect(screen.queryByRole('button', { name: '시험학생일 빼기' })).toBeNull();
    // Then the removal: back in, and nothing was taken out of the line.
    fireEvent.click(undoAll());
    expect(steps()).toBe('실행 취소: 시험학생일 빼기');
    expect(button('시험학생일 빼기')).toBeTruthy();
    fireEvent.click(redoAll());
    fireEvent.click(redoAll());
    expect(steps()).toBe('다시 실행: 되돌리기: 시험학생일 빼기');
    expect(button('시험학생일 빼기')).toBeTruthy();
  });

  it('keeps the focus on the page when Ctrl+Z takes 되돌리기 away under it', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(button('시험학생일 빼기'));
    const undo = button('되돌리기');
    undo.focus();
    fireEvent.keyDown(undo, { key: 'z', ctrlKey: true });
    await vi.waitFor(() => expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull());
    // The next control, always there: the start-skill toggle of the same party.
    const toggle = screen.getAllByRole('button', { name: '시작 스킬 편집 모드' })[0];
    await vi.waitFor(() => expect(document.activeElement).toBe(toggle));
  });

  it('drops 되돌리기 for a taken-out student once another fills the slot', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(button('시험학생일 빼기'));
    expect(button('되돌리기')).toBeTruthy();

    fireEvent.click(button('EMPTY, 스트라이커 1번 빈 자리 선택'));
    const panel = screen.getByRole('region', { name: '학생 편성' });
    fireEvent.change(within(panel).getByRole('combobox', { name: '이름으로 찾기' }), {
      target: { value: '시험학생사' },
    });
    fireEvent.click(within(panel).getByRole('option', { name: /^시험학생사/ }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull());
    expect(button('시험학생사 빼기')).toBeTruthy();
  });

  it('picks the start skills in the mode, takes one out, stops at five and ends on Esc', async () => {
    serveExample({}, fullDocument());
    await openEditor();

    const toggle = button('시작 스킬 편집 모드');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('시작 스킬 순서 지정 중 · 0/5')).toBeTruthy();
    expect(screen.getByText('← 시작 스킬 편집 모드 이탈').getAttribute('aria-hidden')).toBe('true');

    for (const name of ['시험학생일', '시험학생사', '시험학생오', '시험학생육', '시험학생삼']) {
      fireEvent.click(button(`${name} 시작 스킬`));
    }
    expect(status()).toBe('시험학생삼: 시작 스킬 5번.');
    const first = button('시험학생일 시작 스킬');
    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(described(first)).toContain('1번째, 시작할 때 손에');
    expect(described(button('시험학생육 시작 스킬'))).toContain('4번째, 다음 순서');
    expect(first.closest('.fcard')?.classList.contains('is-hand')).toBe(true);
    expect(button('시험학생육 시작 스킬').closest('.fcard')?.classList.contains('is-next')).toBe(
      true,
    );

    // A sixth is not added.
    const assist = button('시험학생이(수영복) 시작 스킬');
    fireEvent.click(assist);
    expect(status()).toBe('다섯 명을 다 골랐습니다. 하나를 빼고 고르세요.');
    expect(assist.getAttribute('aria-pressed')).toBe('false');

    // A picked one comes out, and the rest move up.
    fireEvent.click(first);
    expect(status()).toBe('시험학생일을 시작 스킬에서 뺐습니다.');
    expect(skillNames()[0]).toBe('시작 스킬 1번 시험학생사');
    fireEvent.click(assist);
    expect(skillNames()).toHaveLength(5);

    // Esc ends the mode: the cards take members out again.
    fireEvent.keyDown(assist, { key: 'Escape' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(button('시험학생일 빼기')).toBeTruthy();
    expect(screen.getByText('시작 스킬 순서 · 5/5')).toBeTruthy();
    expect(screen.getByText('← 시작 스킬 편집 모드 진입')).toBeTruthy();
  });

  it('turns the mode off with no member', async () => {
    editServer({}, editResponse(EMPTY_DOCUMENT));
    await openEditor();

    const toggle = button('시작 스킬 편집 모드');
    expect(isOff(toggle)).toBe(true);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(within(skillRow()).getAllByText('시작 스킬 빈 자리')).toHaveLength(5);
  });

  it('takes a start skill out on a press or Enter, with no lift and no ←→', async () => {
    serveExample();
    await openEditor();

    // ←→ do nothing now (direction.md 27 "Start order row").
    const first = button('시작 스킬 1번 시험학생일');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(skillNames()).toEqual(['시작 스킬 1번 시험학생일', '시작 스킬 2번 시험학생이(수영복)']);
    expect(first.hasAttribute('aria-pressed')).toBe(false);
    expect(
      document.querySelector('.skill-row')?.parentElement?.querySelector('.skill-hint'),
    ).toBeNull();

    // A press takes it out; the focus goes to the card now in its place.
    fireEvent.click(first);
    expect(skillNames()).toEqual(['시작 스킬 1번 시험학생이(수영복)']);
    expect(status()).toBe('시험학생일을 시작 스킬에서 뺐습니다.');
    expect(screen.queryByRole('group', { name: /옮기기$/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '앞으로' })).toBeNull();
    const second = button('시작 스킬 1번 시험학생이(수영복)');
    await waitFor(() => expect(document.activeElement).toBe(second));
    // The member stays on the board.
    expect(button('시험학생일 빼기')).toBeTruthy();

    // The last one out: the focus goes to the mode's toggle.
    fireEvent.click(second);
    expect(skillNames()).toEqual([]);
    expect(screen.getByText('시작 스킬 순서 · 0/5')).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(button('시작 스킬 편집 모드')));
  });

  it('switches the form in place, its start skill too, and keeps the spec', async () => {
    serveExample(withForms);
    await openEditor();

    const form = button('시험학생일 폼 바꾸기, 지금 1번');
    form.focus();
    fireEvent.click(form);
    expect(status()).toBe('시험학생일 폼 2로 바꿨습니다.');
    const now = button('시험학생일 폼 바꾸기, 지금 2번');
    await waitFor(() => expect(document.activeElement).toBe(now));
    expect(skillNames()).toEqual([
      '시작 스킬 1번 시험학생일 폼 2',
      '시작 스킬 2번 시험학생이(수영복)',
    ]);
    expect(described(button('시험학생일 폼 2 빼기'))).toEqual(['5성, 전무 3성']);

    // In the mode too.
    fireEvent.click(button('시작 스킬 편집 모드'));
    fireEvent.click(now);
    expect(status()).toBe('시험학생일 폼 1로 바꿨습니다.');
    expect(button('시험학생일 폼 1 시작 스킬').getAttribute('aria-pressed')).toBe('true');
  });

  it('turns the form button off while the other form is in the party', async () => {
    const document = structuredClone(EXAMPLE);
    document.parties[0].members.push({ slot: 'striker2', studentId: 10009, assist: false });
    serveExample(withForms, document);
    await openEditor();

    const form = button('시험학생일 폼 바꾸기, 지금 1번');
    expect(isOff(form)).toBe(true);
    fireEvent.click(form);
    expect(status()).toBe('다른 폼이 이미 이 파티에 있습니다.');
    expect(button('시험학생일 폼 1 빼기')).toBeTruthy();
  });
});

describe('EditorPage: the party names', () => {
  const tabs = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
  const said = () => document.querySelector('[aria-live="polite"].visually-hidden')?.textContent;
  // The shown party's name row (direction.md 32.8): the name, its pencil, the field while editing.
  const shownPanel = () =>
    document.querySelector<HTMLElement>('.party-panel:not([hidden])') as HTMLElement;
  const shownName = () => shownPanel().querySelector('.party-name-text')?.textContent;
  const pencil = () => within(shownPanel()).getByRole('button', { name: '파티 이름 바꾸기' });
  const field = () =>
    within(shownPanel()).getByRole('textbox', { name: '파티 이름' }) as HTMLInputElement;
  const undo = () => fireEvent.click(screen.getAllByRole('button', { name: '실행 취소' })[0]);

  it('names an added party "파티N", shows it for an emptied name and renumbers the untouched', async () => {
    editServer({}, editResponse(EMPTY_DOCUMENT));
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '+ 파티 추가' }));
    expect(said()).toBe('파티2를 추가했습니다.');
    fireEvent.click(screen.getByRole('button', { name: '+ 파티 추가' }));
    // The particle follows the number as it is read: 삼 takes 을.
    expect(said()).toBe('파티3을 추가했습니다.');
    expect(tabs()).toEqual(['파티1', '파티2', '파티3']);

    // An emptied name, committed, falls back to the default name by order (direction.md 5.8).
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(pencil());
    expect(field().value).toBe('파티2');
    fireEvent.change(field(), { target: { value: '' } });
    expect(field().placeholder).toBe('파티2');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(tabs()).toEqual(['파티1', '파티2', '파티3']);
    expect(shownName()).toBe('파티2');

    fireEvent.click(screen.getByRole('tab', { name: '파티1' }));
    fireEvent.click(pencil());
    fireEvent.change(field(), { target: { value: '보스 앞' } });
    fireEvent.keyDown(field(), { key: 'Enter' });

    // The middle one goes: the untouched "파티3" becomes "파티2", the changed name stays.
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(screen.getByRole('button', { name: '2파티 삭제' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '파티 삭제' }));
    expect(tabs()).toEqual(['보스 앞', '파티2']);
    expect(said()).toBe('파티2를 삭제했습니다.');
  });

  it('changes the tab only when the edit is finished: Enter commits as one undo step', async () => {
    editServer({}, editResponse(EMPTY_DOCUMENT));
    await openEditor();
    expect(shownName()).toBe('파티1');
    fireEvent.click(pencil());
    expect(document.activeElement).toBe(field());
    fireEvent.change(field(), { target: { value: '보' } });
    fireEvent.change(field(), { target: { value: '보스 앞' } });
    // Not live per keystroke (the user's words in direction.md 32.8).
    expect(tabs()).toEqual(['파티1']);
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(tabs()).toEqual(['보스 앞']);
    expect(shownName()).toBe('보스 앞');
    expect(within(shownPanel()).queryByRole('textbox', { name: '파티 이름' })).toBeNull();
    expect(document.activeElement).toBe(pencil());

    undo();
    expect(tabs()).toEqual(['파티1']);
  });

  it('commits on leaving the field', async () => {
    editServer({}, editResponse(EMPTY_DOCUMENT));
    await openEditor();
    fireEvent.click(pencil());
    fireEvent.change(field(), { target: { value: '보스 앞' } });
    fireEvent.blur(field());
    expect(tabs()).toEqual(['보스 앞']);
    expect(within(shownPanel()).queryByRole('textbox', { name: '파티 이름' })).toBeNull();
  });

  it('cancels on Esc and puts the old name back, with nothing to undo', async () => {
    editServer({}, editResponse(EMPTY_DOCUMENT));
    await openEditor();
    fireEvent.click(pencil());
    fireEvent.change(field(), { target: { value: '보스 앞' } });
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(tabs()).toEqual(['파티1']);
    expect(shownName()).toBe('파티1');
    expect(document.activeElement).toBe(pencil());
    expect(
      screen.getAllByRole('button', { name: '실행 취소' })[0].getAttribute('aria-disabled'),
    ).toBe('true');
  });

  it('puts "{n}파티 삭제" at the end of the name row', async () => {
    serveExample();
    await openEditor();
    const remove = within(shownPanel()).getByRole('button', { name: '1파티 삭제' });
    expect(remove.closest('.party-name-row')).toBe(pencil().closest('.party-name-row'));
  });
});

describe('EditorPage: the 단축키 list', () => {
  // direction.md 32.8 "단축키" (Q5, Q24 가) and the keys of 32.4.
  const keysButton = () => screen.getByRole('button', { name: '단축키' });
  const list = () => document.getElementById(keysButton().getAttribute('aria-controls') ?? '');

  it('opens the keys of 32.4 under its button in the head, and closes on Esc, outside and re-press', async () => {
    serveExample();
    await openEditor();

    const button = keysButton();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(list()?.hidden).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const shown = list() as HTMLElement;
    expect(shown.hidden).toBe(false);
    expect([...shown.querySelectorAll('dd')].map((each) => each.textContent)).toEqual([
      '고른 카드에 EX 넣기 (팔레트의 숫자)',
      '열린 카드 닫기',
      '실행 취소',
      '다시 실행 (Ctrl+Y도 됨)',
      '고른 카드에 그림 붙여넣기',
    ]);
    expect(shown.querySelectorAll('dt')[4]?.textContent).toBe('Ctrl+V');

    // Esc closes it and the focus is back on the button.
    fireEvent.keyDown(button, { key: 'Escape' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);

    // A press outside closes it.
    fireEvent.click(button);
    fireEvent.pointerDown(screen.getByRole('textbox', { name: '택틱 제목' }));
    expect(button.getAttribute('aria-expanded')).toBe('false');

    // A press on the button again closes it.
    fireEvent.click(button);
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('has left the key hint out of the 택틱 수정 line', async () => {
    serveExample();
    await openEditor();
    expect(document.querySelector('.steps-status kbd')).toBeNull();
  });

  it('keeps only the resting hint in the 택틱 수정 line: a result is a toast (57.1, 65.5)', async () => {
    serveExample();
    await openEditor();
    const line = document.querySelector('.steps-status') as HTMLElement;
    fireEvent.click(screen.getAllByRole('button', { name: '카드 추가' })[0]);
    // The new card is the chosen one: the hint says so, and nothing else is in the line.
    expect(line.textContent).toBe('위 버튼은 고른 카드 바로 뒤에 넣습니다.');
    expect(doneToast()).toMatch(/^카드를 .*추가했습니다\.$/);
  });
});

describe('EditorPage: the second skip link (direction.md 46)', () => {
  const stepsSkip = () => screen.queryByRole('link', { name: '택틱 수정으로 건너뛰기' });

  it('comes right after 본문으로 건너뛰기 and moves the focus to the shown steps, keeping the address', async () => {
    serveExample();
    const router = await openEditor();
    const links = [...document.querySelectorAll('a')].map((each) => each.textContent);
    expect(links.slice(0, 2)).toEqual(['본문으로 건너뛰기', '택틱 수정으로 건너뛰기']);

    const skip = stepsSkip() as HTMLElement;
    expect(skip.classList).toContain('skip-link');
    const steps = document.querySelector('.party-panel:not([hidden]) .steps-box') as HTMLElement;
    expect(steps.hasAttribute('tabindex')).toBe(false);
    expect(fireEvent.click(skip)).toBe(false);
    expect(document.activeElement).toBe(steps);
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.blur(steps);
    expect(steps.hasAttribute('tabindex')).toBe(false);
  });

  it('goes to the party shown now, after a party switch', async () => {
    serveExample();
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '+ 파티 추가' }));
    await act(() => settle());
    const shown = () => document.querySelector('.party-panel:not([hidden])') as HTMLElement;
    const [first, second] = [...document.querySelectorAll<HTMLElement>('.party-panel')];
    expect(shown()).toBe(second);
    fireEvent.click(stepsSkip() as HTMLElement);
    expect(document.activeElement).toBe(second.querySelector('.steps-box'));
    expect(stepsSkip()?.getAttribute('href')).toBe(`#${second.id}`);

    fireEvent.click(screen.getAllByRole('tab')[0]);
    expect(shown()).toBe(first);
    fireEvent.click(stepsSkip() as HTMLElement);
    expect(document.activeElement).toBe(first.querySelector('.steps-box'));
    expect(stepsSkip()?.getAttribute('href')).toBe(`#${first.id}`);
  });

  it('is not drawn while the draft notice locks the editor, and comes back when it ends', async () => {
    const saved = editResponse(EXAMPLE);
    editServer(
      {},
      editResponse(EXAMPLE, {
        draft: { v: 2, tactic: { ...saved.tactic, title: '임시저장 제목' } },
        draftSavedAt: '2026-11-28T01:00:00Z',
      }),
    );
    await openEditor();
    expect(screen.getByRole('link', { name: '본문으로 건너뛰기' })).toBeTruthy();
    expect(stepsSkip()).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    expect(stepsSkip()).toBeTruthy();
  });
});

describe('EditorPage: the share window', () => {
  const PATCH = 'PATCH /api/v1/tactics/T1/visibility';

  it('sits before 미리보기 and opens the share window of the saved content', async () => {
    serveExample({ [PATCH]: () => Response.json({ visibility: 'public', publishedAt: null }) });
    await openEditor();

    const actions = screen.getByRole('button', { name: '저장' }).parentElement as HTMLElement;
    expect(
      within(actions)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['단축키', '공유 설정', '미리보기 (새 창에서 열림)', '저장']);
    fireEvent.click(screen.getByRole('button', { name: '공유 설정' }));
    const dialog = screen.getByRole('dialog', { name: '공유 설정' });
    expect(
      (within(dialog).getByRole('radio', { name: /^비공개/ }) as HTMLInputElement).checked,
    ).toBe(true);
    expect(within(dialog).queryByText(/저장하지 않은 편집 내용이 있습니다/)).toBeNull();

    fireEvent.click(within(dialog).getByRole('radio', { name: /^전체 공개/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
    expect(await within(dialog).findByText('전체 공개로 바꿨습니다.')).toBeTruthy();
  });

  it('says that the saved content goes public, and judges by it, while edits are not saved', async () => {
    serveExample();
    await openEditor();

    typeTitle('');
    fireEvent.click(screen.getByRole('button', { name: '공유 설정' }));
    const dialog = screen.getByRole('dialog', { name: '공유 설정' });
    expect(
      within(dialog).getByText('저장하지 않은 편집 내용이 있습니다. 저장된 내용이 공개됩니다.'),
    ).toBeTruthy();
    // The saved title is there: the server would let it go public.
    expect(
      within(dialog)
        .getByRole('radio', { name: /^전체 공개/ })
        .getAttribute('aria-disabled'),
    ).toBeNull();
  });

  it('sends the share after the save on its way', async () => {
    const save = heldAnswer();
    const server = serveExample({
      [PUT]: save.answer,
      [PATCH]: () => Response.json({ visibility: 'link', publishedAt: null }),
    });
    await openEditor();

    typeTitle('새 제목');
    fireEvent.click(saveButton());
    fireEvent.click(screen.getByRole('button', { name: '공유 설정' }));
    const dialog = screen.getByRole('dialog', { name: '공유 설정' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /^링크 공유/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
    await act(() => settle());
    expect(server.requests()).not.toContain(PATCH);

    await act(async () => {
      save.release(
        Response.json({
          revision: 4,
          updatedAt: '2026-11-28T02:00:00Z',
          title: '새 제목',
          droppedPictureIds: [],
        }),
      );
      await settle();
    });
    const writes = server.requests().filter((each) => !each.startsWith('GET'));
    expect(writes.indexOf(PATCH)).toBeGreaterThan(writes.indexOf(PUT));
    expect(await within(dialog).findByText('링크 공유로 바꿨습니다.')).toBeTruthy();
  });
});

describe('EditorPage: a full list says so on a press (direction.md 51.4)', () => {
  // A refused press is a toast with the "!" mark, read through the toasts' live region (65.5).
  const said = () => doneToast();
  const statusLine = () => document.querySelector('.toast.is-refused .toast-text')?.textContent;
  /** A second press says it again: the live region's line is a new one. */
  async function saidAgain(press: () => void, text: string) {
    const before = document.querySelector('.toast-live p');
    press();
    await waitFor(() => expect(document.querySelector('.toast-live p')).not.toBe(before));
    expect(said()).toBe(text);
  }
  const party = (name: string, steps: TacticDocument['parties'][number]['steps'] = []) => ({
    ...EXAMPLE.parties[0],
    name,
    steps,
  });

  it('keeps + 파티 추가 on at 20 parties; a press adds none and says the limit next to it', async () => {
    editServer(
      {},
      editResponse({
        ...EXAMPLE,
        parties: Array.from({ length: 20 }, (_, index) => party(`${index + 1}파티`)),
      }),
    );
    await openEditor();
    const add = screen.getByRole('button', { name: '+ 파티 추가' });
    expect(isOff(add)).toBe(false);

    const text = '파티는 최대 20개까지 만들 수 있습니다.';
    fireEvent.click(add);
    expect(screen.getAllByRole('tab')).toHaveLength(20);
    // Shown in a toast, said by its live region.
    expect(statusLine()).toBe(text);
    expect(said()).toBe(text);
    await saidAgain(() => fireEvent.click(add), text);
  });

  it('keeps + 카드 on at 300 steps; a press adds none and the status line says the limit', async () => {
    const steps = Array.from({ length: 300 }, (_, index) => ({
      kind: 'divider' as const,
      id: `d${index}`,
      label: '',
    }));
    editServer({}, editResponse({ ...EXAMPLE, parties: [party('1파티', steps)] }));
    await openEditor();
    const add = screen.getAllByRole('button', { name: '카드 추가' })[0];
    expect(isOff(add)).toBe(false);

    const text = '한 파티의 카드와 구분선은 최대 300개까지입니다.';
    fireEvent.click(add);
    expect(document.querySelectorAll('.edit-steps .step-divider').length).toBe(300);
    expect(statusLine()).toBe(text);
    expect(said()).toBe(text);
    await saidAgain(() => fireEvent.click(add), text);
  });
});

describe('EditorPage: 보스 조건 바꾸기 with a condition gone (direction.md 51.4)', () => {
  it('keeps 바꾸기 on; a press focuses the unset terrain, its error its description', async () => {
    const field = { ...EDIT_BOSS, key: 'field-boss', name: '야외 보스', terrains: ['outdoor'] };
    serveExample({ 'GET /api/v1/bosses': () => Response.json({ bosses: [EDIT_BOSS, field] }) });
    await openEditor();

    fireEvent.click(screen.getByRole('button', { name: '보스 조건 바꾸기' }));
    const dialog = screen.getByRole('dialog', { name: '보스 조건 바꾸기' });
    // The new boss has no 시가지: the terrain is unset.
    pickBoss(dialog, '야외 보스');
    const change = within(dialog).getByRole('button', { name: '바꾸기' });
    expect(isOff(change)).toBe(false);

    fireEvent.click(change);
    await act(() => settle());
    const terrain = within(dialog).getByRole('group', { name: '지형' });
    expect(screen.getByRole('dialog', { name: '보스 조건 바꾸기' })).toBe(dialog);
    expect(document.activeElement).toBe(within(terrain).getByRole('radio', { name: '야외' }));
    const ids = (terrain.getAttribute('aria-describedby') ?? '').split(' ');
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toContain(
      '지형을 골라 주세요.',
    );
  });
});
