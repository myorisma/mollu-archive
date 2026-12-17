import { useWriteSuspension } from '../account';

/**
 * The suspended member's notice (design standard 59.5; spec 11.3), at the top of 내 택틱, the
 * editor, the read screen and 내 정보: what the member cannot do and can still do, then the admin's
 * reason on its own line. Nothing for anyone who may write. [id] lets the editor's off buttons
 * name it as their description; [className] adds the screen's own spacing.
 */
export function SuspensionNotice({ id, className }: { id?: string; className?: string }) {
  const suspension = useWriteSuspension();
  if (!suspension) return null;
  return (
    <div
      role="note"
      id={id}
      className={`read-notice suspension-notice${className ? ` ${className}` : ''}`}
    >
      {/* The dot-joined phrases do not break, so no line starts with "·". */}
      <p>
        글쓰기가 정지된 계정입니다. 택틱 <span className="nowrap">저장·공개·복제</span>, 그림
        올리기, 신고, 좋아요, <span className="nowrap">이름·명함</span> 바꾸기를 할 수 없습니다. 내
        택틱 지우기와 탈퇴는 할 수 있습니다.
      </p>
      {suspension.reason && <p>정지 이유: {suspension.reason}</p>}
    </div>
  );
}
