/**
 * `/login`. The link starts the framework's Google login; Google comes back to the server, which
 * sends the browser on to `/`, to `/signup`, or here with `?error` (plan step 5, section 5).
 */
export function LoginPage({ failed }: { failed: boolean }) {
  return (
    <>
      <h1>로그인</h1>
      {failed && (
        <p role="alert" className="error">
          로그인하지 못했습니다. 다시 시도해 주세요.
        </p>
      )}
      <p>
        <a className="button" href="/oauth2/authorization/google">
          Google로 로그인
        </a>
      </p>
      <p className="hint">
        처음 로그인하면 가입 화면으로 이어집니다. Google에서는 계정을 알아보는 번호만 받고, 이메일과
        이름, 사진은 받지 않습니다.
      </p>
    </>
  );
}
