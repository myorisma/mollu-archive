import { describe, expect, it } from 'vitest';
import type { TacticContent } from '../../api';
import { EXAMPLE } from '../../testing/tacticFixtures';
import {
  addBlock,
  addCard,
  clearMember,
  moveBlock,
  moveStep,
  removeParty,
  removeStep,
  setClearTime,
  setCover,
  setMemo,
  setPerfect,
  setTiming,
} from './edit';
import {
  describeEdit,
  EditHistory,
  HISTORY_DEPTH,
  type RecordedEdit,
  TYPING_PAUSE_MS,
} from './history';

const CONTENT = {
  title: '시험 택틱',
  description: '',
  bossKey: 'e2e-boss',
  content: 'total_assault',
  terrain: 'street',
  armorType: 'special',
  difficulty: 'insane',
  document: EXAMPLE,
} as unknown as TacticContent;

const WORDS = {
  block: (block: { type: string; studentId?: number; label?: string }) =>
    block.type === 'custom' ? (block.label ?? '') : `EX ${block.studentId}`,
  student: (id: number) => `학생${id}`,
};

const press = (at = 0): RecordedEdit => ({
  label: '편집',
  party: null,
  stepId: null,
  typing: null,
  at,
});
const typed = (visit: number, at: number, untilBlur = false): RecordedEdit => ({
  ...press(at),
  typing: { visit, untilBlur },
});
const titled = (title: string) => setCover(CONTENT, 'title', title);

describe('EditHistory', () => {
  it('undoes and redoes one edit at a time, and a new edit drops the future', () => {
    const history = new EditHistory();
    const a = titled('a');
    const b = titled('b');
    history.record(CONTENT, a, press());
    history.record(a, b, press());
    expect(history.canUndo).toBe(true);
    expect(history.canRedo).toBe(false);

    expect(history.undo()?.before).toBe(a);
    expect(history.undo()?.before).toBe(CONTENT);
    expect(history.undo()).toBeNull();
    expect(history.canRedo).toBe(true);
    expect(history.redo()?.after).toBe(a);

    history.record(a, titled('c'), press());
    expect(history.canRedo).toBe(false);
    expect(history.depth).toBe(2);
  });

  it('leaves out an edit that changed nothing', () => {
    const history = new EditHistory();
    history.record(CONTENT, CONTENT, press());
    expect(history.canUndo).toBe(false);
  });

  it(`keeps the last ${HISTORY_DEPTH} edits`, () => {
    const history = new EditHistory();
    let now = CONTENT;
    for (let i = 0; i < HISTORY_DEPTH + 5; i += 1) {
      const next = titled(`t${i}`);
      history.record(now, next, press());
      now = next;
    }
    expect(history.depth).toBe(HISTORY_DEPTH);
    let first = null;
    while (history.canUndo) first = history.undo();
    expect(first?.after.title).toBe('t5');
  });

  it('joins typing in one field visit until a pause of a second', () => {
    const history = new EditHistory();
    history.record(CONTENT, titled('a'), typed(1, 0));
    history.record(titled('a'), titled('ab'), typed(1, 500));
    history.record(titled('ab'), titled('abc'), typed(1, 900));
    expect(history.depth).toBe(1);
    // A pause starts a new entry; so does another visit.
    history.record(titled('abc'), titled('abcd'), typed(1, 900 + TYPING_PAUSE_MS));
    history.record(titled('abcd'), titled('abcde'), typed(2, 2000 + TYPING_PAUSE_MS));
    expect(history.depth).toBe(3);
    history.undo();
    history.undo();
    expect(history.undo()?.before).toBe(CONTENT);
  });

  it('joins a growth table field for the whole visit, and never after an undo', () => {
    const history = new EditHistory();
    history.record(CONTENT, titled('1'), typed(1, 0, true));
    history.record(titled('1'), titled('12'), typed(1, 60_000, true));
    expect(history.depth).toBe(1);
    history.undo();
    history.redo();
    history.record(titled('12'), titled('123'), typed(1, 60_200, true));
    expect(history.depth).toBe(2);
  });

  it('is empty once cleared', () => {
    const history = new EditHistory();
    history.record(CONTENT, titled('a'), press());
    history.undo();
    history.clear();
    expect(history.canUndo).toBe(false);
    expect(history.canRedo).toBe(false);
  });
});

describe('describeEdit', () => {
  const of = (after: TacticContent) => describeEdit(CONTENT, after, WORDS);

  it('names a block put in by its card, and goes back to the card', () => {
    const after = addBlock(CONTENT, 0, 's2', { type: 'ex', studentId: 20001 }, 'n1');
    expect(of(after)).toEqual({
      label: 'EX 20001 추가 (03:30.000 카드)',
      party: 0,
      stepId: 's2',
    });
  });

  it('names the steps added, removed and moved', () => {
    expect(of(addCard(CONTENT, 0, 's1', 'new')).label).toBe('카드 추가');
    expect(of(addCard(CONTENT, 0, 's1', 'new')).stepId).toBe('new');
    expect(of(removeStep(CONTENT, 0, 's2'))).toEqual({
      label: '카드 삭제 (03:30.000 카드)',
      party: 0,
      stepId: 's2',
    });
    expect(of(moveStep(CONTENT, 0, 3, 0)).label).toBe('카드 옮기기 (시점 없는 카드)');
    expect(of(removeStep(CONTENT, 0, 's3')).label).toBe('구분선 삭제');
  });

  it('names a block moved to another card by the card it went to', () => {
    const after = moveBlock(CONTENT, 0, { stepId: 's1', index: 1 }, { stepId: 's2', index: 0 });
    expect(of(after)).toEqual({
      label: 'EX 10001 옮기기 (03:30.000 카드)',
      party: 0,
      stepId: 's2',
    });
  });

  it('names the card fields', () => {
    expect(of(setMemo(CONTENT, 0, 's1', '새 메모')).label).toBe('메모 수정 (6.5 카드)');
    expect(of(setTiming(CONTENT, 0, 's4', { type: 'cost', value: 3 })).label).toBe(
      '시점 수정 (3 카드)',
    );
  });

  it('names the members, the 퍼펙트 switch and the parties', () => {
    expect(of(clearMember(CONTENT, 0, 'striker1'))).toEqual({
      label: '학생10001 빼기',
      party: 0,
      stepId: null,
    });
    expect(of(setPerfect(CONTENT, 0, 'striker1', true)).label).toBe('학생10001 퍼펙트 적용 켜기');
    expect(of(removeParty(CONTENT, 0)).label).toBe('파티 삭제 (1파티)');
  });

  it('names the cover fields', () => {
    expect(of(titled('새 제목'))).toEqual({ label: '제목 수정', party: null, stepId: null });
    expect(of(setCover(CONTENT, 'score', '4006+')).label).toBe('점수 수정');
  });

  it('names a party clear time, at its party (38.5)', () => {
    expect(of(setClearTime(CONTENT, 0, '0:52.300'))).toEqual({
      label: '클리어 시간 수정',
      party: 0,
      stepId: null,
    });
  });
});
