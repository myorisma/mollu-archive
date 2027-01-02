import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { onlyRule, ROOT, RULES, type Rule, SOURCE } from './testing/styleRules';

/** Every declaration of [property] in the sheet whose value passes [keep], as "at-rules selector: value". */
function declarationsNamed(
  property: string,
  keep: (value: string) => boolean = () => true,
): string[] {
  return RULES.flatMap((rule) => {
    const value = rule.declarations.get(property);
    return value !== undefined && keep(value)
      ? [`${[...rule.within, rule.selector].join(' ')}: ${value}`]
      : [];
  });
}

/** Every declaration of [property] whose value is not allowed, as "at-rules selector: value". */
function outside(property: string, allowed: (value: string) => boolean): string[] {
  return declarationsNamed(property, (value) => !allowed(value));
}

// --focus is a ring colour, held to 3:1; words in a link's blue take --link, held to 4.5:1 on every
// page background, --ground included (direction.md 2.3, 51.1: #0b6fd6 is 4.29:1 on the ground).
describe('the words in blue', () => {
  it('take --link, never the focus ring colour', () => {
    expect(
      RULES.filter((rule) => rule.declarations.get('color') === 'var(--focus)').map(
        (rule) => rule.selector,
      ),
    ).toEqual([]);
    for (const selector of ['.future-date small.is-now']) {
      expect(onlyRule(selector).get('color'), selector).toBe('var(--link)');
    }
  });
});

describe('the 미래시 kind colour', () => {
  it('is set by the .k-* class alone: no rule of equal weight sets --kc after it', () => {
    // A .future-bar or panel card that set --kc itself, after .k-event, would paint every bar grey.
    const setters = RULES.filter((rule) => rule.declarations.has('--kc')).map(
      (rule) => rule.selector,
    );
    expect(setters).not.toContain('.future-bar');
    expect(setters).not.toContain('.future-next > li');
  });
});

describe('the color tokens', () => {
  it('are the only place that uses light-dark()', () => {
    // The fallback below repeats the tokens of :root only. A light-dark() anywhere else would
    // lose its color in browsers without it; a rule takes the token instead (var(--paper)).
    const isRootToken = (rule: Rule, name: string) =>
      rule.declarations === ROOT && name.startsWith('--');
    const elsewhere = RULES.flatMap((rule) =>
      [...rule.declarations]
        .filter(([name, value]) => value.includes('light-dark(') && !isRootToken(rule, name))
        .map(([name]) => [...rule.within, rule.selector, name].join(' ')),
    );
    expect(elsewhere).toEqual([]);
  });
});

// A var() of a name nothing defines drops its whole declaration without a word.
describe('a var() without a fallback', () => {
  it('names a custom property that the sheet or a component defines', () => {
    const src = import.meta.dirname;
    const scripts = globSync('**/*.{ts,tsx}', { cwd: src, exclude: ['**/*.test.{ts,tsx}'] })
      .map((file) => readFileSync(join(src, file), 'utf8'))
      .join('\n');
    const defined = new Set([
      ...RULES.flatMap((rule) => [...rule.declarations.keys()]),
      ...[...scripts.matchAll(/['"](--[\w-]+)['"]/g)].map((match) => match[1]),
    ]);
    const used = RULES.flatMap((rule) =>
      [...rule.declarations.values()].flatMap((value) =>
        [...value.matchAll(/var\((--[\w-]+)\)/g)].map((match) => match[1]),
      ),
    );
    expect([...new Set(used)].filter((name) => !defined.has(name))).toEqual([]);
  });
});

// Light is the default for everyone; dark is only for the person who picks it (direction.md 2.2).
describe('the default theme', () => {
  it('turns dark only with data-theme="dark" on <html>', () => {
    // Every color-scheme of the sheet, in order. `dark` on any other rule would turn that part dark
    // for everyone, and `light dark` would let the OS choose inside it. A dark box of its own
    // (direction.md 2.6, step 7) changes this list.
    const schemes = RULES.filter((rule) => rule.declarations.has('color-scheme')).map((rule) =>
      [
        ...rule.within,
        `${rule.selector} { color-scheme: ${rule.declarations.get('color-scheme')} }`,
      ].join(' '),
    );
    expect(schemes).toEqual([
      ':root { color-scheme: only light }',
      ':root[data-theme="dark"] { color-scheme: dark }',
      '@supports not (color: light-dark(#fff, #000)) :root, :root[data-theme] { color-scheme: only light }',
    ]);
  });

  it('never follows the OS setting', () => {
    // Not even in a comment, so that nobody brings back a rule for one part of the page.
    expect(SOURCE).not.toContain('prefers-color-scheme');
  });
});

// direction.md 3.3, 3.4: six steps of type and two weights, and a slant only where it is
// asked for.
describe('the type', () => {
  it('uses only the weights 500 and 700', () => {
    // Not bold, normal or any other number: the font has these two (direction.md 3.3).
    expect(declarationsNamed('font-weight').length).toBeGreaterThan(0);
    expect(outside('font-weight', (value) => value === '500' || value === '700')).toEqual([]);
  });

  it('sets a size only with a step', () => {
    expect(declarationsNamed('font-size').length).toBeGreaterThan(0);
    // Nothing below the steps: the label tabs retired the 10px and 9px badges (direction.md 4.2
    // "Label tabs"). Off the steps, the formation card's star digit, a share of the card's height
    // (direction.md 27 "편성 card at 80%").
    expect(
      outside('font-size', (value) => /^var\(--size-(2xs|xs|sm|md|lg|xl|2xl)\)$/.test(value)),
    ).toEqual([
      // The label tab on a face, 11px so more of the face shows (direction.md 38.3).
      '.face-tab-layer > .label-tab: 11px',
      // The shared help button's "?" (direction.md 70): 17px Bold on the page help's 30 by 28 plate,
      // 13px Bold in the inline help's 20px circle.
      '.help-button-face: 17px',
      '.help-button.is-inline .help-button-face: 13px',
      '.fcard-digit: calc(20.8 * var(--fc-ch))',
      // The 명함 꾸미기 button, 13px Bold, and the swatch names, 11px Bold (direction.md 5.10b).
      '.namecard-decorate > span: 13px',
      '.namecard-swatch-name: 11px',
      // The 명함's name, shrunk with the card so the longest name stays one line, and its 대표
      // 대사 at 15px (direction.md 5.10b "Name fit").
      '.namecard-name: min(var(--size-lg), 100cqi / 17)',
      '.namecard-quote p: 15px',
      // The home's event hero: the name and the time left as a share of the content width, the
      // run 15px (13px on the scene at a phone) (direction.md 62.2).
      '.home-hero-name: clamp(1.25rem, 2.2cqi, 2rem)',
      '.home-hero-run: 15px',
      '.home-hero-left: clamp(1.25rem, 2cqi, 1.75rem)',
      '.home-hero.is-scene .home-hero-name: clamp(1.25rem, 2.4cqi, 2.25rem)',
      // The home's 13px titles, chips and links, and its 11px region tags and link marks
      // (direction.md 62.7, 62.8, 62.9).
      '.home-pickups-title: 13px',
      '.home-chip: 13px',
      '.home-story-original: 11px',
      '@container home (inline-size < 60rem) .home-hero.is-scene .home-hero-run: 13px',
      // The My tactics card's display words, the game's difficulty card at size 작게 2 (direction.md
      // 5.8 "내 택틱"): the faint boss name, the boss and the difficulty, the party count's number,
      // and on a phone both words and line 3.
      '.ig-none: 2.25rem',
      '.ig-boss-name: 1.375rem',
      '.ig-diff: 1.375rem',
      '.pc b: 1.25rem',
      '@media (width < 40rem) .ig-boss-name:where(:not(.future-card *)), .ig-diff: 1.125rem',
      '@media (width < 40rem) .ig-meta:where(:not(.future-card *)): 0.8125rem',
      // The 미래시 raid card's name, 20px, 18px on a phone (direction.md 52.1).
      '.future-card .ig-boss-name: 1.25rem',
      // The 미래시 pickup zone's text stand-ins for "Pick Up!" and "New", the pictures' size
      // (direction.md 55.2, 55.3).
      '.pickup-tab.is-text: 28px',
      '.pickup-new.is-text: 13px',
      '@container card-column (inline-size < 34rem) .future-card .ig-boss-name: 1.125rem',
      // The 미래시 timeline's lane names and bar names, 13px Bold (direction.md 43.5 item 5).
      '.future-lane-name: 13px',
      '.future-bar: 13px',
      '.future-mark: 13px',
      // The 관리 문의 count, 11px Bold (direction.md 66.6).
      '.nav-badge: 11px',
      // The record card's text stand-in for the Pick Up! picture, the picture's size (63.4).
      '.rr-pu.is-text: 18px',
      // 내 모집 기록's event line, 13px Bold (direction.md 63.0).
      '.rr-event-line: 13px',
      // 통계 layout b: the summary values 17px, a card's name 15px, its rates 19px and the result
      // counts 18px, all Bold (direction.md 63.3).
      '.rr-stat-sum dd: 17px',
      '.rr-stat-head h3: 15px',
      '.rr-stat-figures strong: 19px',
      '.rr-stat-results dd: 18px',
      // 일본 서버 순위: the value box's rank 17px and score 13px, the counts under the difficulty
      // names 11px, and the 「≈」 between parts 16px (direction.md 88.13).
      '.rank-read-box > b: 17px',
      '.rank-read-box > span: 13px',
      '.rank-label.is-count: 11px',
      '.rank-gap: 16px',
      // The short window's 쿠폰 beta tag, 11px inside its tile (direction.md 106.1).
      '@media (width >= 64rem) @media (29rem < height < 45rem) .frame-side[data-nav="tiles"]:not([data-collapsed]) .frame-nav-group[data-group="top"] .frame-beta .plate-tag: 11px',
    ]);
    // The 12px is for the faces' names and their bubble, a chip name's bracket, the form badge, the
    // palette's note on the boss's gimmicks, the editor's copy warning, the
    // specs' small lines, the labels and the rail flyout's group name, only (direction.md 3.3,
    // 4.2, 5.5, 5.8, 31.2).
    expect(declarationsNamed('font-size', (value) => value === 'var(--size-2xs)')).toEqual([
      '.student-chip .student-name-variant: var(--size-2xs)',
      '.form-badge: var(--size-2xs)',
      '.face-tile::after: var(--size-2xs)',
      // The label tabs on skill pieces and a palette row's kind tag (direction.md 4.2, 5.8).
      '.label-tab: var(--size-2xs)',
      // The shared tag's small size (components/Tag.tsx).
      '.plate-tag.is-s: var(--size-2xs)',
      // The formation card's variant line, its form plate, a small card's name and a phone's role box (direction.md
      // 5.8 "편성 카드").
      // The fallback text of a missing picture and the longest names under a card (direction.md 44.2).
      '.fcard-noface: var(--size-2xs)',
      '.fcard-variant: var(--size-2xs)',
      '.form-plate: var(--size-2xs)',
      '.fcard-mini .fcard-noface: var(--size-2xs)',
      '@media (width < 48rem) .fcard-base.is-long: var(--size-2xs)',
      '@media (width < 48rem) .fcard-role: var(--size-2xs)',
      '.spec-order: var(--size-2xs)',
      '.student-figure: var(--size-2xs)',
      // The editor's copy warning under a card's memo (direction.md 5.8).
      '.copy-warning: var(--size-2xs)',
      // The growth table's name: the variant line and the 조력자 badge's letter (direction.md 32.2).
      '.growth-name-variant: var(--size-2xs)',
      '.growth-assist: var(--size-2xs)',
      '.growth-error: var(--size-2xs)',
      // The chip on the locked editor's frame (direction.md 5.8 "Locked editor").
      '.lock-chip: var(--size-2xs)',
      // The tag's name under the student's name on a palette step-tag row (direction.md 36.3).
      '.pal-ex-tag-name: var(--size-2xs)',
      '.clear-time-hint: var(--size-2xs)',
      // The steps header's count and the digit keys' plates (direction.md 29.8).
      '.steps-count: var(--size-2xs)',
      // The steps header's key hint caps, so the adders and the hint keep one row at 320 (57.2).
      '.steps-keys kbd: var(--size-2xs)',
      '.keys-menu-list kbd, .pal-key: var(--size-2xs)',
      // The card picture slot's paste hint and its line for a picture not stored yet, inside the
      // 3.75rem slot (direction.md 3.3, 32.10).
      '.picture-pending: var(--size-2xs)',
      // The home's small lines: the hero's tag, the 예상 mark, the pickup run and costume, the main
      // story's date and link and the birthday tiles' three lines (direction.md 62.2–62.8).
      '.home-pickup-line small: var(--size-2xs)',
      '.home-chip small: var(--size-2xs)',
      // The 메인 스토리 plate's part and the 공지 게시판 link (direction.md 71.4, 71.5).
      '.home-story-plate small: var(--size-2xs)',
      '.home-story-title: var(--size-2xs)',
      '.home-story-text small: var(--size-2xs)',
      '.home-updates-board: var(--size-2xs)',
      // 업데이트 소식's open notice: the count, the 점검 plate, each row's top line and sub line,
      // and "공식 공지" (direction.md 71.6).
      '.home-note-count: var(--size-2xs)',
      '.home-note-maint-k: var(--size-2xs)',
      '.home-note-kind: var(--size-2xs)',
      '.home-note-until: var(--size-2xs)',
      '.home-note-sub: var(--size-2xs)',
      '.home-birthdays .portrait-name: var(--size-2xs)',
      '.birthday-date, .birthday-dday, .birthday-today: var(--size-2xs)',
      // The list's notes under its rows and a phone's picked conditions (direction.md 5.9).
      '.filter-note: var(--size-2xs)',
      '.cond: var(--size-2xs)',
      // The closed season box's small line (direction.md 29.2).
      '.season-picker .boss-picker-box .boss-row-tags: var(--size-2xs)',
      // The student portrait's name block and its 복각 strip (direction.md 5.15).
      '.portrait-name: var(--size-2xs)',
      '.portrait-badge: var(--size-2xs)',
      // The 미래시 row's small lines: the date cell's, the kind, the state, the notes and the links (direction.md 43.1).
      '.future-date small: var(--size-2xs)',
      '.future-hint: var(--size-2xs)',
      // The raid card's season chip, 12px Bold (direction.md 52.2).
      '.future-season: var(--size-2xs)',
      // Its line 2, 12px Bold (direction.md 52.1).
      '.future-card .ig-meta: var(--size-2xs)',
      '.future-tl-span: var(--size-2xs)',
      '.future-weeks: var(--size-2xs)',
      // 보물찾기 (direction.md 92.6): an event name too wide for its room, the % sign, the ★ and a
      // narrow board's cells.
      '.tr-fit.is-small: var(--size-2xs)',
      '.tr-pct small: var(--size-2xs)',
      '.tr-star: var(--size-2xs)',
      '@container tr (inline-size < 40rem) .tr-cell: var(--size-2xs)',
      '.ev-detail-facts dt, .ev-stats dt: var(--size-2xs)',
      '.ev-reward-name: var(--size-2xs)',
      '.ev-tiles.is-small .ev-tile: var(--size-2xs)',
      '.ev-chance: var(--size-2xs)',
      // The event bonus 「+9」 under a reward's amount (direction.md 90.9).
      '.ev-plus: var(--size-2xs)',
      '.ev-enemy-line: var(--size-2xs)',
      // A report's note with its time on the admin's report list (direction.md 59.2).
      '.report-quote: var(--size-2xs)',
      // 제안/문의's body counter (direction.md 66.2).
      '.inquiry-counter: var(--size-2xs)',
      // The name under a new face in the Mollulog preview (direction.md 93.4).
      '.mys-import-face-name: var(--size-2xs)',
      '.mys-table-errors > p: var(--size-2xs)',
      // The student detail: a costume's name without its face, a skill's kind line (direction.md
      // 68.6, 68.7); a gift's name and grade word (68.8).
      // Redo 3 (68.18, 68.21): the terrain words, the 성장 단계 labels, and a 장비 tile's slot,
      // name, bonuses and 애용품 note.
      '.sd-terrain-word: var(--size-2xs)',
      '.sd-costume-name: var(--size-2xs)',
      '.sd-growth .sd-field-label, .sd-potential-label: var(--size-2xs)',
      '.sd-item-slot: var(--size-2xs)',
      '.sd-item-name: var(--size-2xs)',
      '.sd-item-stat: var(--size-2xs)',
      '.sd-gear-bond: var(--size-2xs)',
      '.sd-skill-kind: var(--size-2xs)',
      '.page .sd-gift-grade: var(--size-2xs)',
      '.sd-gift-name: var(--size-2xs)',
      // 내 모집 기록's small muted lines, ticks, chips and tags (direction.md 63.2 to 63.6).
      '.rr-quiet, .rr-count: var(--size-2xs)',
      '.rr-gauge-foot: var(--size-2xs)',
      '.rr-gauge-of: var(--size-2xs)',
      '.rr-ticks: var(--size-2xs)',
      '.rr-period-head: var(--size-2xs)',
      // 직접 고치기 at the period line's size (78.2 C part 5; design, 2026-12-24).
      '.rr-period-mileage .rr-period-fix: var(--size-2xs)',
      // 「초회!」 without the picture, in the lettering's 34 × 17 box (103; 2026-12-28).
      '.first-mark-text: var(--size-2xs)',
      '.rr-card-meta: var(--size-2xs)',
      '.rr-pulls: var(--size-2xs)',
      '.rr-result: var(--size-2xs)',
      '.rr-recorded: var(--size-2xs)',
      '.rr-unit: var(--size-2xs)',
      '.rr-label-hint: var(--size-2xs)',
      '.rr-sum: var(--size-2xs)',
      '.rr-warning-check: var(--size-2xs)',
      '.rr-counter: var(--size-2xs)',
      '.rr-values dt: var(--size-2xs)',
      '.rr-values small: var(--size-2xs)',
      // 통계 card r2 (95.1): the value labels, the "{n}명 기준", and ★3's one label line.
      '.rr-stats .rr-stat-pair dt: var(--size-2xs)',
      '.rr-stats .rr-stat-basis: var(--size-2xs)',
      '.rr-stat-star dd::before: var(--size-2xs)',
      '.rr-new-slot: var(--size-2xs)',
      // The marks of the 스택 bubble's drawn gauge (94.2), inside a picture named as a whole.
      '.rr-stack-picture-lens, .rr-stack-picture-slot: var(--size-2xs)',
      '.rr-stack-picture-mark: var(--size-2xs)',
      '.rr-ask-note: var(--size-2xs)',
      // The guide page's meta line, and its track labels in a guide under 24rem (direction.md 72.8).
      '.guide-meta: var(--size-2xs)',
      '@container guide (inline-size < 24rem) .guide-track-zero, .guide-track-text: var(--size-2xs)',
      // The pity exchange row's count (direction.md 78.1).
      '.rr-exchange-count: var(--size-2xs)',
      // The settings strip's 18px "?" face beside a 16px name (63.7a).
      '.rr-strip-pair .help-button.is-inline .help-button-face: var(--size-2xs)',
      // The byline from 14 letters (direction.md 53).
      '.read-by.is-long: var(--size-2xs)',
      // The read screen head's 수정일 and the docked player's bar on a phone (direction.md 5.10c).
      '.read-changed: var(--size-2xs)',
      '@media (width < 40rem) .read-player.is-dock .video-bar: var(--size-2xs)',
      '@media (width < 40rem) .read-player.is-dock .ig-sub.is-compact: var(--size-2xs)',
      // 보스 정보's 능력치 heads on a phone (design on PR 557).
      '@container raids (inline-size < 30rem) .raid-stat-table thead th: var(--size-2xs)',
      // 일본 서버 순위's words over and under the plot (direction.md 88.13).
      '.rank-label, .rank-gap: var(--size-2xs)',
      // 쿠폰: a code of 25 characters or more on a card about a 320 window wide (89.2).
      '@container cp-card (max-width: 19.99rem) .cp-code.is-long: var(--size-2xs)',
      // 모집 추천: the 조력자 line under a share (106.3), the column head, 2xs Bold (106.2 "Widths"),
      // and a folded line's fact (106.4).
      '.pk-share-assist: var(--size-2xs)',
      '@container pk-list (width >= 48rem) .pk-columns: var(--size-2xs)',
      '.pk-fold-fact: var(--size-2xs)',
      // 학생 상세 총력전·대결전: the card's fact lines, a build cell's count and the narrow form's
      // group over a value (direction.md 106.6).
      '.sr-card-split, .sr-card-count: var(--size-2xs)',
      '.sr-build-count: var(--size-2xs)',
      '@container sr (inline-size < 44rem) .sr-value-label: var(--size-2xs)',
      // The rail flyout's group name (direction.md 31.2).
      // The foot's name from 14 letters (direction.md 31.4).
      '.frame-account .account-name.is-long: var(--size-2xs)',
      '@media (width >= 64rem) .frame-flyout-title: var(--size-2xs)',
    ]);
    // The shorthand would set a size and a weight past the two checks above; controls only take
    // the text's font.
    expect(outside('font', (value) => value === 'inherit')).toEqual([]);
  });

  it('never fakes a bold, and slants only with .slant', () => {
    expect(ROOT.get('font-synthesis-weight')).toBe('none');
    expect(ROOT.get('font-synthesis-style')).toBe('none');
    expect(declarationsNamed('font-synthesis-weight')).toEqual([':root: none']);
    expect(declarationsNamed('font-synthesis-style')).toEqual([':root: none', '.slant: auto']);
    expect(declarationsNamed('font-style')).toEqual(['.slant: italic']);
    expect(declarationsNamed('font-synthesis')).toEqual([]);
  });
});

// direction.md 2.1, 2.2, 4.2 "얼굴 둘레와 바탕", 5.8, 16 (2026-11-30): the faces' ground, their
// edge, and the palette that keeps their colors when it is off.
describe('the student faces', () => {
  it('are never drawn in gray', () => {
    // Only the board card's like heart is grayed, when the viewer did not like the tactic
    // (direction.md 5.9 "Liked and not liked"), and the locked editor's 퍼펙트 적용 switch, which
    // holds no face (5.8 "Locked editor"); and the faces of 내 학생's 미보유 cards, grey by the
    // user's decision (67.2), with the drawn shape that stands in for a missing picture; and a new
    // face the Mollulog preview leaves out, as a 미보유 card (93.4); and a not-owned student in the
    // event page's bonus lists, the same look (90.3, user 2026-12-24). Nothing else, and no other face.
    expect(declarationsNamed('filter', (value) => value.includes('grayscale'))).toEqual([
      '.editor-lock.is-locked .growth-switch: grayscale(1)',
      '.mine-likes:not(.is-liked) .like-heart: grayscale(1) brightness(0.8)',
      '.portrait.is-missing :is(.portrait-face, .portrait-image, .portrait-shape): grayscale(1) contrast(0.85)',
      '.mys-card.is-missing :is(.portrait-face, .portrait-image, .portrait-shape): grayscale(1) contrast(0.85)',
      '.mys-import-face:has(> input:not(:checked)) .mys-import-face-pic: grayscale(1) contrast(0.85)',
    ]);
  });
});

describe('the rounding (direction.md 4.1)', () => {
  // Buttons and chips are round rects, never pills. Only marks and dots may be fully round.
  // The portrait's drawn head and shoulders are marks too (direction.md 5.15).
  const MARKS = [
    '.copy-warning-mark',
    '.visibility-dot',
    '.portrait-shape::before',
    '.portrait-shape > span',
    '.account-state.is-linked::before',
    // The home's face chips, 28px round (direction.md 62.3).
    '.home-chip img, .home-chip-none',
    // 업데이트 소식's pickup face chips, 24px round (direction.md 71.6).
    '.home-note-face img, .home-note-noface',
    // The toast's 20px round mark (direction.md 65.4).
    '.toast-mark',
    // 내 모집 기록's round faces and the warnings' round "!" (direction.md 63.4, 63.5, 63.6).
    '.rr-chip-face',
    '.rr-pick-face',
    '.rr-warning-mark',
    // The banner row's drawn radio mark, as the share dialog's (design audit E11).
    '.rr-pick-dot',
    // The inline "?" and its focus ring (direction.md 70), and the switch knob (72.2).
    '.help-button.is-inline .help-button-face',
    '.help-button.is-inline:focus-visible',
    '.rr-switch input::after',
  ];

  it('draws no pill and no circle except the marks', () => {
    const round = (value: string) =>
      value.includes('--radius-pill') || value.includes('999px') || value.includes('50%');
    const found = declarationsNamed('border-radius', round).filter(
      (line) => !MARKS.some((mark) => line.startsWith(`${mark}:`)),
    );
    expect(found).toEqual([]);
  });
});

describe('the vertical place of digits and Latin capitals (direction.md 3.4)', () => {
  it('is the only place of that drop, and nothing else sets the place of .num', () => {
    const others = RULES.filter(
      (rule) => rule.selector !== '.num' && /\.num\b/.test(rule.selector),
    );
    expect(others.map((rule) => rule.selector)).toEqual([]);
    expect(
      RULES.filter((rule) => rule.declarations.get('top') === 'round(0.075em - 0.5px, 0.5px)'),
    ).toHaveLength(1);
  });
});

describe('the game button family as the primary (direction.md 5.2, 30)', () => {
  it('retires the sky primary button and its hover token', () => {
    expect(RULES.filter((rule) => rule.selector.includes('primary-button'))).toEqual([]);
    expect(ROOT.has('--sky-hover')).toBe(false);
    // Still the 넣을 자리 border and the party notice's bar.
    expect(ROOT.has('--sky-press')).toBe(true);
  });
});

describe('the scrollbar keeps its room on every page (direction.md 33.2)', () => {
  it('sizes no box from 100vw, which counts the gutter it cannot use', () => {
    const wide = RULES.filter((rule) =>
      [...rule.declarations.entries()].some(
        ([name, value]) => !name.startsWith('--') && value.includes('100vw'),
      ),
    );
    // The dropdown list is placed in its box, not the viewport; its 100vw only bites under 22rem,
    // narrower than any window with a classic scrollbar. The 단축키 list hangs off a button, so it
    // has no wider box to size from; its 100vw only trims it to the window. The 미래시 intro
    // (direction.md 52.8) sizes from its title row instead (QA of PR 255).
    expect(wide.map((rule) => rule.selector)).toEqual([
      '.keys-menu-list:not([hidden])',
      '.dropdown-list',
    ]);
  });
});

describe('the page ground and the raised surfaces (direction.md 51.1)', () => {
  it("keeps every fixed layer of the editor out of the page's container", () => {
    // From 48rem the editor's page is a container (direction.md 5.8), the containing block of a
    // position: fixed box. The fixed layers in the editor are in the top layer (dialogs, the star
    // popover, the drag copy) or show only in narrower windows, where the page is no container:
    // the add panel's bottom sheet, and the star chip whose popover falls back to fixed.
    expect(
      RULES.filter((rule) => rule.declarations.get('container')?.startsWith('page')).map((rule) =>
        [...rule.within, rule.selector].join(' '),
      ),
    ).toEqual([
      '@media (width >= 48rem) .site-frame > .page:has(> .editor)',
      // The 미래시's wide column (direction.md 52.5); the page has no fixed layer.
      '.site-frame > .page:has(> .future)',
      '.site-frame > .page:has(> .read)',
    ]);
    expect(onlyRule('.add-panel', ['@media (width < 48rem)']).get('position')).toBe('fixed');
    const starPicker = readFileSync(
      join(import.meta.dirname, 'components', 'editor', 'StarPicker.tsx'),
      'utf8',
    );
    const phone = /const PHONE = '\(width < ([\d.]+)rem\)';/.exec(starPicker);
    expect(Number(phone?.[1])).toBeLessThanOrEqual(48);
  });
});

describe('the disabled policy (direction.md 51.4)', () => {
  it('has no "not allowed" cursor anywhere', () => {
    expect(SOURCE).not.toMatch(/not-allowed/);
  });

  it('leaves an unavailable control as it is under the pointer: its hover skips aria-disabled', () => {
    const controls =
      /\.(button|link-button|tool-button|login-provider|student-chip|card-move-button|pager-item)\b[^,]*:hover/;
    const loose = RULES.filter((rule) =>
      rule.selector
        .split(/,\s*/)
        .some((part) => controls.test(part) && !part.includes('aria-disabled')),
    ).map((rule) => rule.selector);
    expect(loose).toEqual([]);
  });
});

describe('the links (direction.md 51.2b)', () => {
  it('underline nothing but the logout being sent', () => {
    const underlined = RULES.filter((rule) =>
      [...rule.declarations].some(
        ([name, value]) => name.startsWith('text-decoration') && value.includes('underline'),
      ),
    ).map((rule) => rule.selector);
    expect(underlined).toEqual(['.frame-foot .link-button[aria-disabled="true"]']);
  });
});

describe('the login popup head', () => {
  it('has no band or title plate token left (direction.md 5.10a, 2026-12-28)', () => {
    expect(SOURCE).not.toMatch(/--(dialog-band-top|dialog-band-foot|title-plate)\b/);
  });
});
