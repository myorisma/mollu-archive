import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import baseline from './testing/design-baseline.json';

// Design checks over the source text (web/CLAUDE.md; numbers are direction.md sections). Closed
// lists live here; ratchets (per-file counts that only go down) in testing/design-baseline.json.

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

/** The attribute text of every intrinsic JSX element, with `{…}` expressions left out. */
function intrinsicAttributes(text: string): { tag: string; attributes: string }[] {
  return [...text.matchAll(/<([a-z][\w-]*)\b/g)].map((m) => {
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
const TAG_CLASSES = `boss-row-tags form-badge future-kind future-next-badge home-chip home-chip-none
  home-chips home-hero-tag home-note-kind home-server-tag home-story-tags inquiry-chip inquiry-chips
  inquiry-kind inquiry-kinds kind-tag lock-chip lock-chip-go lock-chip-sub lock-tag mys-badge
  nav-badge news-kind pal-ex-tag pal-ex-tag-name pal-ex-tag-words palette-chips picker-picked-pill
  plate-tag plate-tag-icon plate-tag-word portrait-badge report-chip report-chips rr-chip-face
  rr-count-badge rr-exchange-chip rr-gauge-tags rr-kind-archive rr-kind-fes rr-kind-limited
  rr-kind-regular rr-spick-chip rr-spick-chips rr-spick-tag schedule-tag sd-badge sd-badge-icon
  sd-badges sd-chip sd-skill-kind sd-tags skill-band-tag star-chip star-chip-caret star-chip-i
  star-chip-none star-chip-value student-chip student-chip-badge student-chip-image tag`;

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
  /^border(-[a-z]+)*-radius$/.test(p) && !v.includes('var(--radius-') && !/^(0|inherit)$/.test(v);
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
    counts(STYLES, ({ raw }) => (lineCount(raw) > 600 ? lineCount(raw) : 0)),
    'Move rules to a new area file, in order, imported from styles.css; at most 600 lines (2.6).',
  ],
  [
    'T13 raw img',
    counts(SOURCES, ({ text }) => text.split(/<img\b/).length - 1),
    'Draw pictures with <StudentFace>, <StudentPortrait>/<PortraitPicture> or usePicture() (1.4).',
  ],
  [
    'T13 inline style',
    counts(SOURCES, ({ text }) => text.split('style={{').length - 1),
    'Put the look in the area style file; pass a value as a CSS variable (2.6).',
  ],
];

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
      intrinsicAttributes(text)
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

  it.each(RATCHETS)('%s only goes down (testing/design-baseline.json)', (key, found, fix) => {
    const base: Record<string, number> = baseline[key];
    const problems: string[] = [];
    for (const file of new Set([...Object.keys(base), ...Object.keys(found)])) {
      const [now, was] = [found[file] ?? 0, base[file] ?? 0];
      const at = `"${key}" → "${file}"`;
      if (now > was) problems.push(`${file}: ${now}, baseline ${at} is ${was}. ${fix}`);
      if (now < was) problems.push(`${file}: ${now}, below its baseline: lower ${at} to ${now}.`);
    }
    expect(problems).toEqual([]);
  });

  it('names only files that exist in web/CLAUDE.md', () => {
    const card = readFileSync(join(SRC, '..', 'CLAUDE.md'), 'utf8');
    const named = [...card.matchAll(/(?:src\/)?([\w/.-]+\.(?:tsx|ts|css))\b/g)].map((m) => m[1]);
    expect(named.length).toBeGreaterThan(20);
    expect(named.filter((file) => !existsSync(join(SRC, file)))).toEqual([]);
  });
});
