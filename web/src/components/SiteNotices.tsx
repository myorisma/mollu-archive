/**
 * The footer's notices (spec 7: the unofficial fan site notice, in this one place only, the rights
 * holders, the data source, spec 11.1, 11.2). The first two are proposals, settled in step 14. The
 * contact line comes in step 15, when there is a contact (docs/design/direction.md 5.6). The site's
 * frame and the editor's preview window, which has no frame, both carry them. The window passes
 * [newTab], so that a link does not take the narrow window away from the preview.
 */
export function SiteNotices({ newTab = false }: { newTab?: boolean }) {
  return (
    <>
      <p>
        몰루 아카이브는 블루 아카이브의 비공식 팬 사이트입니다. 넥슨, 넥슨게임즈, Yostar와 관련이
        없고 상업적으로 운영하지 않습니다.
      </p>
      <p>블루 아카이브의 게임 이미지와 콘텐츠에 대한 권리는 넥슨게임즈, 넥슨, Yostar에 있습니다.</p>
      <p>
        학생·보스·시즌 정보와 학생 아이콘, 지형·타입 아이콘:{' '}
        <a
          href="https://schaledb.com/"
          target={newTab ? '_blank' : undefined}
          rel={newTab ? 'noopener' : undefined}
        >
          SchaleDB{newTab && <span className="visually-hidden"> (새 탭에서 열림)</span>}
        </a>
      </p>
      <p>분류 글자 그림, 보스 배너: 블루 아카이브 게임</p>
    </>
  );
}
