import { LegalText } from './legal/LegalText';
import privacy from './legal/privacy.md?raw';

/**
 * `/privacy`: the privacy policy as reviewed (legal-draft-privacy.md, edition 2), drawn from
 * privacy.md. It shares the edition with the terms (TERMS_VERSION).
 */
export function PrivacyPage() {
  return (
    <article className="legal">
      <title>개인정보 처리방침 · 몰루 아카이브</title>
      <LegalText source={privacy} />
    </article>
  );
}
