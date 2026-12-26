import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import baseline from './testing/design-baseline.json';

// Design checks over the source text (web/CLAUDE.md; numbers are direction.md sections). Closed
// lists live here; ratchets (per-file counts that may not grow) in testing/design-baseline.json.

const SRC = import.meta.dirname;
const posix = (path: string) => relative(SRC, path).replaceAll('\\', '/');

function walk(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

/** Each style file with its comments taken out, and its raw line count. */
const STYLES = walk(join(SRC, 'styles'))
  .filter((path) => path.endsWith('.css'))
  .map((path) => {
    const raw = readFileSync(path, 'utf8');
    return { file: posix(path), raw, css: raw.replace(/\/\*[\s\S]*?\*\//g, '') };
  });

/** The app's .ts and .tsx files (no tests, test support or generated types), comments out. */
const SOURCES = walk(SRC)
  .map(posix)
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$|^testing\/|^generated\//.test(file))
  .map((file) => ({
    file,
    text: readFileSync(join(SRC, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`\w])\/\/.*$/gm, '$1'),
  }));

/** [file, n] for every file where n > 0. */
function counts<T extends { file: string }>(files: T[], measure: (f: T) => number) {
  return Object.fromEntries(
    files.map((f) => [f.file, measure(f)] as const).filter(([, n]) => n > 0),
  );
}

/** CSS declarations as [property, value]. */
const declarations = (css: string) =>
  [...css.matchAll(/([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g)].map((m) => [m[1], m[2].trim()] as const);

/**
 * The attribute text of every intrinsic JSX element, and of the components that pass their props on
 * to one (IgField, IgTextArea, HelpButton), with `{…}` expressions left out.
 */
function jsxAttributes(text: string): { tag: string; attributes: string }[] {
  return [...text.matchAll(/<([a-z][\w-]*|IgField|IgTextArea|HelpButton)\b/g)].map((m) => {
    let depth = 0;
    let attributes = '';
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const c = text[i];
      if (c === '{') depth++;
      else if (c === '}') depth--;
      else if (depth === 0 && c === '>') break;
      else if (depth === 0) attributes += c;
    }
    return { tag: m[1], attributes };
  });
}

// T4 (direction.md 69): the tag, chip, badge, pill and kind classes there are. A new look of that
// kind is `<Tag>`, `<KindTag>` or `<SoonTag>` (components/Tag.tsx); the hand-made ones below go
// away screen by screen in the 69 rollout: take a name out of the list with its last rule.
// kind-word, raid-kind and raid-dated-kind are kind words, not tags (88.7); they stay.
const TAG_CLASSES = `boss-row-tags form-badge future-kind home-chip home-chip-none home-chips
  home-hero-tag home-note-kind home-story-tags inquiry-chip inquiry-chips inquiry-kind
  inquiry-kinds kind-word lock-chip lock-chip-go lock-chip-sub lock-tag mys-badge nav-badge
  pal-ex-tag pal-ex-tag-name pal-ex-tag-words palette-chips picker-picked-pill plate-tag
  plate-tag-icon plate-tag-word portrait-badge raid-dated-kind raid-kind report-chips rr-chip-face
  rr-exchange-chip rr-gauge-tags rr-spick-tag sd-badge sd-badge-icon sd-skill-kind sd-tags
  skill-band-tag star-chip star-chip-caret star-chip-i star-chip-none star-chip-value student-chip
  student-chip-badge student-chip-image`;

// T11: patterns pinned in the app's source, with the only files that may hold them. The clipboard
// belongs to CopyButton (66.8); ShareDialog and Namecard predate it and move at their next change.
const PINS: [RegExp, string[], string][] = [
  [
    /<(select|datalist)\b|type=["'](date|time|color|datetime-local|month|week)["']/,
    [],
    'a native select, datalist or date/time/colour input: use <Dropdown>, <TogglePlate> or <IgField> (40.4)',
  ],
  [
    /(?<![\w.])(window\.)?(confirm|alert)\(/,
    [],
    'confirm() or alert(): use <ConfirmDialog> (components/Dialog.tsx) or useToast() (54, 65.4)',
  ],
  [
    /<dialog\b/,
    ['components/Dialog.tsx', 'components/FrameDrawer.tsx'],
    'a raw <dialog>: use <Dialog>, <ConfirmDialog> or <ReasonDialog> (5.8)',
  ],
  [
    /navigator\.clipboard/,
    ['components/CopyButton.tsx', 'components/ShareDialog.tsx', 'components/Namecard.tsx'],
    'navigator.clipboard: use <CopyButton> (components/CopyButton.tsx, 66.8)',
  ],
];

const OFF =
  'use aria-disabled={off || undefined} and ignore the press (ig-*, text-action, pager-item draw it).';
const lineCount = (raw: string) => raw.split('\n').length - (raw.endsWith('\n') ? 1 : 0);
const isRadius = (p: string, v: string) =>
  /^border(-[a-z]+)*-radius$/.test(p) &&
  !/var\(--radius-(?!pill\b)/.test(v) &&
  !/^(0|inherit)$/.test(v);
const AREA_STYLES = STYLES.filter(({ file }) => file !== 'styles/tokens.css');

// Ratchets: [baseline key, count per file, what to use instead].
const RATCHETS: [keyof typeof baseline, Record<string, number>, string][] = [
  [
    'T1 raw colour',
    counts(
      AREA_STYLES,
      ({ css }) =>
        declarations(css).filter(([, v]) => /#[0-9a-f]{3,8}\b|\b(rgb|hsl)a?\(/i.test(v)).length,
    ),
    'Use a token from styles/tokens.css (add one there with light-dark() if none fits; 2.6).',
  ],
  [
    'T2 radius literal',
    counts(STYLES, ({ css }) => declarations(css).filter(([p, v]) => isRadius(p, v)).length),
    'Use var(--radius-s) (32px tall or less) or var(--radius-m); never a pill (4.1).',
  ],
  [
    'T10 lines over 600',
    // tokens.css is left out: light-dark() stays in it alone (card rule 2), so it cannot split.
    counts(AREA_STYLES, ({ raw }) => (lineCount(raw) > 600 ? lineCount(raw) : 0)),
    'Move rules to a new area file, in order, imported from styles.css; at most 600 lines (2.6).',
  ],
  [
    'T13 raw img',
    counts(SOURCES, ({ text }) => text.split(/<img\b/).length - 1),
    'Draw pictures with <StudentFace>, <StudentPortrait>/<PortraitPicture> or usePicture() (1.4).',
  ],
  [
    'T13 inline style',
    // Also `style={` with the object on the next line (`{ … } as CSSProperties`).
    counts(SOURCES, ({ text }) => text.split(/style=\{\s*\{/).length - 1),
    'Put the look in the area style file; pass a value as a CSS variable (2.6).',
  ],
];

// A count above its baseline fails; a lower one passes, so a PR in flight never breaks on another's
// cleanup. Whoever lowers a count lowers its baseline in the same PR.
const LOWER =
  'When a count drops, lower its baseline in testing/design-baseline.json in the same PR.';
function grown(
  key: string,
  base: Record<string, number>,
  found: Record<string, number>,
  fix: string,
) {
  return Object.entries(found)
    .filter(([file, now]) => now > (base[file] ?? 0))
    .map(
      ([file, now]) =>
        `${file}: ${now}, baseline "${key}" → "${file}" is ${base[file] ?? 0}. ${fix} ${LOWER}`,
    );
}

describe('design lint', () => {
  it('T4 keeps the closed list of tag, chip, badge, pill and kind classes', () => {
    const listed = TAG_CLASSES.split(/\s+/);
    const names = new Set(
      STYLES.flatMap(({ css }) => [...css.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1])),
    );
    const tagLike = [...names].filter((n) => /(^|-)(tag|chip|badge|pill|kind)s?(-|$)/.test(n));
    expect([
      ...tagLike
        .filter((n) => !listed.includes(n))
        .map((n) => `.${n} is new: use <Tag>, <KindTag> or <SoonTag> (components/Tag.tsx, 69).`),
      ...listed
        .filter((n) => !names.has(n))
        .map((n) => `.${n} is gone: take it out of TAG_CLASSES.`),
    ]).toEqual([]);
  });

  it('T5 has no native disabled: aria-disabled keeps the focus (51.4)', () => {
    const markup = SOURCES.flatMap(({ file, text }) =>
      jsxAttributes(text)
        .filter(({ attributes }) => /(^|\s)disabled(?![\w-])/.test(attributes))
        .map(({ tag }) => `${file}: <${tag} disabled>: ${OFF}`),
    );
    const selectors = STYLES.filter(({ css }) => /:disabled\b|\[disabled\b/.test(css)).map(
      ({ file }) => `${file}: a :disabled or [disabled] selector: select [aria-disabled="true"].`,
    );
    expect([...markup, ...selectors]).toEqual([]);
  });

  it('T11 pins native pickers, confirm and alert, raw dialogs and the clipboard', () => {
    const problems = PINS.flatMap(([pattern, allowed, fix]) =>
      SOURCES.filter(({ file, text }) => pattern.test(text) && !allowed.includes(file)).map(
        ({ file }) => `${file}: ${fix}.`,
      ),
    );
    expect(problems).toEqual([]);
  });

  it.each(RATCHETS)('%s does not grow (testing/design-baseline.json)', (key, found, fix) => {
    expect(grown(key, baseline[key], found, fix)).toEqual([]);
  });

  it('lets a ratchet count fall below its baseline and fails one above it', () => {
    const base = { 'styles/a.css': 3, 'styles/b.css': 2 };
    expect(grown('T1 raw colour', base, { 'styles/a.css': 1 }, 'Fix.')).toEqual([]);
    expect(grown('T1 raw colour', base, { 'styles/a.css': 4, 'styles/c.css': 1 }, 'Fix.')).toEqual([
      `styles/a.css: 4, baseline "T1 raw colour" → "styles/a.css" is 3. Fix. ${LOWER}`,
      `styles/c.css: 1, baseline "T1 raw colour" → "styles/c.css" is 0. Fix. ${LOWER}`,
    ]);
  });

  it('names only files that exist in web/CLAUDE.md', () => {
    const card = readFileSync(join(SRC, '..', 'CLAUDE.md'), 'utf8');
    const named = [...card.matchAll(/(?:src\/)?([\w/.-]+\.(?:tsx|ts|css))\b/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((file) => !existsSync(join(SRC, file)))).toEqual([]);
  });
});
