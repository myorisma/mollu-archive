import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TERMS_VERSION } from './legal';

/** A legal text as it ships, read from its file (a path, not a URL: jsdom's URL is not node's). */
const text = (name: 'terms' | 'privacy') =>
  readFileSync(join(import.meta.dirname, 'pages/legal', `${name}.md`), 'utf8');

describe('TERMS_VERSION', () => {
  it("is the server's mollu.auth.terms-version", () => {
    const settings = readFileSync(
      join(import.meta.dirname, '../../server/src/main/resources/application.yml'),
      'utf8',
    );
    const lines = [...settings.matchAll(/^\s*terms-version:\s*(\d+)\s*$/gm)];

    expect(lines).toHaveLength(1);
    expect(Number(lines[0][1])).toBe(TERMS_VERSION);
  });

  it('lives in code only: neither text has a version line', () => {
    for (const name of ['terms', 'privacy'] as const) {
      expect(text(name)).not.toMatch(/^- [^:\n]+: \d+$/m);
    }
  });
});

// The texts were published with blanks (〔…〕) that were filled from the account or the user's
// decision before release (legal-draft-notes.md, section 1). Released, none is left.
describe('the blanks in the legal texts', () => {
  it('are all filled', () => {
    expect(text('terms').match(/〔[^〕]*〕/g)).toBeNull();
    expect(text('privacy').match(/〔[^〕]*〕/g)).toBeNull();
  });
});

// 5절's first sentence, the user's own wording (2026-12-23, "1 포괄적으로 (추천)"; spec 11.4).
describe('the terms 5절', () => {
  it('starts with the sentence that lets the operator reset what a member set', () => {
    const section = text('terms').split('## 5. 콘텐츠 숨김과 이용 제한\n\n')[1];
    expect(section.split('\n')[0]).toMatch(
      /^4절에 해당하면 운영자는 회원이 올리거나 정한 내용\(콘텐츠, 닉네임, 명함 등\)을 숨기거나 지우거나 기본값으로 바꿀 수 있고, 되풀이하면 작성을 정지할 수 있습니다\. 조치와 이유는 해당 화면에 보여 드리며, /,
    );
  });
});

// A placeholder such as "(배포일)" would ship as it is: the start date is always a real date.
describe('the 시행일 line', () => {
  it('is a date in each legal text', () => {
    for (const name of ['terms', 'privacy'] as const) {
      expect(text(name), name).toMatch(/^- 시행일: \d{4}년 \d{1,2}월 \d{1,2}일$/m);
      expect(text(name), name).not.toMatch(/^- 시행일: (?!\d{4}년 \d{1,2}월 \d{1,2}일$).*$/m);
    }
  });
});
