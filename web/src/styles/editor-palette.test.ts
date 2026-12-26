import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('the 시작 체력 fields (direction.md 27, 32.9)', () => {
  it('stand their numbers at the right, against the unit', () => {
    const field = onlyRule('.start-hp-input');
    expect(field.get('text-align')).toBe('end');
    expect(field.get('font-variant-numeric')).toBe('tabular-nums');
  });

  it('are underlines, 2px --focus on focus (never sky), red with a faint fill while empty (Q28 가)', () => {
    const field = onlyRule('.start-hp-input');
    expect(field.get('border')).toBe('0');
    expect(field.get('border-bottom')).toBe('1.5px solid var(--line-strong)');
    expect(field.get('background')).toBe('transparent');
    expect(onlyRule('.start-hp-input:focus').get('border-bottom')).toBe('2px solid var(--focus)');
    const empty = onlyRule('.start-hp-input.is-wanted');
    expect(empty.get('border-bottom')).toBe('2px solid var(--error)');
    expect(empty.get('background')).toContain('var(--error)');
  });

  it("put the lock in the drag handles' column (Q20)", () => {
    const lock = onlyRule('.fixed-divider-lock');
    const handle = onlyRule('.drag-handle');
    expect(lock.get('left')).toBe(handle.get('left'));
    expect(lock.get('width')).toBe(handle.get('width'));
  });
});

describe('the folds and the season box (direction.md 29.2)', () => {
  it('gives the three fold summaries one drawn chevron at the right end', () => {
    const summary = onlyRule('.fold-summary');
    expect(summary.get('padding-right')).toBe('3.5rem');
    expect(summary.get('list-style')).toBe('none');
    const mark = onlyRule('.fold-summary::after');
    expect(['width', 'height', 'right', 'top', 'translate'].map((name) => mark.get(name))).toEqual([
      '16px',
      '16px',
      'var(--space-4)',
      '50%',
      '0 -50%',
    ]);
    expect(mark.get('background-color')).toBe('var(--ink)');
    expect(mark.get('mask-image')).toBe('url("../assets/fold-chevron.svg")');
    expect(onlyRule('details[open] > .fold-summary::after').get('rotate')).toBe('180deg');
    // The turn moves only for those who allow motion; the hover only where there is one.
    expect(
      onlyRule('.fold-summary::after', ['@media (prefers-reduced-motion: no-preference)']).get(
        'transition',
      ),
    ).toBe('rotate 0.2s ease');
    expect(onlyRule('.fold-summary:hover', ['@media (hover: hover)']).get('background')).toBe(
      'var(--fog)',
    );
    expect(onlyRule('.fold-summary:focus-visible').get('outline-offset')).toBe('-2px');
    expect(
      onlyRule('.fold-summary::after', ['@media (forced-colors: active)']).get('background-color'),
    ).toBe('canvastext');
    // 상세 조건 keeps the same drawing at its start, turned over when open.
    expect(onlyRule('.filter-detail-chevron').get('mask-image')).toBe(
      'url("../assets/fold-chevron.svg")',
    );
    expect(
      onlyRule('.filter-detail-toggle[aria-expanded="true"] .filter-detail-chevron').get('rotate'),
    ).toBe('180deg');
    // In forced colors it is painted in the system's button text, not the author's ink.
    expect(
      onlyRule('.filter-detail-chevron', ['@media (forced-colors: active)']).get(
        'background-color',
      ),
    ).toBe('buttontext');
  });
});

describe('the palette pieces (direction.md 38.2)', () => {
  it('stand the grip in a 14px gutter left of the frame, 4px from it, vertically centred', () => {
    const piece = onlyRule('.pal');
    expect(
      ['position', 'width', 'margin-inline-start', 'padding'].map((name) => piece.get(name)),
    ).toEqual(['relative', 'calc(100% - 14px)', '14px', '0 4px']);
    const grip = onlyRule('.pal > svg:first-child');
    expect(
      ['position', 'left', 'top', 'transform', 'margin-inline-end'].map((name) => grip.get(name)),
    ).toEqual(['absolute', '-16px', '50%', 'translatey(-50%)', undefined]);
  });

  it('set an EX step tag row 34px in, on three tracks, its line from the parent grip to its own', () => {
    const row = onlyRule('.pal-ex-tag');
    expect(
      ['width', 'margin-inline-start', 'grid-template-columns'].map((name) => row.get(name)),
    ).toEqual(['calc(100% - 34px)', '34px', 'auto minmax(0, 1fr) auto']);
    expect(onlyRule('.pal-ex-tag .student-name').get('grid-column')).toBe('2 / 4');
    expect(onlyRule('.pal-ex-tag-name').get('grid-column')).toBe('2');
    expect(onlyRule('.pal-ex-tag > .pal-end').get('grid-column')).toBe('3');
    const line = onlyRule('.pal-ex-tag::before');
    expect([line.get('left'), line.get('width')]).toEqual(['-31px', '14px']);
  });
});

describe('the page ground and the raised surfaces (direction.md 51.1)', () => {
  it('leaves the old fog panel looks to the surface', () => {
    for (const selector of ['.filter', '.steps-box']) {
      const own = onlyRule(selector);
      expect(
        ['border', 'border-radius', 'background', 'padding'].filter((name) => own.has(name)),
        selector,
      ).toEqual(selector === '.steps-box' ? ['padding'] : []);
    }
    // The steps box keeps its edge-to-edge head band: no padding, the head's top corners its own.
    expect(onlyRule('.steps-box').get('padding')).toBe('0');
    expect(onlyRule('.steps-head').get('border-radius')).toBe(
      'calc(var(--radius-surface) - 1px) calc(var(--radius-surface) - 1px) 0 0',
    );
    // The 편성 area is split from the steps by the surfaces, not a dotted rule.
    expect(onlyRule('.party-setup').has('border-bottom')).toBe(false);
    // One track no wider than the content box: the 320 card row past it (a classic scrollbar) must
    // not widen the fold and the table under it past the surface's edges.
    expect(onlyRule('.party-setup').get('grid-template-columns')).toBe('minmax(0, 1fr)');
    // It keeps the surface's usual padding (docs PR 323), but for 12px at the sides under 22.5rem,
    // so the four phone cards stay inside it at 320.
    const narrow = onlyRule('.party-setup', ['@media (width < 22.5rem)']);
    expect(narrow.get('--surface-pad-x')).toBe('12px');
    expect(narrow.get('padding-inline')).toBe('var(--surface-pad-x)');
    // (The surface itself, not a box inside it.)
    expect(
      RULES.filter(
        (rule) =>
          /(^|[\s,>])\.party-setup(\.[-\w]+)*$/.test(rule.selector) &&
          [...rule.declarations.keys()].some((name) =>
            /^padding(-inline|-left|-right)?$/.test(name),
          ),
      ).map((rule) => [...rule.within, rule.selector].join(' ')),
    ).toEqual(['@media (width < 22.5rem) .party-setup']);
    // On a phone the 학생 상세 스펙 fold bleeds through the 편성 surface's padding to its inner edges,
    // one full-width band with only its top and bottom hairlines, and the 성장 표 bleeds through the
    // fold's 8px inset to the same edges, so the table never overhangs a hairline's end (docs PR 329).
    // The fold's top and bottom lines and the body's dotted line run the band's whole width; its
    // words get the surface's side padding back.
    const fold = onlyRule('.party-setup .growth', ['@media (width < 40rem)']);
    expect(fold.get('margin-inline')).toBe('calc(-1 * var(--surface-pad-x))');
    expect(fold.get('border-inline')).toBe('0');
    expect(fold.get('border-radius')).toBe('0');
    expect(fold.has('border-block')).toBe(false);
    expect(
      RULES.filter((rule) => rule.selector === '.party-setup .growth').map((rule) =>
        rule.within.join(' '),
      ),
    ).toEqual(['@media (width < 40rem)']);
    const summary = onlyRule('.party-setup .growth > summary', ['@media (width < 40rem)']);
    expect(summary.get('padding-left')).toBe('calc(var(--space-4) + var(--surface-pad-x))');
    // The chevron mirrors the words' inset, and a long summary stops short of it.
    expect(summary.get('padding-right')).toBe('calc(3.5rem + var(--surface-pad-x))');
    expect(onlyRule('.fold-summary').get('padding-right')).toBe('3.5rem');
    expect(
      onlyRule('.party-setup .growth > .fold-summary::after', ['@media (width < 40rem)']).get(
        'right',
      ),
    ).toBe('calc(var(--space-4) + var(--surface-pad-x))');
    expect(onlyRule('.fold-summary::after').get('right')).toBe('var(--space-4)');
    expect(
      onlyRule('.party-setup .growth-guides', ['@media (width < 40rem)']).get('padding-inline'),
    ).toBe('var(--surface-pad-x)');
    expect(onlyRule('.growth-body').get('border-top')).toBe('2px dotted var(--line)');
    // The scroll cue's frame carries the table out, square as the box.
    const frame = onlyRule('.party-setup .table-cue', ['@media (width < 40rem)']);
    expect(frame.get('margin-inline')).toBe('calc(-1 * var(--space-2))');
    expect(
      onlyRule('.party-setup .table-cue::after', ['@media (width < 40rem)']).get('border-radius'),
    ).toBe('0');
    const bleed = onlyRule('.party-setup .growth-scroll', ['@media (width < 40rem)']);
    expect(bleed.get('border-inline')).toBe('0');
    expect(bleed.get('border-radius')).toBe('0');
    expect(
      RULES.filter((rule) => rule.selector === '.party-setup .growth-scroll').map((rule) =>
        rule.within.join(' '),
      ),
    ).toEqual(['@media (width < 40rem)']);
    expect(onlyRule('.growth-body', ['@media (width < 48rem)']).get('padding-inline')).toBe(
      'var(--space-2)',
    );
    // The palette stacks above the party while the editor's page content is under 49rem, a
    // container query from 48rem windows, the window rule below them (5.8 "Narrow screens"); the
    // hint and the one-column 택틱 정보 grid stay at 48rem. No 64rem window rule.
    expect(
      onlyRule('.site-frame > .page:has(> .editor)', ['@media (width >= 48rem)']).get('container'),
    ).toBe('page / inline-size');
    for (const within of [['@container page (inline-size < 49rem)'], ['@media (width < 48rem)']]) {
      expect(onlyRule('.editor-grid', within).get('grid-template-columns')).toBe('minmax(0, 1fr)');
      expect(onlyRule('.palette', within).get('position')).toBe('static');
      expect(onlyRule('.palette', within).get('max-height')).toBe('none');
    }
    expect(
      RULES.filter((rule) => rule.selector === '.editor-grid').map((rule) => rule.within.join(' ')),
    ).toEqual(['', '@media (width < 48rem)', '@container page (inline-size < 49rem)']);
    expect(
      RULES.some(
        (rule) =>
          rule.within.includes('@media (width < 64rem)') && /editor|palette/.test(rule.selector),
      ),
    ).toBe(false);
    expect(onlyRule('.cover-grid', ['@media (width < 48rem)']).get('grid-template-columns')).toBe(
      'minmax(0, 1fr)',
    );
    expect(onlyRule('.pc-notice', ['@media (width < 48rem)']).get('display')).toBe('block');
    // A divider's corner ground is the steps box's own.
    expect(onlyRule('.edit-steps > li:where(.step-divider-edit)').get('background')).toBe(
      'var(--surface)',
    );
  });
});
