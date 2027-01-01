import { Link } from 'react-router';
import { ExternalIcon } from '../components/icons';
import { RECRUITMENT_GUIDE_PATH } from '../components/recruitment/GuideLink';
import { REFERENCES_TITLE } from '../references';

/**
 * Spec 7 "참고 자료": headings, then per row the name, its address and what we take from it. An
 * empty address is a source we know no link for: its name stands as text.
 */
const SECTIONS: [string, [name: string, href: string, use: string][]][] = [
  [
    '게임 정보와 그림',
    [
      [
        'SchaleDB',
        'https://schaledb.com/',
        '학생·보스·일정·이벤트 등 게임 정보 전반과 학생 그림, 아이콘',
      ],
    ],
  ],
  [
    '계산과 수치',
    [
      ['몰루로그', 'https://github.com/dtrippers/mollulog', '학생 능력치 계산식 · Apache-2.0'],
      [
        'alphaorderly/blueaka_game',
        'https://github.com/alphaorderly/blueaka_game',
        '보물찾기 판 구성 (treasure.alphaorderly.com)',
      ],
    ],
  ],
  [
    '통계',
    [
      [
        'Plana Stats',
        'https://www.plana-stats.com/',
        '일본 서버 순위 자료: 플래티넘 컷과 순위 그래프',
      ],
      ['herdatasam', '', 'Plana Stats로 받는 일본 서버 순위 파일 중 일부'],
      [
        'BeaverHouse/ba-torment-data-process',
        'https://github.com/BeaverHouse/ba-torment-data-process',
        '순위 파일을 읽는 방법 · MIT',
      ],
    ],
  ],
  [
    '공식 안내',
    [
      [
        '넥슨 포럼 공지',
        'https://forum.nexon.com/bluearchive/',
        '일정, 모집 배너, 쿠폰, 업데이트 소식, 모집 규칙',
      ],
      ['블루 아카이브 일본 공식 사이트', 'https://bluearchive.jp/', '일본 일정과 제목'],
      [
        '공식 유튜브 (한국)',
        'https://www.youtube.com/channel/UCj0iColXMAjPA92rH-AXVGQ',
        '이벤트 영상, 모집 규칙 안내 영상',
      ],
      ['공식 유튜브 (일본)', 'https://www.youtube.com/@BlueArchive_JP', '일본 이벤트 영상'],
      [
        '모집 규칙 정리',
        RECRUITMENT_GUIDE_PATH,
        '위 공지와 영상을 우리 말로 정리한 이 사이트의 페이지',
      ],
    ],
  ],
  [
    '라이선스',
    [
      ['폰트 라이선스', '/licenses/fonts.txt', '경기천년제목, Pretendard'],
      ['X·유튜브 마크 안내', '/licenses/brand-marks.txt', '홈 공식 링크의 X·유튜브 마크'],
    ],
  ],
];

/**
 * `/references`: where the site's data and fonts come from (spec 7, 11.1, 11.2;
 * docs/design/direction.md 5.12). The footer of every screen links here. The fonts' license text
 * carries the credit of GyeonggiTitle's rights holder, Gyeonggi Province, as the KOGL type 1 mark
 * on the official page asks, and the OFL 1.1 text that Pretendard asks to go with the font. The
 * unofficial notice and the rights holders stay in the footer only.
 */
export function ReferencesPage() {
  return (
    <article className="legal">
      <title>{`${REFERENCES_TITLE} · 몰루 아카이브`}</title>
      <h1>{REFERENCES_TITLE}</h1>
      {SECTIONS.map(([heading, rows]) => (
        <section key={heading}>
          <h2 className="references-heading">{heading}</h2>
          <ul className="references">
            {rows.map(([name, href, use]) => (
              <li key={name}>
                {href === '' ? (
                  <span className="references-name">{name}</span>
                ) : href === RECRUITMENT_GUIDE_PATH ? (
                  <Link to={href}>{name}</Link>
                ) : (
                  <a href={href}>
                    {href.startsWith('https://') && <ExternalIcon />}
                    {name}
                  </a>
                )}
                <p className="references-use">{use}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  );
}
