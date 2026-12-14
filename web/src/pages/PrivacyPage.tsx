import { TERMS_VERSION } from '../legal';

/**
 * `/privacy`. A draft (plan step 5, section 7) of what spec 11.3 and the step 5 plan decided:
 * what is kept and what never is, the two cookies, what leaving deletes, and the backups. The
 * contact and the transfer abroad are filled in before the service opens (steps 14 and 15).
 */
export function PrivacyPage() {
  return (
    <article className="legal">
      <title>개인정보처리방침 · 몰루 아카이브</title>
      <h1>개인정보처리방침</h1>
      <p className="draft">임시본(버전 {TERMS_VERSION}). 공개 전에 바뀝니다.</p>

      <h2>수집·저장하는 항목</h2>
      <p>회원에 대해 저장하는 것은 다음이 전부입니다.</p>
      <ul>
        <li>로그인 제공자(Google)가 주는 식별 번호. 같은 사람인지 알아보는 데만 씁니다.</li>
        <li>직접 정한 닉네임</li>
        <li>
          내 정보의 명함에 직접 입력한 것: 당번 학생, 친구 코드, 회원 코드, 명함 배경, 직접 쓴 대표
          대사. 본인에게만 보이며, 회원 코드는 다른 사람에게 보여 주지 않습니다.
        </li>
        <li>가입 시각</li>
        <li>약관 동의 기록(동의한 버전과 시각)</li>
        <li>역할(회원, 관리자)과, 작성이 정지된 경우 그 시각</li>
        <li>로그인 세션(아래 "쿠키")</li>
        <li>
          패스키 기능을 열면, 등록한 패스키의 자격 증명(자격 증명 ID, 공개키, 사용 횟수, 붙인 이름)
        </li>
      </ul>
      <p>
        만 14세 이상인지는 가입할 때 확인만 하고 따로 저장하지 않습니다. 확인하지 않으면 가입되지
        않습니다.
      </p>

      <h2>수집하지 않는 항목</h2>
      <ul>
        <li>이메일, 실명, Google 프로필의 이름과 사진은 수집하지도 저장하지도 않습니다.</li>
        <li>Google에는 식별에 필요한 최소 범위(openid)만 요청합니다.</li>
        <li>회원 정보와 로그인 세션에는 접속 IP 주소를 남기지 않습니다.</li>
      </ul>

      <h2>쿠키</h2>
      <p>광고나 분석용 쿠키는 쓰지 않습니다. 쓰는 쿠키는 다음 두 개입니다.</p>
      <dl className="details">
        <dt>SESSION</dt>
        <dd>
          로그인 세션의 번호입니다. 세션의 내용(회원 번호와 역할, 가입 전에는 로그인 제공자의 식별
          번호)은 서버의 DB에 있고, 화면의 스크립트는 이 쿠키를 읽지 못합니다. 로그인한 세션은
          로그인부터 14일 뒤 끝납니다. 로그인을 시작만 한 세션은 10분, 가입 전 세션은 30분 뒤
          서버에서 삭제합니다.
        </dd>
        <dt>XSRF-TOKEN</dt>
        <dd>
          다른 사이트가 회원 몰래 요청을 보내지 못하게 막는 값(CSRF 토큰)입니다. 화면이 읽어
          저장·변경 요청에 함께 보냅니다. 브라우저를 닫으면 사라집니다.
        </dd>
      </dl>
      {/* The player of step 11 (plan step 11, 7.2); step 14 writes this policy anew. */}
      <p>
        택틱의 "참고 영상" 버튼을 누르면 YouTube(youtube-nocookie.com)의 플레이어가 열리고, 그때부터
        접속 정보(IP 주소, 브라우저 정보 등)가 YouTube로 전송됩니다. 누르기 전에는 YouTube로
        아무것도 보내지 않습니다.
      </p>

      <h2>가입 전과 탈퇴</h2>
      <ul>
        <li>
          처음 로그인한 뒤 가입을 마치기 전에는 식별 번호를 세션에만 두고, 30분이 지나면 삭제합니다.
          가입을 받지 않는 동안에는 세션에도 남기지 않습니다.
        </li>
        <li>
          탈퇴하면 계정(명함에 입력한 것 포함), 연결된 로그인 방법, 패스키, 세션, 본인의
          택틱·좋아요를 삭제합니다. 다른 회원이 이미 복제해 간 택틱과 승인된 기믹은 남습니다. 본인이
          낸 신고와 기믹 제안은 남기고 이름 칸만 비웁니다.
        </li>
      </ul>

      <h2>백업</h2>
      <ul>
        <li>
          DB는 매일 백업합니다(pg_dump). 이 백업에는 세션을 넣지 않습니다. 백업은 최대 190일
          보관하므로, 탈퇴한 회원의 정보도 그동안 백업에 남습니다.
        </li>
        <li>
          서버 디스크 전체의 스냅샷도 매일 찍어 7개를 둡니다. 스냅샷에는 세션이 최대 7일 남습니다.
        </li>
      </ul>

      <h2>처리 위탁과 국외 이전</h2>
      <p>공개 전에 적습니다.</p>

      <h2>연락처</h2>
      <p>공개 전에 적습니다.</p>

      <h2>방침의 변경</h2>
      <p>버전을 올리고 사이트에 알립니다. 회원은 다음 로그인 때 바뀐 방침에 다시 동의합니다.</p>
    </article>
  );
}
