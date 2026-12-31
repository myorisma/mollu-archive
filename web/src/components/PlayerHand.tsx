import { useIcons } from './GameIcons';
import { usePicture } from './StudentFace';

/**
 * The hand before the name of a gimmick the player does by hand (direction.md 4.2, 5.8, 32.9): the
 * game's hand (`GET /icons` block.manualControl, spec 11.1) in its own colors, 0.25em before the
 * name. Without the picture (not uploaded, taken down, or it fails to load) the drawn 12×14px
 * pointing hand stands in, a mask in --tag. Decoration: the hidden "플레이어 조작," before it says it.
 */
export function PlayerHand() {
  const url = usePicture(useIcons()?.block?.manualControl, 'background');
  if (!url) return <span className="player-hand" aria-hidden="true" />;
  return (
    <span
      className="hand-cursor"
      style={{ backgroundImage: `url(${JSON.stringify(url)})` }}
      aria-hidden="true"
    />
  );
}
