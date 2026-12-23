import { describe, expect, it } from 'vitest';
import type { MyStudent } from './api';
import { specForm } from './myStudents';
import {
  doneLine,
  pickLine,
  removeBody,
  removeTitle,
  splitPicks,
  starPress,
  weaponOff,
  weaponPress,
  withShown,
} from './myStudentsPicks';

const mine = (studentId: number, spec: MyStudent['spec'] = {}): MyStudent => ({
  studentId,
  spec,
  updatedAt: '2026-12-20T00:00:00Z',
});

describe('selection mode picks (direction.md 84.4)', () => {
  it('splits the picks by kind, in pick order', () => {
    const owned = new Map([
      [2, mine(2)],
      [4, mine(4)],
    ]);
    expect(splitPicks([3, 2, 1, 4], owned)).toEqual({ add: [3, 1], remove: [2, 4] });
  });

  it('adds every shown card after the picks, once', () => {
    expect(withShown([5, 1], [1, 2, 3])).toEqual([5, 1, 2, 3]);
    expect(withShown([1, 2], [1, 2])).toEqual([1, 2]);
  });

  it('counts the picks and leaves out a kind with none', () => {
    expect(pickLine(4, 2)).toBe('6명 선택 · 미보유 4 · 보유 2');
    expect(pickLine(4, 0)).toBe('4명 선택 · 미보유 4');
    expect(pickLine(0, 1)).toBe('1명 선택 · 보유 1');
  });

  it('says what was done', () => {
    expect(doneLine(3, 0)).toBe('3명을 보유로 등록했습니다.');
    expect(doneLine(0, 2)).toBe('2명을 내 학생에서 뺐습니다.');
    expect(doneLine(3, 2)).toBe('3명을 등록하고 2명을 뺐습니다.');
  });
});

describe('the remove confirm (direction.md 84.4, 84.5)', () => {
  it('names one student with its particle, and many by count', () => {
    expect(removeTitle(['아루'])).toBe('아루를 내 학생에서 뺄까요?');
    expect(removeTitle(['이오리(수영복)'])).toBe('이오리(수영복)을 내 학생에서 뺄까요?');
    expect(removeTitle(['아루', '히나'])).toBe('2명을 내 학생에서 뺄까요?');
  });

  it('lists the first five names, then the rest by count', () => {
    expect(removeBody(['아루', '이오리(수영복)'])).toBe(
      '아루, 이오리(수영복)의 레벨·스킬·장비 같은 성장 값도 함께 지워집니다. 되돌릴 수 없습니다.',
    );
    expect(removeBody(['가', '나', '다', '라', '마', '바', '사'])).toBe(
      '가, 나, 다, 라, 마 외 2명의 레벨·스킬·장비 같은 성장 값도 함께 지워집니다. 되돌릴 수 없습니다.',
    );
  });
});

describe('the compact popup stars (direction.md 84.5)', () => {
  const form = (spec: MyStudent['spec']) => specForm(mine(1, spec));

  it('sets 성급 by the star pressed and keeps 전무 when ★5 is pressed again', () => {
    expect(starPress(form({ star: 3 }), 5).star).toBe('5');
    expect(starPress(form({ star: 5, weaponStar: 2 }), 5).star).toBe('w2');
    const lowered = starPress(form({ star: 5, weaponStar: 2, weaponLevel: 30 }), 4);
    expect(lowered.star).toBe('4');
    expect(lowered.texts.weaponLevel).toBe('');
  });

  it('sets 전무 by the star pressed; the set one lowers by one, and at ★1 clears', () => {
    expect(weaponPress(form({ star: 5 }), 3).star).toBe('w3');
    expect(weaponPress(form({ star: 5, weaponStar: 3 }), 3).star).toBe('w2');
    const cleared = weaponPress(form({ star: 5, weaponStar: 1, weaponLevel: 20 }), 1);
    expect(cleared.star).toBe('5');
    expect(cleared.texts.weaponLevel).toBe('');
    // Off under ★5.
    expect(weaponPress(form({ star: 4 }), 2).star).toBe('4');
  });

  it('keeps 전무 레벨 off without 전무 ★1, and empties it only when a press drops 전무 ★', () => {
    expect(weaponOff(form({ star: 4 }))).toBe('5성부터 입력할 수 있습니다.');
    expect(weaponOff(form({ star: 5 }))).toBe('전무 ★1부터 입력할 수 있습니다.');
    expect(weaponOff(form({ star: 5, weaponStar: 1 }))).toBeNull();
    // A stored 전무 레벨 without 전무 ★ stays until a press takes 전무 ★ away (84.5 keeps values).
    expect(starPress(form({ star: 5, weaponLevel: 30 }), 5).texts.weaponLevel).toBe('30');
    expect(weaponPress(form({ star: 5, weaponLevel: 30 }), 1).texts.weaponLevel).toBe('30');
    expect(starPress(form({ star: 5, weaponStar: 2, weaponLevel: 30 }), 4).texts.weaponLevel).toBe(
      '',
    );
  });
});
