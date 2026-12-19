import { Link } from 'react-router';
import { LegalText } from './legal/LegalText';
import privacy from './legal/privacy.md?raw';

/**
 * The earlier editions, newest first (spec 7 "Earlier editions", design 5.5): each one's dates,
 * what changed, and its text kept at `/privacy/{n}`. An edition ends on the day the next starts.
 */
const EARLIER = [
  {
    edition: 2,
    dates: '2026년 12월 18일~2026년 12월 19일',
    changes: [
      '판 3에서 제안/문의를 더했습니다. 보낸 문의와 신고, 답장 받을 메일의 처리와 보유 기간을 적었습니다.',
    ],
  },
  {
    edition: 1,
    dates: '2026년 12월 1일~2026년 12월 17일',
    changes: ['가입을 열기 전의 임시본이었습니다. 판 2에서 전체를 새로 썼습니다.'],
  },
];

/**
 * `/privacy`: the privacy policy (edition 3: edition 2 as reviewed, legal-draft-privacy.md, with the
 * 제안/문의 changes of spec 11.3 "Privacy policy edition 3"), drawn from
 * privacy.md, then its earlier editions. It shares the edition with the terms (TERMS_VERSION).
 */
export function PrivacyPage() {
  return (
    <article className="legal">
      <title>개인정보 처리방침 · 몰루 아카이브</title>
      <LegalText source={privacy} />
      <h2>이전 판</h2>
      <ul>
        {EARLIER.map((each) => (
          <li key={each.edition}>
            <span>
              판 {each.edition} ({each.dates})
            </span>
            <ul>
              {each.changes.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
            <Link to={`/privacy/${each.edition}`}>판 {each.edition} 보기</Link>
          </li>
        ))}
      </ul>
    </article>
  );
}
