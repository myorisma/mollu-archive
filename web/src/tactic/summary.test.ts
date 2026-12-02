import { describe, expect, it } from 'vitest';
import { listItem } from '../testing/listFixtures';
import { itemNames, publishedText, summaryPreview } from './summary';

describe('the summary card', () => {
  // Plan 4.4: the first card's badges come from the item's own tag list.
  it('names the EX step tags of the item', () => {
    const tag = {
      id: 7,
      name: '시동',
      mark: 'start',
      number: null,
      modeState: null,
      order: 1,
    } as const;
    const names = itemNames(listItem({ exTags: [tag] }));
    expect(names.exTag({ type: 'ex', id: 'a', studentId: 10001, exTagId: 7 })).toEqual(tag);
  });

  it('draws the chips in slot order and the first card', () => {
    const preview = summaryPreview(listItem());
    expect(preview.kind).toBe('card');
    if (preview.kind !== 'card') return;
    expect(preview.members.map((member) => member.slot)).toEqual(['striker1', 'special1']);
    expect(preview.card.timing).toEqual({ type: 'cost', value: 6.5 });
  });

  it('draws the chips alone when the first party has no card', () => {
    expect(summaryPreview(listItem({ firstCard: null })).kind).toBe('members');
    expect(summaryPreview(listItem({ firstCard: undefined })).kind).toBe('members');
  });

  it('has one line in place of an empty preview (a document the server could not read)', () => {
    expect(
      summaryPreview(listItem({ members: [], firstCard: null, students: [], gimmicks: [] })),
    ).toEqual({ kind: 'none' });
  });

  it('writes the day it went public, with the year when it is not this one', () => {
    const now = new Date('2026-11-30T00:00:00Z');
    expect(publishedText('2026-11-29T03:00:00Z', now)).toBe('11월 29일');
    // Korea's day: 15:30 UTC is past midnight there.
    expect(publishedText('2026-01-01T15:30:00Z', now)).toBe('1월 2일');
    expect(publishedText('2025-12-31T14:00:00Z', now)).toBe('2025년 12월 31일');
  });
});
