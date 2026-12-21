import type { FavoriteGift, StudentDetail } from '../../api';
import { schoolName } from '../../studentBook';
import { giftLabel, giftsInOrder, paragraphs } from '../../studentDetail';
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
 * The face before each gift's grade word (68.8), by grade.
 *
 * shortcut: no source yet; the addresses will come from a new `GET /icons` group (a separate
 * server PR). Until then every tile shows the grade word alone.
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

function GiftTile({ gift }: { gift: FavoriteGift }) {
  const icon = useFace(gift.iconUrl);
  return (
    <li className="sd-gift">
      {icon.src && <img className="sd-gift-icon" src={icon.src} alt="" onError={icon.fail} />}
      {gift.name && <span className="sd-gift-name">{gift.name}</span>}
      <span className={`sd-gift-grade is-${gift.grade}`}>
        <GradeFace url={GRADE_FACES[gift.grade]} />
        {giftLabel(gift.grade)}
      </span>
    </li>
  );
}
