import {
  GuideCompare,
  GuideExample,
  GuideLinks,
  GuidePage,
  GuideSection,
  GuideTerms,
  GuideTrack,
} from '../components/Guide';

/** The mileage marks where a 10회 모집 티켓 comes (plan 2026-12-22 5, 9). */
export const TICKET_MARKS = [70, 130, 150, 170, 270, 330, 350, 370] as const;

/** The sections the contents list names; 한눈에 보기 comes first and is not listed (72.8 mock). */
export const GUIDE_SECTIONS = [
  { id: 'stack', title: '11월 10일부터: 모집 스택' },
  { id: 'mileage', title: '모집 마일리지' },
  { id: 'record', title: '내 모집 기록에서는' },
  { id: 'before', title: '11월 10일 전' },
  { id: 'links', title: '공식 안내' },
] as const;

const TITLES = Object.fromEntries(GUIDE_SECTIONS.map((each) => [each.id, each.title]));

/**
 * `/guides/recruitment` (plan 2026-12-22 9; direction.md 72.8): the recruitment rules before and
 * from the change of 2026-11-10, in our own words: facts and numbers, no notice text. Public, with
 * no member data. The two stacks are named the way the Korean notices name the banners (픽업,
 * 특별 픽업, 페스); kinds the Korean notices do not name stay off this page (plan 9, 2026-12-23).
 */
export function RecruitmentGuidePage() {
  return (
    <GuidePage
      title="모집 규칙 정리"
      lead="2026년 11월 10일 모집 개편 전과 후를 숫자로 정리했어요."
      meta="2026년 12월 23일 정리 · 비공식 팬 정리, 기준은 공식 안내예요."
      contents={GUIDE_SECTIONS}
    >
      <GuideSection id="compare" title="한눈에 보기">
        <GuideCompare
          sides={[
            {
              title: '11월 10일부터',
              rows: [
                ['쌓이는 것', '모집 스택 (통상·한정 따로)'],
                ['100에서', '★3 확정, 픽업은 50%'],
                ['200에서', '픽업 확정'],
                ['다음 배너로', '같은 종류면 이어짐'],
              ],
            },
            {
              title: '11월 10일 전',
              rows: [
                ['쌓이는 것', '모집 포인트 (1회 1점)'],
                ['200점이 되면', '픽업 학생 한 명과 교환'],
                ['다음 기간으로', '넘어가지 않음'],
              ],
            },
          ]}
        />
      </GuideSection>

      <GuideSection id="stack" title={TITLES.stack}>
        <ul>
          <li>
            스택은 두 가지이고 서로 섞이지 않아요. <strong>통상 스택</strong>은 픽업 모집에,{' '}
            <strong>한정 스택</strong>은 특별 픽업 모집과 페스 모집에 쌓여요.
          </li>
          <li>스택 100번째 모집은 ★3이 확정이고, 그 ★3이 픽업 학생일 확률은 50%예요.</li>
          <li>스택 200번째 모집은 픽업 학생이 확정이에요.</li>
          <li>
            픽업 학생이 나오면 스택은 0이 돼요. 안 나오면 같은 종류의 다음 배너로 그대로 이어져요.
          </li>
        </ul>
        <GuideTrack
          name="스택"
          max={200}
          layout="two"
          marks={[
            { at: 100, text: '100: ★3 확정 · 픽업 50%' },
            { at: 200, text: '200: 픽업 확정' },
          ]}
        />
        <GuideTerms
          head={['표시', '뜻']}
          rows={[
            ['그냥 나옴', '100번째나 200번째가 아닌 모집에서 픽업 학생이 나왔어요.'],
            ['반천장', '스택 100번째 모집에서 확정 ★3으로 픽업 학생이 나왔어요.'],
            [
              '반천장 실패',
              '스택 100번째 모집의 확정 ★3이 픽업 학생이 아니었어요. 스택은 이어져서 200에서 픽업이 확정돼요.',
            ],
            ['천장', '스택 200에서 픽업 학생이 확정으로 나왔어요.'],
          ]}
        />
        <GuideExample>
          스택 58에서 10회 모집을 했고 3번째에 픽업 학생이 나왔어요. 그때 스택이 0이 되고, 남은
          7회가 다시 쌓여 스택은 7이에요.
        </GuideExample>
      </GuideSection>

      <GuideSection id="mileage" title={TITLES.mileage}>
        <ul>
          <li>모집 1회마다 1씩 쌓이고, 같은 기간의 픽업·특별 픽업·페스 모집이 함께 써요.</li>
          <li>기간이 끝나면 다음 기간으로 넘어가지 않아요.</li>
          <li>
            아래 숫자에 닿을 때마다 10회 모집 티켓을 한 장 받아요. 370 다음부터는 성장 재료만
            받아요.
          </li>
        </ul>
        <GuideTrack
          name="티켓을 받는 마일리지"
          max={380}
          layout="alternate"
          marks={TICKET_MARKS.map((at) => ({ at, text: `${at}` }))}
          caption="티켓을 받는 마일리지"
        />
        <GuideExample>
          200회 모집 → 티켓 4장(70, 130, 150, 170) → 그 티켓으로 40회, 청휘석으로 160회 → 청휘석
          19,200개
        </GuideExample>
      </GuideSection>

      <GuideSection id="record" title={TITLES.record}>
        <ul>
          <li>
            11월 10일부터는 기록한 모집 횟수로 스택과 그냥 나옴·반천장·반천장 실패·천장 표시를
            계산해요.
          </li>
          <li>내 학생에 없던 학생에게는 New가 붙고, 저장할 때 내 학생에도 추가할지 물어봐요.</li>
          <li>바로 추가로 넣은 학생은 저장 뒤 되돌리기로 뺄 수 있어요.</li>
          <li>10회가 안 남은 티켓은 다음 기간으로 넘기거나 남은 티켓으로 보여 줘요.</li>
          <li>11월 10일 전 배너는 모집 포인트 규칙으로 보고, 스택은 계산하지 않아요.</li>
        </ul>
      </GuideSection>

      <GuideSection id="before" title={TITLES.before}>
        <ul>
          <li>모집 1회마다 모집 포인트가 1점씩 쌓였어요.</li>
          <li>200점마다 그 기간의 픽업 학생 한 명을 골라 교환할 수 있었어요.</li>
          <li>포인트는 같은 기간의 배너가 함께 쓰고, 다음 기간으로 넘어가지 않았어요.</li>
        </ul>
      </GuideSection>

      <GuideSection id="links" title={TITLES.links}>
        <GuideLinks
          links={[
            {
              href: 'https://forum.nexon.com/bluearchive/board_view?board=1018&thread=3560305',
              site: '넥슨 포럼 공지',
              title: '11/10(화) 모집 시스템 개편 사전 안내',
            },
            {
              href: 'https://www.youtube.com/watch?v=qWVxUMkx2Qw',
              site: '블루 아카이브 공식 유튜브',
              title: '모집 개편 안내 영상',
            },
          ]}
        />
      </GuideSection>
    </GuidePage>
  );
}
