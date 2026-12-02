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

// direction.md 4.2 "한 겹 블록": the face tile is the block, and no letters say the kind.
describe('SkillBlock', () => {
  it('draws an EX as the 44px face alone, said as "EX" with the student', () => {
    const { container } = draw({ type: 'ex', id: 'b1', studentId: 10001 });

    expect(container.querySelector('li')?.className).toBe('block block-ex');
    expect(
      container.querySelector('.face-tile.is-main .face-frame-44, .face-tile.is-main img'),
    ).not.toBeNull();
    expect(container.querySelector('.skill-symbol')).toBeNull();
    expect(container.querySelector('.block-spoken')?.textContent).toBe('EX 시험학생일');
    // Nothing drawn says "EX".
    const drawn = container.querySelector('.student-figure')?.textContent ?? '';
    expect(drawn).not.toContain('EX');
  });

  it('puts the turning arrow on a basic skill, hidden, and says it as "기본 스킬"', () => {
    const { container } = draw({ type: 'basic', id: 'b2', studentId: 10001 });

    const symbol = container.querySelector('.skill-symbol');
    expect(symbol?.classList.contains('is-basic')).toBe(true);
    expect(symbol?.getAttribute('aria-hidden')).toBe('true');
    expect(symbol?.parentElement?.classList.contains('face-tile')).toBe(true);
    expect(container.querySelector('.block-spoken')?.textContent).toBe('기본 스킬 시험학생일');
  });

  // direction.md 4.2 "사본 기호": the copied student's face with the two sheets on its corner.
  it('puts the two sheets on a copy, hidden, and says it as "사본" with the target', () => {
    const { container } = draw(
      { type: 'copy', id: 'b7', studentId: 10001, target: { kind: 'boss' } },
      () => {},
    );

    expect(container.querySelector('li')?.className).toContain('block-copy');
    const symbol = container.querySelector('.skill-symbol');
    expect(symbol?.classList.contains('is-copy')).toBe(true);
    expect(symbol?.classList.contains('is-basic')).toBe(false);
    expect(symbol?.getAttribute('aria-hidden')).toBe('true');
    expect(symbol?.parentElement?.classList.contains('face-tile')).toBe(true);
    expect(container.querySelector('.block-spoken')?.textContent).toBe('사본 시험학생일');
    expect(screen.getByRole('button', { name: '사본 시험학생일, 대상 보스' })).toBeTruthy();
    // Nothing drawn says "사본".
    expect(container.querySelector('.student-figure')?.textContent ?? '').not.toContain('사본');
  });

  it('puts the arrow after the name for a student without a face', () => {
    const { container } = draw({ type: 'basic', id: 'b3', studentId: 20002 });

    expect(container.querySelector('.face-tile')).toBeNull();
    const symbol = container.querySelector('.skill-symbol');
    expect(symbol?.previousElementSibling?.classList.contains('student-name')).toBe(true);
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

  // direction.md 4.2 "EX 단계 태그 표시": the badge where the basic skill's circle goes, and the
  // tag's full name in the hidden text and the name bubble.
  it('puts an EX step tag’s badge on the face and says the tag’s full name', () => {
    const { container } = draw(
      { type: 'ex', id: 'b8', studentId: 10001, exTagId: 701, target: { kind: 'boss' } },
      () => {},
    );

    const badge = container.querySelector('.ex-tag-badge');
    expect(badge?.parentElement?.classList.contains('face-tile')).toBe(true);
    expect(badge?.getAttribute('aria-hidden')).toBe('true');
    expect(badge?.textContent).toBe('충전1');
    expect(container.querySelector('.skill-symbol')).toBeNull();
    expect(container.querySelector('.block-spoken')?.textContent).toBe('EX 1충전 시험학생일');
    expect(screen.getByRole('button', { name: 'EX 1충전 시험학생일, 대상 보스' })).toBeTruthy();
    expect(container.querySelector('.face-tile')?.getAttribute('data-name')).toBe(
      '시험학생일 1충전',
    );
    // The full name is not drawn.
    expect(container.querySelector('.student-figure')?.textContent ?? '').not.toContain('1충전');
  });

  it('draws the badge after the name for a student without a face', () => {
    const { container } = draw({ type: 'ex', id: 'b9', studentId: 20002, exTagId: 703 });

    const badge = container.querySelector('.ex-tag-badge');
    expect(badge?.classList.contains('is-filled')).toBe(true);
    expect(badge?.previousElementSibling?.classList.contains('student-name')).toBe(true);
    expect(container.querySelector('.block-spoken')?.textContent).toBe(
      'EX 연사모드 진입 시험학생삼',
    );
  });

  it('draws a tag the names lack as a plain EX', () => {
    const { container } = draw({ type: 'ex', id: 'b10', studentId: 10001, exTagId: 999 });

    expect(container.querySelector('.ex-tag-badge')).toBeNull();
    expect(container.querySelector('.block-spoken')?.textContent).toBe('EX 시험학생일');
    expect(container.querySelector('.face-tile')?.getAttribute('data-name')).toBe('시험학생일');
  });

  it('chooses the block on a plain click of its face', () => {
    const onPress = vi.fn();
    const { container } = draw({ type: 'ex', id: 'b6', studentId: 10001 }, onPress);

    (container.querySelector('.face-tile') as HTMLElement).click();
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
