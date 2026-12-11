import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// direction.md 40.4: no native <select>, <datalist> or native date, time, month, week or colour
// input anywhere. Read as text with the comments taken out first, so a comment may still name one.
// A guard, not a parser: a "*/" inside a string, or a ">" in an attribute before `type`, can hide one.

const SRC = import.meta.dirname;
const BANNED_TYPES = ['date', 'time', 'datetime-local', 'month', 'week', 'color'];

/** The code with block comments (JSX ones too) and line comments blanked, the lines kept. */
function withoutComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, '$1');
}

/** Each native picker in [code], as "line N: the tag". */
function nativePickers(code: string): string[] {
  const text = withoutComments(code);
  const lineOf = (index: number) => text.slice(0, index).split('\n').length;
  const found: string[] = [];
  for (const match of text.matchAll(/<(select|datalist)[\s>/]/g)) {
    found.push(`line ${lineOf(match.index)}: <${match[1]}>`);
  }
  // An input tag runs to its first ">" that is not an arrow's "=>".
  for (const match of text.matchAll(/<input\b(?:=>|[^>])*>/g)) {
    const type = /\btype=["'{`]*([\w-]+)/.exec(match[0])?.[1];
    if (type && BANNED_TYPES.includes(type)) {
      found.push(`line ${lineOf(match.index)}: <input type="${type}">`);
    }
  }
  return found;
}

function sources(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.tsx') && !entry.name.includes('.test.') ? [path] : [];
  });
}

describe('no native pickers (direction.md 40.4)', () => {
  it('finds none in web/src', () => {
    const found = sources(SRC).flatMap((path) =>
      nativePickers(readFileSync(path, 'utf8')).map((hit) => `${relative(SRC, path)} ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it('lets a comment name a <select>, and catches the elements and the input types', () => {
    expect(nativePickers('// A native `<select>` cannot hold a picture\n')).toEqual([]);
    expect(nativePickers('/* a <select> here */\n{/* <datalist> */}\n')).toEqual([]);
    expect(nativePickers('const a = <select value="x">\n')).toEqual(['line 1: <select>']);
    expect(nativePickers('\n<datalist id="d" />\n')).toEqual(['line 2: <datalist>']);
    expect(
      nativePickers('<input\n  id={id}\n  onChange={(e) => go(e)}\n  type="month"\n/>\n'),
    ).toEqual(['line 1: <input type="month">']);
    expect(nativePickers('<input id={id} type="date" />\n')).toHaveLength(1);
    expect(nativePickers("<input type='color' />\n")).toHaveLength(1);
    expect(nativePickers('<input type={`date`} />\n')).toHaveLength(1);
    expect(nativePickers('<input type="text" />\n')).toEqual([]);
  });
});
