import type { CSSProperties } from 'react';
import type { FavoriteGift, StudentDetail } from '../../api';
import { schoolName } from '../../studentBook';
import {
  clubShown,
  GIFT_GRADES,
  giftLabel,
  giftsInOrder,
  paragraphs,
  schoolColour,
} from '../../studentDetail';
import { maskStyle, useIcons } from '../GameIcons';
import { useFace, usePicture } from '../StudentFace';

// The student detail's 프로필 tab (direction.md 68.8). A row whose value is missing is left out.

export function ProfileTab({ student }: { student: StudentDetail }) {
  const profile = student.profile;
  const school = schoolName(student.school) ?? student.school ?? null;
  const club = clubShown(student.clubName);
  const rows: [string, string | null | undefined][] = [
    ['학년', profile?.schoolYear],
    ['나이', profile?.age],
    ['키', profile?.height],
    ['생일', profile?.birthday],
    ['성우', profile?.voiceActor],
    ['디자인', profile?.designer],
    ['일러스트', profile?.illustrator],
    ['취미', profile?.hobby],
  ];
  const gifts = giftsInOrder(student.favoriteGifts);
  // Each grade's cafe face (68.14, `GET /icons` giftGrade), on the tiles and in the legend.
  const faces = useIcons()?.giftGrade ?? {};
  return (
    <div className="sd-profile">
      <section className="sd-card" aria-labelledby="sd-profile-title">
        <h2 id="sd-profile-title">{student.name}</h2>
        {/* The school row (68.19): 학교 and 동아리 leave the list for it. */}
        {school && (
          <div
            className="sd-school"
            style={{ '--school': schoolColour(student.school) } as CSSProperties}
          >
            <SchoolEmblem url={student.schoolEmblemUrl} />
            <p className="sd-school-name">
              <span className="visually-hidden">학교 </span>
              {school}
              {club && (
                <span>
                  <span className="visually-hidden">, 동아리 </span>
                  {club}
                </span>
              )}
            </p>
          </div>
        )}
        <dl className="sd-facts">
          {rows.map(
            ([label, value]) =>
              value && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
      </section>
      <div className="sd-profile-side">
        {profile?.intro && (
          <section className="sd-card" aria-labelledby="sd-intro-title">
            <h2 id="sd-intro-title">소개</h2>
            {paragraphs(profile.intro).map((paragraph) => (
              <p key={paragraph} className="sd-intro">
                {paragraph}
              </p>
            ))}
          </section>
        )}
        {gifts.length > 0 && (
          <section className="sd-card" aria-labelledby="sd-gifts-title">
            <h2 id="sd-gifts-title">좋아하는 선물</h2>
            {/* The legend (68.14): each grade present, its face, word and count. */}
            <ul className="sd-gift-legend">
              {GIFT_GRADES.map(({ grade, label }) => {
                const count = gifts.filter((gift) => gift.grade === grade).length;
                return (
                  count > 0 && (
                    <li key={grade} className={`sd-gift-grade is-${grade}`}>
                      <GradeFace url={faces[grade]} />
                      {label} <b>{count}</b>
                    </li>
                  )
                );
              })}
            </ul>
            <ul className="sd-gifts">
              {gifts.map((gift) => (
                <GiftTile key={gift.id} gift={gift} faceUrl={faces[gift.grade]} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

/** A grade's face, only when it has an address and loads (alt "": the word says it). */
function GradeFace({ url }: { url: string | null | undefined }) {
  const face = useFace(url);
  if (!face.src) return null;
  return <img className="sd-gift-face" src={face.src} alt="" onError={face.fail} />;
}

/** The emblem, 56 × 51 in the school's colour; nothing when missing (the name alone, 68.19). */
function SchoolEmblem({ url }: { url: string | null | undefined }) {
  const shown = usePicture(url);
  if (!shown) return null;
  return (
    <span className="game-icon sd-school-emblem" style={maskStyle(shown)} aria-hidden="true" />
  );
}

/**
 * A gift (68.14): its icon with the grade's face on it, its name; the grade word is hidden text
 * (", 좋아함") while the face shows, and shown while there is none.
 */
function GiftTile({ gift, faceUrl }: { gift: FavoriteGift; faceUrl: string | null | undefined }) {
  const icon = useFace(gift.iconUrl);
  const face = useFace(faceUrl);
  return (
    <li className="sd-gift">
      <span className="sd-gift-pic">
        {icon.src && <img className="sd-gift-icon" src={icon.src} alt="" onError={icon.fail} />}
        {face.src && <img className="sd-gift-face" src={face.src} alt="" onError={face.fail} />}
      </span>
      {gift.name && (
        <span className="sd-gift-name" title={gift.name}>
          {gift.name}
        </span>
      )}
      {face.src ? (
        <span className="visually-hidden">, {giftLabel(gift.grade)}</span>
      ) : (
        <span className={`sd-gift-grade is-${gift.grade}`}>{giftLabel(gift.grade)}</span>
      )}
    </li>
  );
}
