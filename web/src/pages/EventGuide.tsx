import type { Student } from '../api';
import type { ChallengeGuide, GuideSourceVideo } from '../eventVideos';
import { TacticNames } from '../tactic/names';
import { type BoardSlot, PartyBoard } from './EventPartyBoard';
import { type EventVideo, Plate } from './EventVideos';

const LANGUAGE_WORD: Record<GuideSourceVideo['language'], string> = {
  ko: '한국어',
  ja: '일본어',
  other: '기타 언어',
};
// Korea's server is not named (90.8).
const SERVER_WORD: Record<GuideSourceVideo['server'], string | null> = {
  kr: null,
  jp: '일본 서버',
  global: '글로벌 서버',
};

/**
 * A challenge's written guide in its detail panel (90.8, from 2027-01-03): 기믹, 주요 순간 where
 * there are any, 추천 편성 (boards of 90.4, 「편성 2」… from the second, each with its 출시 예정
 * line, note, roles and 대체 학생), the credit, then 참고 영상. A guide with no party has no 추천
 * 편성 and credits the gimmick alone.
 */
export function ChallengeGuideBlock({
  guide,
  stageId,
  place,
  students,
  eventVideo,
}: {
  guide: ChallengeGuide;
  stageId: number;
  /** Which of the two drawn panels (beside the list, under the row): one player, in the pressed one. */
  place: 'side' | 'under';
  students: readonly Student[];
  eventVideo: EventVideo;
}) {
  const names = new TacticNames(students, []);
  const byId = new Map(students.map((student) => [student.id, student]));
  const name = (id: number) => names.student(id).label;
  const channel = new Map(guide.videos.map((video) => [video.videoId, video.channel]));
  // One credit for the whole guide when every board comes from one video; else one per board.
  const oneSource = new Set(guide.parties.map((party) => party.videoId)).size <= 1;
  const head = `ev-guide-${place}-${stageId}`;
  return (
    <div className="ev-guide-block">
      <h5 className="ev-detail-part">기믹</h5>
      <ul className="ev-guide-lines">
        {guide.gimmick.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {guide.moments && guide.moments.length > 0 && (
        <>
          <h5 className="ev-detail-part">주요 순간</h5>
          <ul className="ev-guide-lines">
            {guide.moments.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {guide.parties.length > 0 && <h5 className="ev-detail-part">추천 편성</h5>}
      {guide.parties.map((party, p) => {
        const slot = (index: number): BoardSlot => {
          const member = party.slots[index];
          return member
            ? { student: names.student(member.studentId), words: name(member.studentId) }
            : null;
        };
        const members = party.slots.filter((member) => member !== null);
        const coming = members.filter(
          (member) => byId.get(member.studentId)?.releasedGlobal === false,
        );
        const roles = members.filter((member) => member.role);
        const substitutes = (guide.substitutes ?? []).filter(
          (each) => each.party === p && party.slots[each.slot],
        );
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a guide's boards have no other key
          <div key={p} className="ev-guide-party">
            {p > 0 && <p className="ev-guide-label">편성 {p + 1}</p>}
            <PartyBoard
              id={`${head}-${p}`}
              strikers={[0, 1, 2, 3].map(slot)}
              specials={[4, 5].map(slot)}
            />
            {coming.length > 0 && (
              <p className="ev-guide-quiet">
                한국 출시 예정: {coming.map((member) => name(member.studentId)).join(', ')}
              </p>
            )}
            {party.note && <p className="ev-guide-note">{party.note}</p>}
            {roles.length > 0 && (
              <ul className="ev-guide-roles">
                {roles.map((member) => (
                  <li key={member.studentId}>{`${name(member.studentId)}: ${member.role}`}</li>
                ))}
              </ul>
            )}
            {substitutes.map((each) => (
              <p key={each.slot} className="ev-guide-sub">
                {`${name(party.slots[each.slot]?.studentId ?? 0)} 대신 ${each.studentIds.map(name).join(', ')}`}
              </p>
            ))}
            {!oneSource && (
              <p className="ev-guide-quiet">
                이 편성은 {channel.get(party.videoId)} 영상을 보고 적었어요.
              </p>
            )}
          </div>
        );
      })}
      <p className="ev-guide-quiet">
        {guide.parties.length > 0 && oneSource
          ? '편성과 기믹은 아래 영상을 보고 적었어요.'
          : '기믹은 아래 영상을 보고 적었어요.'}
      </p>
      <h5 className="ev-detail-part">참고 영상</h5>
      <ul className="ev-guide-videos">
        {guide.videos.map((video) => {
          const playKey = `guide-${place}-${stageId}-${video.videoId}`;
          const server = SERVER_WORD[video.server];
          return (
            <li key={video.videoId} className="ev-guide-video">
              <Plate
                playKey={playKey}
                videoId={video.videoId}
                name={video.title}
                picture={null}
                className="link-button text-link ev-guide-title"
                eventVideo={eventVideo}
                title={video.title}
                start={video.start}
              />
              <p className="ev-guide-quiet">
                {[video.channel, LANGUAGE_WORD[video.language], server].filter(Boolean).join(' · ')}
              </p>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
