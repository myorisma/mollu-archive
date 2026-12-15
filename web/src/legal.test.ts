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

  it('is the edition both texts name', () => {
    for (const name of ['terms', 'privacy'] as const) {
      expect([...text(name).matchAll(/^- 판: (\d+)$/gm)].map((line) => Number(line[1]))).toEqual([
        TERMS_VERSION,
      ]);
    }
  });
});

// The texts are published with these blanks still open: main fills each from the account or the
// user's decision before release (legal-draft-notes.md, section 1). Release needs this list empty;
// a blank added or filled without updating it fails here.
describe('the blanks left in the legal texts', () => {
  it('are exactly these, until release fills them', () => {
    const blanks = (name: 'terms' | 'privacy') => text(name).match(/〔[^〕]*〕/g) ?? [];
    expect(blanks('terms')).toEqual(['〔시행일: 사용자 결정〕']);
    expect(blanks('privacy')).toEqual([
      '〔AWS 계약 법인명: 계정에서 확인 후 기입〕',
      '〔AWS 계약 법인명: 계정에서 확인 후 기입〕',
      '〔국가 목록: AWS 안내에서 확인 후 기입, 확인한 날짜 함께〕',
      '〔AWS 계약 법인명: 계정에서 확인 후 기입〕',
      '〔AWS 연락처: 확인 후 기입〕',
      '〔시행일: 사용자 결정〕',
    ]);
    // The earlier editions' list ends edition 1 on the day edition 2 starts.
    const page = readFileSync(join(import.meta.dirname, 'pages/PrivacyPage.tsx'), 'utf8');
    expect(page.match(/〔[^〕]*〕/g)).toEqual(['〔시행일: 사용자 결정〕']);
  });
});
