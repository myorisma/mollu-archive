import { describe, expect, it } from 'vitest';
import { KIND_LABEL, KIND_TAG, NEWS, newsLine, patchGroups, sortNews } from './news';

describe('몰루 아카이브 소식 files (home plan 5.2)', () => {
  it('labels the update kind 업데이트 in info with the up glyph, and the others muted', () => {
    expect(KIND_LABEL).toEqual({ notice: '공지', update: '업데이트', patch: '패치 노트' });
    expect(KIND_TAG.update).toEqual({ tone: 'info', glyph: 'up' });
    expect(KIND_TAG.notice).toEqual({ tone: 'muted' });
    expect(KIND_TAG.patch).toEqual({ tone: 'muted' });
  });

  it('every bundled file has a known kind, a date and its lines', () => {
    for (const entry of NEWS) {
      expect(entry.date, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title, entry.id).not.toBe('');
      expect(Object.keys(KIND_LABEL), entry.id).toContain(entry.kind);
      if (entry.kind !== 'patch')
        expect(entry.body.length + (entry.groups?.length ?? 0), entry.id).toBeGreaterThan(0);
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
- 메인 스토리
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

// The 2026-12-24 update news as the user approved it ("이대로 확정"), in the same shape as above.
const APPROVED_1224 = `**12월 24일 업데이트**

**새로 생겼어요 (beta)**
- 시즌·보스 정보(beta): 총력전·대결전 시즌 일정과 보스별 정보를 한곳에서 볼 수 있어요.
- 이벤트 스토리(beta): 이벤트 목록과 이벤트마다 보너스 학생을 볼 수 있어요.
- 쿠폰(beta): 지금 쓸 수 있는 쿠폰 코드를 보고, 등록한 쿠폰을 표시해 둘 수 있어요.

**내 모집 기록**
- 11월 10일 이후 배너는 모집 횟수만 적으면 기간마다 사용한 청휘석과 남은 티켓이 자동으로 계산돼요.
- 계산이 실제와 다르면 기간마다 직접 고칠 수 있어요.
- 학생을 이름으로 찾아 넣고, 반천장 실패는 자동으로 세어 줘요.
- 통계에서 픽업 1명당 사용한 청휘석을 볼 수 있어요.

**내 학생**
- 필터가 학생부와 같아져서 모집 유형·지형 적성·학교·무기 종류로도 고를 수 있어요.
- 여러 학생을 한 번에 등록하거나 뺄 수 있고, 학생을 누르면 성급·전무를 바로 고칠 수 있어요.
- 몰루로그에서 가져올 때 지금보다 낮아지는 값은 그대로 둘 수 있어요.

**학생부**
- 학생 상세 화면을 보기 쉽게 정리했어요.
`;

describe('the 2026-12-24 update entry', () => {
  it('is an update, with the approved text, word for word', () => {
    const entry = NEWS.find((each) => each.id === '2026-12-24-update');
    if (entry?.kind !== 'update') throw new Error('no 2026-12-24-update entry');
    expect(entry.date).toBe('2026-12-24');
    const lines = [`**${entry.title}**`, ...entry.body];
    for (const group of entry.groups ?? []) {
      lines.push('', `**${group.name}**`, ...group.lines.map((line) => `- ${line}`));
    }
    expect(`${lines.join('\n')}\n`).toBe(APPROVED_1224);
  });
});

// The 2026-12-25 update news as the user approved it ("이대로 확정 (추천)"), in the same shape as above.
const APPROVED_1225 = `**12월 25일 업데이트**

**새로 생겼어요 (beta)**
- 보물찾기 시뮬레이터(beta): 일부 이벤트의 보물찾기 판에서 보물이 나올 확률이 높은 칸을 볼 수 있어요.

**홈·미래시**
- 리콜렉트·앙코르 모집을 일정과 목록에서 볼 수 있어요.
- 픽업 학생의 테두리로 한정·페스 같은 모집 유형을 구분할 수 있어요.

**시즌·보스 정보**
- 시즌마다 일본 서버와 한국 서버의 날짜를 함께 볼 수 있어요.
- 보스마다 보스 스킬의 이름과 설명을 볼 수 있어요.

**이벤트 스토리**
- 보너스 학생 중 내가 가진 학생이 먼저, 컬러로 보여요.

**내 모집 기록**
- 스택 도움말에서 게임 화면 그림을 볼 수 있어요.

**내 학생**
- 표에서 별이 한 줄로 보여서 더 많은 학생을 한눈에 볼 수 있어요.

**내 택틱**
- 목록을 불러오지 못했을 때 바로 다시 불러올 수 있어요.
`;

describe('the 2026-12-25 update entry', () => {
  it('is an update, with the approved text, word for word', () => {
    const entry = NEWS.find((each) => each.id === '2026-12-25-update');
    if (entry?.kind !== 'update') throw new Error('no 2026-12-25-update entry');
    expect(entry.date).toBe('2026-12-25');
    const lines = [`**${entry.title}**`, ...entry.body];
    for (const group of entry.groups ?? []) {
      lines.push('', `**${group.name}**`, ...group.lines.map((line) => `- ${line}`));
    }
    expect(`${lines.join('\n')}\n`).toBe(APPROVED_1225);
  });
});
