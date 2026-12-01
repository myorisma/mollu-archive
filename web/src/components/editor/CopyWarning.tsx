/**
 * The editor's warning that does not stop a save (spec 6.5 "저장을 막지 않는 경고"; direction.md
 * 5.8 "리오를 편성에서 빼면"): under the memo of a card that holds a copy block when its party has
 * no copier. The copy blocks stay; the read screen draws them as they are and shows no warning.
 * Muted, not an error: a "!" circle, then the sentence.
 */
export function CopyWarning() {
  return (
    <p className="copy-warning">
      <span className="copy-warning-mark" aria-hidden="true">
        !
      </span>
      이 파티에 리오가 없어 사본을 쓸 수 없습니다.
    </p>
  );
}
