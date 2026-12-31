import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// direction.md 5.2a (user, 2027-01-01, "노랑으로하고 노랑 버튼을 오른쪽으로 통일해"): in every
// button row the partner (취소, 닫기, 건너뛰기) comes before the yes, in the DOM as on screen.
// Read as text: a row is a <p> with one of the row classes, and a partner that is the last of two or
// more controls stands on the yes's side. A guard, not a parser: a row built from variables
// ({stay}{leave}) holds no tags and is not checked here. Left out: the two-target picker, whose two
// white buttons are 「1명으로 정하기」 before 「닫기」 by 56.3.

const SRC = import.meta.dirname;
const ROW = /<p\s+className=[^>]*\b(?:dialog-actions|admin-actions|panel-actions)\b[^>]*>/g;
const CONTROL = /<(button|SubmitButton|Link)\b[\s\S]*?(?:<\/\1>|\/>)/g;
const KEPT = '1명으로 정하기';
const PARTNER = />\s*(?:수정 )?(?:취소|닫기|건너뛰기)\s*</;

/** Each row in [code] whose last control is a partner, as "line N". */
function partnerLast(code: string): string[] {
  const lineOf = (index: number) => code.slice(0, index).split('\n').length;
  const found: string[] = [];
  for (const row of code.matchAll(ROW)) {
    const end = code.indexOf('</p>', row.index);
    const controls = [...code.slice(row.index, end).matchAll(CONTROL)].map((match) => match[0]);
    if (controls.some((control) => control.includes(KEPT))) continue;
    if (controls.length >= 2 && PARTNER.test(controls[controls.length - 1])) {
      found.push(`line ${lineOf(row.index)}`);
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

describe('the yes on the right of its pair (direction.md 5.2a)', () => {
  it('finds no row in web/src with its partner last', () => {
    const found = sources(SRC).flatMap((path) =>
      partnerLast(readFileSync(path, 'utf8')).map((hit) => `${relative(SRC, path)} ${hit}`),
    );
    expect(found).toEqual([]);
  });

  it('catches a partner after the yes, and lets the partner come first', () => {
    const row = (inside: string) => `<p className="dialog-actions">\n${inside}\n</p>`;
    const yes = '<button type="button" onClick={go}>\n  지우기\n</button>';
    const no = '<button type="button" className="dialog-cancel" onClick={stop}>\n  취소\n</button>';
    expect(partnerLast(row(`${yes}\n${no}`))).toEqual(['line 1']);
    expect(partnerLast(row(`${no}\n${yes}`))).toEqual([]);
    expect(partnerLast(row(no))).toEqual([]);
    expect(
      partnerLast(
        '<p className="admin-actions">\n<SubmitButton>수정 저장</SubmitButton>\n<button>수정 취소</button>\n</p>',
      ),
    ).toEqual(['line 1']);
  });
});
