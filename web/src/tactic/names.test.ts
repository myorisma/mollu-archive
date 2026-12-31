import { describe, expect, it } from 'vitest';
import { TacticNames, UNKNOWN_GIMMICK, UNKNOWN_STUDENT } from './names';

describe('TacticNames', () => {
  it('finds a student and a gimmick by id', () => {
    const names = new TacticNames(
      [
        {
          id: 10001,
          name: '테스트학생',
          tacticRole: 'dealer',
          imageUrl: '/images/a.webp',
          attackType: 'pierce',
        },
      ],
      [{ id: 32, name: '시험 부위', playerAction: true, arrowBefore: true, studentTarget: false }],
    );

    expect(names.student(10001)).toEqual({
      id: 10001,
      name: '테스트학생',
      role: null,
      formNo: null,
      label: '테스트학생',
      imageUrl: '/images/a.webp',
      attackType: 'pierce',
      tacticRole: 'dealer',
      // Not given: taken as having one, as the editor does.
      hasUniqueItem: true,
    });
    expect(names.gimmick(32)).toEqual({
      id: 32,
      name: '시험 부위',
      playerAction: true,
      arrowBefore: true,
      studentTarget: false,
    });
  });

  it('adds the tactic role only to students who share a name', () => {
    const names = new TacticNames(
      [
        { id: 1, name: '호시노(무장)', tacticRole: 'tanker', imageUrl: null },
        { id: 2, name: '호시노(무장)', tacticRole: 'dealer', imageUrl: null },
        { id: 3, name: '아코', tacticRole: 'supporter', imageUrl: null },
      ],
      [],
    );

    expect(names.student(1).label).toBe('호시노(무장) · 탱커');
    expect(names.student(2).label).toBe('호시노(무장) · 딜러');
    expect(names.student(2).role).toBe('딜러');
    expect(names.student(3).label).toBe('아코');
  });

  it('tells two forms apart by their number, and the role only what the number does not', () => {
    const names = new TacticNames(
      [
        { id: 1, name: '호시노(무장)', tacticRole: 'tanker', imageUrl: null, formNo: 1 },
        { id: 2, name: '호시노(무장)', tacticRole: 'dealer', imageUrl: null, formNo: 2 },
        { id: 3, name: '같은이름', tacticRole: 'tanker', imageUrl: null, formNo: 1 },
        { id: 4, name: '같은이름', tacticRole: 'dealer', imageUrl: null, formNo: 1 },
        { id: 5, name: '아코', tacticRole: 'supporter', imageUrl: null, formNo: null },
      ],
      [],
    );

    expect(names.student(1)).toMatchObject({ formNo: 1, role: null, label: '호시노(무장) 폼 1' });
    expect(names.student(2)).toMatchObject({ formNo: 2, role: null, label: '호시노(무장) 폼 2' });
    expect(names.student(3).label).toBe('같은이름 폼 1 · 탱커');
    expect(names.student(4).label).toBe('같은이름 폼 1 · 딜러');
    expect(names.student(5)).toMatchObject({ formNo: null, label: '아코' });
  });

  it('stands in for what the response lacks', () => {
    const names = new TacticNames([], []);

    expect(names.student(9).name).toBe(UNKNOWN_STUDENT);
    expect(names.student(9).imageUrl).toBeNull();
    expect(names.gimmick(9)).toEqual({
      id: 9,
      name: UNKNOWN_GIMMICK,
      playerAction: false,
      arrowBefore: false,
      studentTarget: false,
    });
    expect(names.student(9).formNo).toBeNull();
    expect(names.student(9).attackType).toBeNull();
    expect(names.student(9).tacticRole).toBeNull();
  });

  // Spec 6.2: an EX block's tag from the response's list; a tag the list lacks is a plain EX.
  it('finds the EX step tag an EX block points at', () => {
    const tag = {
      id: 7,
      name: '1충전',
      mark: 'charge',
      number: 1,
      modeState: null,
      order: 1,
      targetCount: 1,
    } as const;
    const names = new TacticNames([], [], [tag]);

    expect(names.exTag({ type: 'ex', id: 'a', studentId: 1, exTagId: 7 })).toEqual(tag);
    expect(names.exTag({ type: 'ex', id: 'a', studentId: 1, exTagId: 8 })).toBeNull();
    expect(names.exTag({ type: 'ex', id: 'a', studentId: 1 })).toBeNull();
    expect(names.exTag({ type: 'basic', id: 'a', studentId: 1 })).toBeNull();
  });
});
