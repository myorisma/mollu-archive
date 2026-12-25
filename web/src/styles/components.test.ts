import { describe, expect, it } from 'vitest';
import { onlyRule, ROOT, RULES } from '../testing/styleRules';

describe('the 미래시 kind colour', () => {
  it('"Pick Up!" words are one shared .pickup-word class, its dark rule dropping the stroke', () => {
    // The 미래시 and 내 모집 기록 stand-ins share it (55.1 A, 63.4); each keeps only its size.
    expect(ROOT.get('--pickup-word')).toBe('#fff');
    expect(ROOT.get('--pickup-stroke')).toBe('#1c3d6b');
    const word = onlyRule('.pickup-word');
    expect(word.get('color')).toBe('var(--pickup-word)');
    expect(word.get('-webkit-text-stroke')).toBe('4px var(--pickup-stroke)');
    expect(word.get('paint-order')).toBe('stroke fill');
    expect(onlyRule(':root[data-theme="dark"] .pickup-word').get('-webkit-text-stroke')).toBe('0');
    const copies = RULES.filter(
      (rule) => rule.selector !== '.pickup-word' && rule.declarations.has('-webkit-text-stroke'),
    ).map((rule) => rule.selector);
    expect(copies).not.toContain('.pickup-tab.is-text');
    expect(copies).not.toContain('.rr-pu.is-text');
    expect(onlyRule('.rr-pu.is-text').get('-webkit-text-stroke-width')).toBe('3px');
  });
});

describe('the framed plate (direction.md 4.2 "Frame spacing")', () => {
  it('puts the form badge 2px inside the plate, for the 44px face and the 32px target', () => {
    const badge = onlyRule('.block.is-framed .form-badge');
    expect(badge.get('top')).toBe('2px');
    expect(badge.get('left')).toBe('2px');
  });
});

describe('the vertical place of digits and Latin capitals (direction.md 3.4)', () => {
  it('drops .num in half-pixel steps, moving only the ink, with tabular figures', () => {
    const num = onlyRule('.num');
    expect(Object.fromEntries(num)).toEqual({
      position: 'relative',
      top: 'round(0.075em - 0.5px, 0.5px)',
      'font-variant-numeric': 'tabular-nums',
    });
  });

  it('gives no margin, padding or line height to .num, so nothing around it moves', () => {
    for (const property of ['margin', 'padding', 'line-height', 'display', 'transform']) {
      expect(onlyRule('.num').has(property)).toBe(false);
    }
  });
});

describe('the label tabs (direction.md 4.2 "Label tabs")', () => {
  it('draws an 18px tab in a 2px --line-strong edge, the face frame at its corner', () => {
    const tab = onlyRule('.label-tab');
    expect(['height', 'border', 'border-radius'].map((name) => tab.get(name))).toEqual([
      '18px',
      '2px solid var(--line-strong)',
      'var(--tab-r)',
    ]);
  });

  it('on a face: 16px and 11px, its inner corners round, never past the face (direction.md 38.3)', () => {
    const corner = onlyRule('.face-tab-layer > .label-tab');
    expect(
      ['--tab-r', 'right', 'bottom', 'height', 'max-width', 'font-size', 'border-radius'].map(
        (name) => corner.get(name),
      ),
    ).toEqual(['var(--radius-m)', '0', '0', '16px', '100%', '11px', '5px 0 var(--tab-r) 5px']);
    // A tab as wide as the face is cut by a layer of the face's shape; the tile does not clip, so
    // the name bubble stays whole.
    const layer = onlyRule('.face-tab-layer');
    expect(
      ['position', 'inset', 'overflow', 'border-radius'].map((name) => layer.get(name)),
    ).toEqual(['absolute', '0', 'hidden', 'var(--radius-m)']);
    expect(onlyRule('.face-tile').get('overflow')).toBeUndefined();
    const cell = onlyRule('.face-tab-layer > .label-tab .label-tab-number');
    expect([cell.get('margin'), cell.get('padding')]).toEqual(['1px 1px 1px 0', '1px 1.5px 0']);
  });

  it('insets the number cell 1.5px from the frame, its corner R − 3.5', () => {
    const cell = onlyRule('.label-tab-number');
    expect([cell.get('margin'), cell.get('border-radius')]).toEqual([
      '1.5px 1.5px 1.5px 0',
      '2px 1px calc(var(--tab-r) - 3.5px) 2px',
    ]);
  });
});
