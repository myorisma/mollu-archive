/**
 * The hand before the name of a gimmick the player does by hand (direction.md 4.2, 5.8 "팔레트
 * 버튼의 조작 표시"): a 12×14px pointing hand, a mask in --tag (--ink-muted on an off palette
 * button), 0.25em before the name. It took the place of the tag "조작". Decoration: the hidden
 * "플레이어 조작," before it says it.
 */
export function PlayerHand() {
  return <span className="player-hand" aria-hidden="true" />;
}
