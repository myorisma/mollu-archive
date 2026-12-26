// Test support: the style sheet parsed into rules, and what more than one CSS test file reads
// from it. Not part of the app.

import { readStyles } from './styles';

// The color and type tokens of styles.css (docs/design/direction.md 2.6, 3.3, 3.4), and the type
// rules built on them, read as text: jsdom draws no CSS, and the browser tests (e2e/theme.spec.ts)
// see only the browser's own branch of each value. When a value changes here, change
// direction.md 2.1-2.3 or 3.3-3.4 with it.

export const SOURCE = readStyles();

export type Rule = { selector: string; declarations: Map<string, string> };

export type Theme = 'light' | 'dark';

/** Whitespace and case as the comparisons below need them: one space, and one after a comma. */
function normalize(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\(\s/g, '(')
    .replace(/\s\)/g, ')')
    .replace(/\s*,\s*/g, ', ')
    .trim()
    .toLowerCase();
}

/** The blocks at the top level of [css]: the text before each `{`, and the text inside it. */
function blocksOf(css: string): { prelude: string; body: string }[] {
  const blocks: { prelude: string; body: string }[] = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      if (depth === 0) open = i;
      depth++;
    } else if (css[i] === '}') {
      depth--;
      if (depth === 0) {
        blocks.push({ prelude: normalize(css.slice(start, open)), body: css.slice(open + 1, i) });
        start = i + 1;
      }
    }
  }
  if (depth !== 0) throw new Error('styles.css has unbalanced braces');
  return blocks;
}

function declarationsOf(body: string): Map<string, string> {
  const declarations = new Map<string, string>();
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (i === body.length || (c === ';' && depth === 0)) {
      const text = body.slice(start, i).trim();
      start = i + 1;
      if (!text) continue;
      const colon = text.indexOf(':');
      const name = text.slice(0, colon).trim();
      if (declarations.has(name)) throw new Error(`${name} twice in one rule`);
      declarations.set(name, normalize(text.slice(colon + 1)));
    }
  }
  return declarations;
}

/** Every style rule of [css] with the at-rules that hold them (@media, @supports) and their own. */
function rulesOf(css: string, within: string[] = []): (Rule & { within: string[] })[] {
  return blocksOf(css).flatMap(({ prelude, body }) =>
    body.includes('{')
      ? rulesOf(body, [...within, prelude])
      : [{ selector: prelude, declarations: declarationsOf(body), within }],
  );
}

/** [value] with every `light-dark(light, dark)` replaced by the branch for [theme]. */
export function pick(value: string, theme: Theme): string {
  const name = 'light-dark(';
  let result = '';
  let from = 0;
  for (let at = value.indexOf(name); at >= 0; at = value.indexOf(name, from)) {
    let depth = 0;
    let comma = -1;
    let end = -1;
    for (let i = at + name.length; i < value.length && end < 0; i++) {
      const c = value[i];
      if (c === '(') depth++;
      else if (c === ')' && depth > 0) depth--;
      else if (c === ')') end = i;
      else if (c === ',' && depth === 0) comma = i;
    }
    if (comma < 0 || end < 0) throw new Error(`Cannot read ${value}`);
    const branch =
      theme === 'light' ? value.slice(at + name.length, comma) : value.slice(comma + 1, end);
    result += value.slice(from, at) + branch.trim();
    from = end + 1;
  }
  return normalize(result + value.slice(from));
}

// Comments may say anything about the rules; only the rules are read.
export const ALL_RULES = rulesOf(SOURCE.replace(/\/\*[\s\S]*?\*\//g, ''));

export const RULES = ALL_RULES.filter((rule) => rule.selector !== '@font-face');

/** The declarations of the one rule for [selector] inside the at-rules [within]. */
export function onlyRule(selector: string, within: string[] = []): Map<string, string> {
  const found = RULES.filter(
    (rule) => rule.selector === selector && rule.within.join('\n') === within.join('\n'),
  );
  if (found.length !== 1) {
    throw new Error(`styles.css has ${found.length} rules for ${[...within, selector].join(' ')}`);
  }
  return found[0].declarations;
}

export const ROOT = onlyRule(':root');

export const FALLBACK = onlyRule(':root, :root[data-theme]', [
  '@supports not (color: light-dark(#fff, #000))',
]);

/** The value of each token in [theme], light-dark() resolved. */
export function tokens(theme: Theme): Map<string, string> {
  return new Map(
    [...ROOT]
      .filter(([name]) => name.startsWith('--'))
      .map(([name, value]) => [name, pick(value, theme)]),
  );
}

/** WCAG 2.2 relative luminance of a #rrggbb color. */
export function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(hex);
  if (!match) throw new Error(`${hex} is not #rrggbb`);
  const [r, g, b] = match.slice(1).map((part) => {
    const c = Number.parseInt(part, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

export const TYPES = ['red', 'amber', 'blue', 'purple', 'gray'] as const;
