import { LegalText } from './legal/LegalText';
import terms from './legal/terms.md?raw';

/**
 * `/terms`: the terms of use as reviewed (legal-draft-terms.md, edition 2), drawn from terms.md.
 * When the text changes for members, raise TERMS_VERSION (legal.ts) with the server's setting and
 * the edition line in both texts.
 */
export function TermsPage() {
  return (
    <article className="legal">
      <title>서비스 이용 약관 · 몰루 아카이브</title>
      <LegalText source={terms} />
    </article>
  );
}
