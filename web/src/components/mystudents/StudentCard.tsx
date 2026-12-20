import type { CSSProperties } from 'react';
import type { MyStudent, Student } from '../../api';
import { cardLabel } from '../../myStudents';
import { readSpec } from '../../tactic/spec';
import { useIcons } from '../GameIcons';
import { useFace, usePicture } from '../StudentFace';
import { PortraitName, portraitPicture } from '../StudentPortrait';

/**
 * One student of the 간략히 grid (direction.md 67.2): the shared portrait at its small size as a
 * button. Owned in colour with the star row on a translucent band across the portrait's foot (the
 * ★ grade in yellow without a 전용무기, else only the 전용무기 grade in blue); 미보유 in greyscale with
 * no band. No level on the card. The student list has no upper-body address, so the face icon
 * stands in, then the CSS shape (5.15).
 */
export function StudentCard({
  student,
  mine,
  onPress,
}: {
  student: Student;
  mine: MyStudent | undefined;
  onPress: (button: HTMLButtonElement) => void;
}) {
  const face = useFace(student.imageUrl);
  const picture = portraitPicture(null, face.src);
  return (
    <li className={`portrait portrait-small mys-card${mine ? '' : ' is-missing'}`}>
      <button
        type="button"
        className="mys-card-button"
        onClick={(event) => onPress(event.currentTarget)}
      >
        <span className="portrait-cast">
          <span className={`portrait-pic is-${picture}`}>
            <span className="portrait-frame">
              {picture === 'face' ? (
                <img
                  className="portrait-face"
                  src={face.src ?? undefined}
                  alt=""
                  loading="lazy"
                  onError={face.fail}
                />
              ) : (
                <span className="portrait-shape" aria-hidden="true">
                  <span />
                </span>
              )}
            </span>
          </span>
        </span>
        <PortraitName name={student.name} />
        {/* Named by its content, so the name starts with the drawn words (WCAG 2.5.3). */}
        <span className="visually-hidden">
          {cardLabel(student.name, mine).slice(student.name.length)}
        </span>
        {mine && <StarBand spec={mine.spec} />}
      </button>
    </li>
  );
}

/** The star row on the band: the 전용무기 stars once it has one, else the ★ grade; none, no band. */
function StarBand({ spec }: { spec: MyStudent['spec'] }) {
  const icons = useIcons();
  const weapon = readSpec(spec, 'weaponStar');
  const star = readSpec(spec, 'star');
  const kind = weapon !== undefined ? 'weapon' : 'star';
  const count = weapon ?? star;
  const sprite = usePicture(kind === 'weapon' ? icons?.spec.weaponStar : icons?.spec.star);
  if (count === undefined) return null;
  const style = sprite
    ? ({ '--mys-star': `url(${JSON.stringify(sprite)})` } as CSSProperties)
    : undefined;
  return (
    <span className="portrait-badge mys-stars" aria-hidden="true" style={style}>
      {Array.from({ length: count }, (_, at) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the stars are alike and never move
        <i key={at} className={`mys-star is-${kind}${sprite ? ' is-sprite' : ''}`} />
      ))}
    </span>
  );
}
