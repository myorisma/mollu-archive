import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import type { MyStudent, Student } from '../../api';
import { cardLabel } from '../../myStudents';
import { detailHref } from '../../studentDetail';
import { readSpec } from '../../tactic/spec';
import { useIcons } from '../GameIcons';
import { usePicture } from '../StudentFace';
import { PortraitName, PortraitPicture } from '../StudentPortrait';

/**
 * One student of the 간략히 grid (direction.md 67.2): the shared portrait at its small size as a
 * button. Owned in colour with the star row on a translucent band across the portrait's foot (the
 * ★ grade in yellow without a 전용무기, else only the 전용무기 grade in blue); 미보유 in greyscale with
 * no band. No level on the card. The picture is the upper body as on the home and the 미래시,
 * else the face icon, then the CSS shape (5.15). The button covers the picture and the band; the
 * name lines under it link to the student (68.4), except while picking, where the whole card is the
 * toggle (a link would leave the picks).
 */
export function StudentCard({
  student,
  mine,
  picked,
  onPress,
}: {
  student: Student;
  mine: MyStudent | undefined;
  /** In the selection mode (84.4) whether it is picked: a toggle with a round check. */
  picked?: boolean;
  onPress: (button: HTMLButtonElement) => void;
}) {
  const selecting = picked !== undefined;
  return (
    <li
      className={`portrait portrait-small mys-card${mine ? '' : ' is-missing'}${picked ? ' is-picked' : ''}`}
    >
      <button
        type="button"
        className="mys-card-button"
        aria-pressed={picked}
        onClick={(event) => onPress(event.currentTarget)}
      >
        <PortraitPicture collectionUrl={student.collectionUrl} imageUrl={student.imageUrl} />
        {selecting ? (
          <>
            <PortraitName name={student.name} />
            {/* Named by its content, so the name starts with the drawn words (WCAG 2.5.3). */}
            <span className="visually-hidden">
              {cardLabel(student.name, mine, selecting).slice(student.name.length)}
            </span>
          </>
        ) : (
          // The name is the link under it: the button has no drawn words of its own.
          <span className="visually-hidden">{cardLabel(student.name, mine)}</span>
        )}
        {mine && <StarBand spec={mine.spec} />}
        {selecting && <span className="mys-check" aria-hidden="true" />}
      </button>
      {!selecting && (
        // Named by hidden words, "아루(정월) 학생 정보"; the drawn lines are silent (no aria-label:
        // the two drawn lines would not match it).
        <Link className="mys-card-name" to={detailHref(student.id, 'stat')}>
          <PortraitName name={student.name} silent />
          <span className="visually-hidden">{student.name} 학생 정보</span>
        </Link>
      )}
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
  const sprite = usePicture(
    kind === 'weapon' ? icons?.spec.weaponStar : icons?.spec.star,
    'background',
  );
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
