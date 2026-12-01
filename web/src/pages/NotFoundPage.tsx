/** Any address the screen does not know. The server answers 200 with the screen for these. */
export function NotFoundPage() {
  return (
    <>
      <h1>없는 화면입니다</h1>
      <p>주소를 다시 확인해 주세요.</p>
      <p>
        <a className="standalone-link" href="/">
          홈으로 가기
        </a>
      </p>
    </>
  );
}
