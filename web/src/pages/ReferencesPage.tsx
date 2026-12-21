import { ExternalIcon } from '../components/icons';
import { REFERENCES_TITLE } from '../references';

/**
 * `/references`: where the site's data and fonts come from (spec 7, 11.1, 11.2;
 * docs/design/direction.md 5.12). The footer of every screen links here. The data source names
 * SchaleDB. The fonts' license text carries the credit of GyeonggiTitle's rights holder, Gyeonggi
 * Province, as the KOGL type 1 mark on the official page asks, and the OFL 1.1 text that Pretendard
 * asks to go with the font. The unofficial notice and the rights holders stay in the footer only.
 */
export function ReferencesPage() {
  return (
    <article className="legal">
      <h1>{REFERENCES_TITLE}</h1>
      <ul className="references">
        <li>
          학생·보스·시즌·일정 정보와 모집 대사, 학생 아이콘·상반신·전신 이미지, 지형·타입 아이콘:{' '}
          <a href="https://schaledb.com/">
            <ExternalIcon />
            SchaleDB
          </a>
        </li>
        <li>
          <a href="/licenses/fonts.txt">폰트 라이선스</a>
        </li>
      </ul>
    </article>
  );
}
