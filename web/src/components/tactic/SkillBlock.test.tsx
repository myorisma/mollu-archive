import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Block } from '../../api';
import { NAMES } from '../../testing/tacticFixtures';
import { SkillBlock } from './SkillBlock';

afterEach(cleanup);

type SkillBlockData = Extract<Block, { type: 'ex' | 'basic' | 'copy' }>;

function draw(block: SkillBlockData, onPress?: () => void) {
  return render(
    <ul>
      <SkillBlock
        block={block}
        names={NAMES}
        press={onPress && { pressed: false, onPress, focusKey: block.id }}
      />
    </ul>,
  );
}

// direction.md 4.2 "한 겹 블록", "Label tabs": the face tile is the block; an EX has no mark, a
// basic skill and a copy a hidden label tab in the face's corner.
describe('SkillBlock', () => {
  it('draws an EX as the 44px face alone, said as "EX" with the student', () => {
    const { container } = draw({ type: 'ex', id: 'b1', studentId: 10001 });

    expect(container.querySelector('li')?.className).toBe('block block-ex');
    expect(
      container.querySelector('.face-tile.is-main .face-frame-44, .face-tile.is-main img'),
    ).not.toBeNull();
    expect(container.querySelector('.label-tab')).toBeNull();
    expect(container.querySelector('.block-spoken')?.textContent).toBe('EX 시험학생일');
    // Nothing drawn says "EX".
    const drawn = container.querySelector('.student-figure')?.textContent ?? '';
    expect(drawn).not.toContain('EX');
  });

  it('puts the "기본" tab on a basic skill, hidden, and says it as "기본 스킬"', () => {
    const { container } = draw({ type: 'basic', id: 'b2', studentId: 10001 });

    const tab = container.querySelector('.label-tab');
    expect(tab?.className).toBe('label-tab is-basic');
    expect(tab?.textContent).toBe('기본');
    expect(tab?.getAttribute('aria-hidden')).toBe('true');
    expect(tab?.parentElement?.matches('.face-tile > .face-tab-layer')).toBe(true);
    expect(container.querySelector('.block-spoken')?.textContent).toBe('기본 스킬 시험학생일');
  });

  // The copied student's face with the "사본" tab in its corner.
  it('puts the "사본" tab on a copy, hidden, and says it as "사본" with the target', () => {
    const { container } = draw(
      { type: 'copy', id: 'b7', studentId: 10001, target: { kind: 'boss' } },
      () => {},
    );

    expect(container.querySelector('li')?.className).toContain('block-copy');
    const tab = container.querySelector('.label-tab');
    expect(tab?.className).toBe('label-tab is-copy');
    expect(tab?.textContent).toBe('사본');
    expect(tab?.getAttribute('aria-hidden')).toBe('true');
    expect(tab?.parentElement?.matches('.face-tile > .face-tab-layer')).toBe(true);
    expect(container.querySelector('.block-spoken')?.textContent).toBe('사본 시험학생일');
    expect(screen.getByRole('button', { name: '사본 시험학생일, 대상 보스' })).toBeTruthy();
  });

  it('puts the tab after the name for a student without a face', () => {
    const { container } = draw({ type: 'basic', id: 'b3', studentId: 20002 });

    expect(container.querySelector('.face-tile')).toBeNull();
    const tab = container.querySelector('.label-tab');
    expect(tab?.previousElementSibling?.classList.contains('student-name')).toBe(true);
  });

  // Spec 6.3 "Second target of an EX block": one plate, one chevron, two faces (direction.md 56.3).
  it('draws and says two targets after one chevron', () => {
    const { container } = draw({
      type: 'ex',
      id: 'b8',
      studentId: 20001,
      target: { kind: 'student', studentId: 10001 },
      secondTarget: { kind: 'student', studentId: 9001 },
    });

    expect(container.querySelector('li')?.className).toBe('block block-ex is-framed');
    const plate = container.querySelector('.block-target');
    expect(plate?.querySelectorAll('.target-chevron')).toHaveLength(1);
    expect(plate?.querySelectorAll('.target-who')).toHaveLength(2);
    expect(container.querySelector('.target-spoken')?.textContent).toBe(
      ', 대상 시험학생일, 시험학생구',
    );
  });

  it('names the editor button by the kind, the student and the target', () => {
    draw({ type: 'ex', id: 'b4', studentId: 10001, target: { kind: 'boss' } }, () => {});

    expect(screen.getByRole('button', { name: 'EX 시험학생일, 대상 보스' })).toBeTruthy();
  });

  it('neither draws nor reads a stored variant', () => {
    const { container } = draw(
      { type: 'ex', id: 'b5', studentId: 10001, variant: '변형 이름' },
      () => {},
    );

    expect(container.textContent).not.toContain('변형 이름');
    expect(container.querySelector('.block-variant')).toBeNull();
    expect(screen.getByRole('button', { name: 'EX 시험학생일' })).toBeTruthy();
  });

  // direction.md 4.2 "Label tabs": the tag's paper tab in the face's corner, and the tag's full
  // name in the hidden text and the name bubble.
  it('puts an EX step tag’s tab on the face and says the tag’s full name', () => {
    const { container } = draw(
      { type: 'ex', id: 'b8', studentId: 10001, exTagId: 701, target: { kind: 'boss' } },
      () => {},
    );

    const tab = container.querySelector('.label-tab');
    expect(tab?.className).toBe('label-tab is-tag has-number');
    expect(tab?.parentElement?.matches('.face-tile > .face-tab-layer')).toBe(true);
    expect(tab?.getAttribute('aria-hidden')).toBe('true');
    expect(tab?.textContent).toBe('충전1');
    expect(container.querySelector('.block-spoken')?.textContent).toBe('EX 1충전 시험학생일');
    expect(screen.getByRole('button', { name: 'EX 1충전 시험학생일, 대상 보스' })).toBeTruthy();
    expect(container.querySelector('.face-tile')?.getAttribute('data-name')).toBe(
      '시험학생일 1충전',
    );
    // The full name is not drawn.
    expect(container.querySelector('.student-figure')?.textContent ?? '').not.toContain('1충전');
  });

  it('draws the tab after the name for a student without a face', () => {
    const { container } = draw({ type: 'ex', id: 'b9', studentId: 20002, exTagId: 703 });

    const tab = container.querySelector('.label-tab');
    expect(tab?.classList.contains('is-filled')).toBe(true);
    expect(tab?.previousElementSibling?.classList.contains('student-name')).toBe(true);
    expect(container.querySelector('.block-spoken')?.textContent).toBe(
      'EX 연사모드 진입 시험학생삼',
    );
  });

  it('draws a tag the names lack as a plain EX', () => {
    const { container } = draw({ type: 'ex', id: 'b10', studentId: 10001, exTagId: 999 });

    expect(container.querySelector('.label-tab')).toBeNull();
    expect(container.querySelector('.block-spoken')?.textContent).toBe('EX 시험학생일');
    expect(container.querySelector('.face-tile')?.getAttribute('data-name')).toBe('시험학생일');
  });

  it('chooses the block on a plain click of its face', () => {
    const onPress = vi.fn();
    const { container } = draw({ type: 'ex', id: 'b6', studentId: 10001 }, onPress);

    (container.querySelector('.face-tile') as HTMLElement).click();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // direction.md 29.5, 29.6: a target makes one framed plate; in the card being edited a block
  // without one keeps a pale plate and the editor's +.
  it('frames a block with a target, and a target-less one only with the editor’s "+"', () => {
    const { container } = draw({
      type: 'ex',
      id: 'p1',
      studentId: 10001,
      target: { kind: 'boss' },
    });
    expect(container.querySelector('li')?.className).toBe('block block-ex is-framed');
    cleanup();
    const plus = <button type="button">+</button>;
    const { container: open } = render(
      <ul>
        <SkillBlock
          block={{ type: 'ex', id: 'p2', studentId: 10001 }}
          names={NAMES}
          press={{
            pressed: false,
            onPress: () => {},
            focusKey: 'p2',
            addTarget: plus,
            tools: <i />,
          }}
        />
      </ul>,
    );
    expect(open.querySelector('li')?.className).toBe('block block-ex is-framed is-pale has-tools');
    expect(open.querySelector('.block-target.is-empty button')?.textContent).toBe('+');
    // The "+" is beside the block's button, never inside it.
    expect(open.querySelector('.block-press button')).toBeNull();
  });

  // The drawn target lies beside the block's button and above its cover: a click on it chooses the
  // block, the 보스 chip as much as a face.
  it('chooses the block on a click of its 보스 chip', () => {
    const onPress = vi.fn();
    const { container } = draw(
      { type: 'ex', id: 'p3', studentId: 10001, target: { kind: 'boss' } },
      onPress,
    );

    (container.querySelector('.target-name.is-boss') as HTMLElement).click();
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  // The drag copy of a target-less block in the card being edited keeps its pale plate, with the
  // "+" drawn for the eye only.
  it('draws the pale plate and a hidden "+" for a lifted target-less block', () => {
    const { container } = render(
      <ul>
        <SkillBlock block={{ type: 'ex', id: 'p4', studentId: 10001 }} names={NAMES} editing />
      </ul>,
    );
    expect(container.querySelector('li')?.className).toBe('block block-ex is-framed is-pale');
    const plus = container.querySelector('.block-target.is-empty .target-add') as HTMLElement;
    expect(plus.tagName).toBe('SPAN');
    expect(plus.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('button')).toBeNull();
  });
});
