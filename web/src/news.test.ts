import { describe, expect, it } from 'vitest';
import { NEWS, newsLine, patchGroups, sortNews } from './news';

describe('몰루 아카이브 소식 files (home plan 5.2)', () => {
  it('every bundled file has a known kind, a date and its lines', () => {
    for (const entry of NEWS) {
      expect(entry.date, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title, entry.id).not.toBe('');
      if (entry.kind === 'notice')
        expect(entry.body.length + (entry.groups?.length ?? 0), entry.id).toBeGreaterThan(0);
      else expect(entry.kind, entry.id).toBe('patch');
    }
  });

  it('puts the newest date first, and on one date the later file name first', () => {
    const entries = sortNews({
      './content/news/2026-12-12-update.json': { kind: 'patch', date: '2026-12-12', title: 'a' },
      './content/news/2026-12-20-b.json': {
        kind: 'notice',
        date: '2026-12-20',
        title: 'b',
        body: [],
      },
      './content/news/2026-12-20-c.json': {
        kind: 'notice',
        date: '2026-12-20',
        title: 'c',
        body: [],
      },
      './content/news/2026-12-15-d.json': {
        kind: 'notice',
        date: '2026-12-15',
        title: 'd',
        body: [],
      },
    });
    expect(entries.map((entry) => entry.id)).toEqual([
      '2026-12-20-c',
      '2026-12-20-b',
      '2026-12-15-d',
      '2026-12-12-update',
    ]);
  });

  it('names a notice by its title and a patch note by its group counts, empty groups dropped', () => {
    const [patch, notice] = sortNews({
      './a/2026-12-12-update.json': {
        kind: 'patch',
        date: '2026-12-12',
        title: '12월 12일 업데이트',
        added: ['가', '나'],
        changed: [],
        fixed: ['다', '라', '마', '바'],
      },
      './a/2026-12-01-notice.json': {
        kind: 'notice',
        date: '2026-12-01',
        title: '점검 안내',
        body: [],
      },
    });
    expect(newsLine(patch)).toBe('새로 생긴 것 2 · 고친 것 4');
    expect(patchGroups(patch).map((group) => group.name)).toEqual(['새로 생긴 것', '고친 것']);
    expect(newsLine(notice)).toBe('점검 안내');
  });
});

describe('a notice with headed groups', () => {
  it('keeps its groups in their order beside its body', () => {
    const [notice] = sortNews({
      './a/2026-12-23-guide.json': {
        kind: 'notice',
        date: '2026-12-23',
        title: '안내',
        body: [],
        groups: [
          { name: '가', lines: ['하나', '둘'] },
          { name: '나', lines: ['셋'] },
        ],
      },
    });
    expect(notice.kind === 'notice' && notice.groups).toEqual([
      { name: '가', lines: ['하나', '둘'] },
      { name: '나', lines: ['셋'] },
    ]);
    expect(newsLine(notice)).toBe('안내');
  });
});

// The user-approved text of the first entry (2026-12-23), word for word as approved: the bold
// title, then each bold group name and its "- " lines. A changed word in the file fails here.
const APPROVED_FIRST = `**몰루 아카이브에서 할 수 있는 것**

**둘러보기**
- 홈: 지금 열려 있는 이벤트와 픽업, 전투 콘텐츠, 이번 달 생일을 한눈에 볼 수 있어요. 한국·일본 서버의 공식 업데이트 공지도 모아 두었어요.
- 미래시: 한국 서버에 앞으로 올 일정을 달마다 미리 볼 수 있어요.
- 택틱: 총력전·대결전 택틱을 보스와 학생 조건으로 찾아 읽을 수 있어요.
- 학생부: 모든 학생을 한곳에서 둘러보고, 학생마다 능력치·스킬·고유 무기·프로필과 전신 그림을 볼 수 있어요.

**로그인하면**
- 택틱을 직접 작성해 공유하고, 마음에 드는 택틱에 좋아요를 눌러 모아 볼 수 있어요.
- 내 학생의 성장 상태를 기록해 두고 학생 상세에서 바로 불러올 수 있어요.
- 지금은 새 가입을 받지 않아요. 가입이 열리면 소식으로 알릴게요.

**준비 중이에요**
- 시즌·보스 정보, 메인 스토리, 이벤트 스토리, 쿠폰
`;

describe('the first entry (2026-12-23)', () => {
  it('is the approved text, word for word', () => {
    const entry = NEWS.find((each) => each.id === '2026-12-23-guide');
    if (entry?.kind !== 'notice') throw new Error('no 2026-12-23-guide notice');
    expect(entry.date).toBe('2026-12-23');
    const lines = [`**${entry.title}**`, ...entry.body];
    for (const group of entry.groups ?? []) {
      lines.push('', `**${group.name}**`, ...group.lines.map((line) => `- ${line}`));
    }
    expect(`${lines.join('\n')}\n`).toBe(APPROVED_FIRST);
  });
});
