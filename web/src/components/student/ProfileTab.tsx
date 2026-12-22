import type { FavoriteGift, StudentDetail } from '../../api';
import { schoolName } from '../../studentBook';
import { GIFT_GRADES, giftLabel, giftsInOrder, paragraphs } from '../../studentDetail';
import { maskStyle } from '../GameIcons';
import { useFace, usePicture } from '../StudentFace';

// The student detail's 프로필 tab (direction.md 68.8). A row whose value is missing is left out.

export function ProfileTab({ student }: { student: StudentDetail }) {
  const profile = student.profile;
  const school = schoolName(student.school) ?? student.school ?? null;
  // shortcut: 동아리 (spec 7, 68.8) stays out until PR 371 adds `clubName` to the student; then
  // this reads it. A null name draws no row, as every row here.
  const clubName: string | null = null;
  const rows: [string, string | null | undefined][] = [
    ['동아리', clubName],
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
  return (
    <div className="sd-profile">
      <section className="sd-card" aria-labelledby="sd-profile-title">
        <h2 id="sd-profile-title">{student.name}</h2>
        <dl className="sd-facts">
          {school && (
            <div>
              <dt>학교</dt>
              <dd className="sd-school">
                <SchoolEmblem url={student.schoolEmblemUrl} />
                {school}
              </dd>
            </div>
          )}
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
                      <GradeFace url={GRADE_FACES[grade]} />
                      {label} <b>{count}</b>
                    </li>
                  )
                );
              })}
            </ul>
            <ul className="sd-gifts">
              {gifts.map((gift) => (
                <GiftTile key={gift.id} gift={gift} />
              ))}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}

/**
 * Each grade's cafe face (68.14), on the tiles and in the legend.
 *
 * shortcut: no source yet; the addresses come from `GET /icons` giftGrade (PR 372). Until then
 * every tile shows its grade word.
 */
const GRADE_FACES: Partial<Record<FavoriteGift['grade'], string | null>> = {};

/** A grade's face, only when it has an address and loads (alt "": the word says it). */
function GradeFace({ url }: { url: string | null | undefined }) {
  const face = useFace(url);
  if (!face.src) return null;
  return <img className="sd-gift-face" src={face.src} alt="" onError={face.fail} />;
}

/** The emblem, 24px, as a mask in the text colour; nothing when missing (the name alone, A6a). */
function SchoolEmblem({ url }: { url: string | null | undefined }) {
  const shown = usePicture(url);
  if (!shown) return null;
  return <span className="game-icon is-large" style={maskStyle(shown)} aria-hidden="true" />;
}

/**
 * A gift (68.14): its icon with the grade's face on it, its name; the grade word is hidden text
 * (", 좋아함") while the face shows, and shown while there is none.
 */
function GiftTile({ gift }: { gift: FavoriteGift }) {
  const icon = useFace(gift.iconUrl);
  const face = useFace(GRADE_FACES[gift.grade]);
  return (
    <li className="sd-gift">
      <span className="sd-gift-pic">
        {icon.src && <img className="sd-gift-icon" src={icon.src} alt="" onError={icon.fail} />}
        {face.src && <img className="sd-gift-face" src={face.src} alt="" onError={face.fail} />}
      </span>
      {gift.name && <span className="sd-gift-name">{gift.name}</span>}
      {face.src ? (
        <span className="visually-hidden">, {giftLabel(gift.grade)}</span>
      ) : (
        <span className={`sd-gift-grade is-${gift.grade}`}>{giftLabel(gift.grade)}</span>
      )}
    </li>
  );
}
