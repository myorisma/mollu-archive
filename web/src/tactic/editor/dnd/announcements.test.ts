import { describe, expect, it } from 'vitest';
import type { Block, CardStep, Step } from '../../../api';
import type { TacticNames } from '../../names';
import {
  canceledText,
  cardCalled,
  cardInBrackets,
  droppedText,
  handleName,
  movedOverText,
  pickedUpText,
} from './announcements';

// Plan step 9, section 6, test 17: the words of dragging, with no id in them.

const names = {
  student: () => ({ label: '호시노' }),
  gimmick: () => ({ name: '그로기' }),
  exTag: (block: Block) => (block.type === 'ex' && block.exTagId === 5 ? { name: '1충전' } : null),
} as unknown as TacticNames;

const card = (
  id: string,
  timing: CardStep['timing'],
  blocks: CardStep['blocks'] = [],
): CardStep => ({
  kind: 'card',
  id,
  timing,
  blocks,
});

const STEPS: Step[] = [
  card('k1', { type: 'cost', value: 6.5 }, [
    { type: 'ex', id: 'x1', studentId: 1 },
    { type: 'basic', id: 'x2', studentId: 1 },
    { type: 'gimmick', id: 'x3', gimmickId: 1 },
    { type: 'custom', id: 'x4', label: '재장전' },
  ]),
  card('k2', { type: 'auto' }),
  card('k3', { type: 'cost', value: 6.5 }),
  { kind: 'divider', id: 'k4', label: '2페이즈' },
  card('k5', { type: 'none' }),
  { kind: 'divider', id: 'k6', label: '' },
];

const step = (stepId: string) => ({ kind: 'step', stepId }) as const;
const inK1 = (blockId: string) => ({ kind: 'block', stepId: 'k1', blockId }) as const;

describe('cards are called by their timing, with their place when that is not enough', () => {
  it('in a sentence', () => {
    expect(cardCalled(STEPS, 'k2')).toBe('Auto 카드');
    expect(cardCalled(STEPS, 'k1')).toBe('6.5 카드(1번째)');
    expect(cardCalled(STEPS, 'k3')).toBe('6.5 카드(3번째)');
    expect(cardCalled(STEPS, 'k5')).toBe('시점 없는 카드(5번째)');
  });

  it('in brackets', () => {
    expect(cardInBrackets(STEPS, 'k2')).toBe('Auto');
    expect(cardInBrackets(STEPS, 'k3')).toBe('6.5, 3번째');
    expect(cardInBrackets(STEPS, 'k5')).toBe('시점 없음, 5번째');
  });

  it('on the handles, which always say the place', () => {
    expect(STEPS.map(handleName)).toEqual([
      '6.5 카드 드래그, 1번째',
      'Auto 카드 드래그, 2번째',
      '6.5 카드 드래그, 3번째',
      '2페이즈 구분선 드래그, 4번째',
      '시점 없는 카드 드래그, 5번째',
      '구분선 드래그, 6번째',
    ]);
  });
});

describe('a dragged card or divider', () => {
  it('is said when picked up, moved, dropped and let be', () => {
    expect(pickedUpText(STEPS, step('k1'), names)).toBe(
      '6.5 카드를 들었습니다. 6장 가운데 1번째입니다.',
    );
    expect(movedOverText(1)).toBe('2번째로 옮겼습니다.');
    expect(droppedText(STEPS, { kind: 'step', stepId: 'k1', to: 1 }, names)).toBe(
      '6.5 카드를 2번째에 놓았습니다.',
    );
    expect(canceledText(STEPS, step('k1'), names)).toBe(
      '드래그를 취소했습니다. 6.5 카드는 그대로 1번째입니다.',
    );
    expect(droppedText(STEPS, { kind: 'step', stepId: 'k4', to: 0 }, names)).toBe(
      '2페이즈 구분선을 1번째에 놓았습니다.',
    );
    expect(canceledText(STEPS, step('k4'), names)).toBe(
      '드래그를 취소했습니다. 2페이즈 구분선은 그대로 4번째입니다.',
    );
  });
});

describe('a dragged block', () => {
  it('is said by the names the cards draw', () => {
    expect(['x1', 'x2', 'x3', 'x4'].map((id) => pickedUpText(STEPS, inK1(id), names))).toEqual([
      '호시노 EX 스킬 블록을 들었습니다.',
      '호시노 기본 스킬 블록을 들었습니다.',
      '그로기 블록을 들었습니다.',
      '재장전 블록을 들었습니다.',
    ]);
  });

  it('is said with the card and the place it goes to, or stays at', () => {
    expect(
      droppedText(STEPS, { kind: 'block', blockId: 'x1', to: { stepId: 'k2', index: 1 } }, names),
    ).toBe('호시노 EX 스킬 블록을 Auto 카드의 2번째에 놓았습니다.');
    expect(
      droppedText(STEPS, { kind: 'block', blockId: 'x1', to: { stepId: 'k5', index: 0 } }, names),
    ).toBe('호시노 EX 스킬 블록을 시점 없는 카드(5번째)의 1번째에 놓았습니다.');
    expect(canceledText(STEPS, inK1('x2'), names)).toBe(
      '드래그를 취소했습니다. 호시노 기본 스킬 블록은 그대로 6.5 카드(1번째)의 2번째입니다.',
    );
  });

  // Spec 6.2: an EX step tag's block by the tag's full name.
  it('says an EX step tag by its name', () => {
    const tagged: Step[] = [
      card('t1', { type: 'auto' }, [{ type: 'ex', id: 'y1', studentId: 1, exTagId: 5 }]),
    ];
    expect(pickedUpText(tagged, { kind: 'block', stepId: 't1', blockId: 'y1' }, names)).toBe(
      '호시노 EX 1충전 블록을 들었습니다.',
    );
  });

  it('says nothing for what is not there', () => {
    expect(pickedUpText(STEPS, inK1('gone'), names)).toBeUndefined();
    expect(pickedUpText(STEPS, step('gone'), names)).toBeUndefined();
    expect(canceledText(STEPS, inK1('gone'), names)).toBeUndefined();
    expect(
      droppedText(STEPS, { kind: 'block', blockId: 'gone', to: { stepId: 'k2', index: 0 } }, names),
    ).toBeUndefined();
  });
});
