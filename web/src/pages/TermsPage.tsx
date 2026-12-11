import { TERMS_VERSION } from '../legal';

/**
 * `/terms`. A draft (plan step 5, section 7): the text itself is written in step 14 and published
 * in step 15. When it changes for members, raise TERMS_VERSION with the server's setting.
 */
export function TermsPage() {
  return (
    <article className="legal">
      <title>서비스 이용 약관 · 몰루 아카이브</title>
      <h1>서비스 이용 약관</h1>
      <p className="draft">임시본(버전 {TERMS_VERSION}). 공개 전에 바뀝니다.</p>

      <h2>서비스 소개</h2>
      <p>
        몰루 아카이브는 블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브입니다. 지금은
        총력전·대결전 택틱을 쓰고 공유할 수 있습니다. 게임의 권리자와 관련이 없고, 상업적으로
        운영하지 않습니다.
      </p>

      <h2>가입</h2>
      <ul>
        <li>Google 로그인으로 가입합니다. 만 14세 이상만 가입할 수 있습니다.</li>
        <li>
          닉네임은 직접 정합니다. 다른 회원과 같아도 되지만, 운영자로 보일 수 있는 이름과 보이지
          않는 글자는 쓸 수 없습니다.
        </li>
        <li>
          가입은 운영자가 열어 둔 동안에만 받습니다. 가입이 닫혀 있어도 이미 가입한 회원은 로그인할
          수 있습니다.
        </li>
      </ul>

      <h2>이용 규칙</h2>
      <ul>
        <li>다른 사람을 사칭하거나 타인의 권리를 침해하는 내용을 올리지 않습니다.</li>
        <li>자동으로 많은 요청을 보내 서비스를 방해하지 않습니다.</li>
      </ul>

      <h2>탈퇴</h2>
      <p>
        탈퇴하면 계정과 직접 쓴 택틱을 삭제합니다. 다른 회원이 이미 복제해 간 택틱과 승인된 기믹은
        남습니다. 삭제하는 범위는 개인정보처리방침에 적었습니다.
      </p>

      <h2>약관의 변경</h2>
      <p>
        이메일을 수집하지 않아 개별로 알리지 못합니다. 사이트에 알리고, 다음 로그인 때 바뀐 약관에
        다시 동의를 받습니다.
      </p>

      <h2>책임</h2>
      <p>
        게임 정보는 팬이 모은 것이라 틀릴 수 있습니다. 서비스는 예고 없이 바뀌거나 멈출 수 있습니다.
      </p>
    </article>
  );
}
