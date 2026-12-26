import { Link } from 'react-router';
import { ExternalIcon } from '../components/icons';
import { RECRUITMENT_GUIDE_PATH } from '../components/recruitment/GuideLink';
import { REFERENCES_TITLE } from '../references';

/**
 * `/references`: where the site's data and fonts come from (spec 7, 11.1, 11.2;
 * docs/design/direction.md 5.12). The footer of every screen links here. The data source names
 * SchaleDB; the stat calculator names 몰루로그 (Apache-2.0, NOTICE) and the 능력 개방 rate's sources; the 보물찾기 presets name the site whose repository their numbers are read from (spec 11.2). The fonts' license text carries the credit of GyeonggiTitle's rights holder, Gyeonggi
 * Province, as the KOGL type 1 mark on the official page asks, and the OFL 1.1 text that Pretendard
 * asks to go with the font. The unofficial notice and the rights holders stay in the footer only.
 */
export function ReferencesPage() {
  return (
    <article className="legal">
      <h1>{REFERENCES_TITLE}</h1>
      <ul className="references">
        <li>
          학생·보스·시즌·일정·이벤트 스테이지 정보와 이벤트 보너스 학생·이벤트 재화 이름, 능력치
          계산 수치, 학생 아이콘·상반신 이미지, 지형·타입 아이콘:{' '}
          <a href="https://schaledb.com/">
            <ExternalIcon />
            SchaleDB
          </a>
        </li>
        <li>
          학생 능력치 계산식:{' '}
          <a href="https://github.com/dtrippers/mollulog">
            <ExternalIcon />
            몰루로그
          </a>{' '}
          (Apache-2.0)
        </li>
        <li>
          능력 개방 수치:{' '}
          <a href="https://arca.live/b/bluearchive/117016239">
            <ExternalIcon />
            아카라이브 블루 아카이브 채널
          </a>
          ,{' '}
          <a href="https://namu.wiki/">
            <ExternalIcon />
            나무위키
          </a>
        </li>
        <li>
          보물찾기 판 구성 값: treasure.alphaorderly.com (
          <a href="https://github.com/alphaorderly/blueaka_game">
            <ExternalIcon />
            alphaorderly/blueaka_game
          </a>
          )
        </li>
        <li>
          <Link to={RECRUITMENT_GUIDE_PATH}>모집 규칙 정리</Link>: 넥슨 포럼의 모집 개편 공지와 공식
          유튜브 안내 영상을 우리 말로 정리한 페이지
        </li>
        <li>
          <a href="/licenses/fonts.txt">폰트 라이선스</a>
        </li>
        <li>
          <a href="/licenses/brand-marks.txt">X·유튜브 마크 안내</a>
        </li>
      </ul>
    </article>
  );
}
