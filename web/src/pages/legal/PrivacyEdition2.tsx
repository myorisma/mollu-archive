import { Link } from 'react-router';
import { LegalText } from './LegalText';
import privacy from './privacy-2.md?raw';

/**
 * `/privacy/2`: edition 2 of the privacy policy, in force from 2026-12-18 until edition 3, kept
 * word for word in privacy-2.md (spec 7 "Earlier editions"). Only the note above it is new.
 */
export function PrivacyEdition2() {
  return (
    <article className="legal">
      <title>개인정보 처리방침(판 2) · 몰루 아카이브</title>
      <p className="draft">
        이전 판(판 2)입니다. 지금 판은 <Link to="/privacy">개인정보 처리방침</Link>에서 볼 수
        있습니다.
      </p>
      <LegalText source={privacy} />
    </article>
  );
}
