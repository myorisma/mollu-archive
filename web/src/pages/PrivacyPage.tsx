import { Link } from 'react-router';
import { LegalText } from './legal/LegalText';
import privacy from './legal/privacy.md?raw';

/**
 * The earlier editions, newest first (spec 7 "Earlier editions", design 5.5): each one's dates,
 * what changed, and its text kept at `/privacy/{n}`. An edition ends on the day the next starts.
 */
const EARLIER = [
  {
    edition: 1,
    dates: '2026년 12월 1일~〔시행일: 사용자 결정〕',
    changes: ['가입을 열기 전의 임시본이었습니다. 판 2에서 전체를 새로 썼습니다.'],
  },
];

/**
 * `/privacy`: the privacy policy as reviewed (legal-draft-privacy.md, edition 2), drawn from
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
