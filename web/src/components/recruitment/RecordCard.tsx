import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { RecruitmentRecord, Student } from '../../api';
import {
  type BannerType,
  bannerStack,
  type EventGroup,
  pickupNames,
  resultTags,
  resultTiles,
  SCOPE_LABELS,
  type Scope,
  savedText,
  scopeOf,
  TYPE_LABELS,
  totalPulls,
} from '../../recruitment';
import { useIcons } from '../GameIcons';
import { type Face, useFace } from '../StudentFace';
import { PortraitPicture, type Rim, StudentPortrait } from '../StudentPortrait';
import { Tag, type TagTone } from '../Tag';
import { FirstMark } from './FirstMark';
import { ResultTags, StackChange, scopeClass } from './RecordParts';

/** Names from this many letters take one size smaller before "…" (direction.md 53). */
const LONG_NAME = 10;

/** The banner kind's tag tone and rim (63.4 rework, 69): 리콜렉트 and 앙코르 are archive. */
export const KIND_TONES: Record<BannerType, Rim> = {
  pickup: 'regular',
  special_pickup: 'limited',
  fes: 'fes',
  recollect: 'archive',
  encore: 'archive',
};

/** The scope as a soft tag (63.4 rework; AI picks): 한정 스택 limited, 통상 스택 info. */
const SCOPE_TONES: Record<Scope, TagTone> = { regular: 'info', special: 'limited' };

/**
 * An event's records under one head (63.4 rework): the event's banner and name on one line,
 * "…" when narrow with the whole name in `title`; "이벤트 없는 모집" for the records with no event.
 */
export function EventRecords({
  group,
  students,
  children,
}: {
  group: EventGroup;
  students: ReadonlyMap<number, Student>;
  /** Drawn between the head and the cards: the old rule's 천장 교환 row (85.3a). */
  children?: ReactNode;
}) {
  const name = group.event?.name ?? null;
  const art = useFace(group.event?.bannerUrl);
  return (
    <div className="rr-event-group">
      {name === null ? (
        <h3 className="rr-event-head is-none">이벤트 없는 모집</h3>
      ) : (
        <h3 className="rr-event-head" title={name}>
          <EventArt face={art} className="rr-event-art" />
          <span className="rr-event-name">{name}</span>
        </h3>
      )}
      {children}
      <div className="rr-cards">
        {group.records.map((record) => (
          <RecordCard
            key={record.banner.id}
            record={record}
            students={students}
            // A head with the event's banner stands for every card: no pickup picture then (63.4).
            pickupPicture={!group.event?.bannerUrl}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * An event's banner (63.0) or a card's pickup picture (63.4), lazy, gone when missing or failed.
 * alt="": the name says whose it is.
 */
function EventArt({ face, className }: { face: Face; className: string }) {
  if (face.src === null) return null;
  return <img className={className} src={face.src} alt="" loading="lazy" onError={face.fail} />;
}

/**
 * One record (direction.md 63.4 with the 2026-12-22 rework): the pickup student's shared portrait
 * in the banner kind's rim, the name and 편집, the kind and scope tags with the saved day, the
 * pulls, the result, and under a dashed rule every ★3 as a portrait. An `article` whose h3 is the
 * name.
 */
export function RecordCard({
  record,
  students,
  pickupPicture,
}: {
  record: RecruitmentRecord;
  students: ReadonlyMap<number, Student>;
  pickupPicture: boolean;
}) {
  const { banner } = record;
  // The banner's official pickup picture (63.4), gone when missing or failed: the card is then the built one.
  const picture = useFace(pickupPicture ? banner.pickupPictureUrl : null);
  const name = pickupNames(banner);
  const stack = bannerStack(banner);
  const scope = scopeOf(banner);
  const pickup = students.get(banner.pickups[0]?.id ?? -1);
  const tags = resultTags(record);
  const manual = record.pityMode === 'manual';
  const stackShown = (stack === 'full' || stack === 'endOnly') && record.endStack != null;
  // An old-rule card with nothing left to say drops the row (85.2).
  const result = tags.length > 0 || manual || stackShown || record.memo;
  return (
    <article
      className={`rr-card ${scopeClass(banner)}${picture.src !== null ? ' has-pickpic' : ''}`}
      id={`record-${banner.id}`}
      aria-labelledby={`record-${banner.id}-name`}
    >
      <span className={`portrait portrait-small rr-left is-rim-${KIND_TONES[banner.type]}`}>
        <PortraitPicture
          collectionUrl={banner.pickups[0]?.collectionUrl ?? pickup?.collectionUrl}
          imageUrl={pickup?.imageUrl}
        />
      </span>
      <div className="rr-card-text">
        <div className="rr-card-head">
          <h4
            id={`record-${banner.id}-name`}
            className={name.length >= LONG_NAME ? 'rr-name is-long' : 'rr-name'}
            title={name}
          >
            {name}
          </h4>
          <Link
            className="text-action"
            to={`/me/recruitment/${banner.id}`}
            aria-label={`${name} 기록 편집`}
          >
            편집
          </Link>
        </div>
        <p className="rr-card-meta">
          <Tag tone={KIND_TONES[banner.type]} size="s">
            {TYPE_LABELS[banner.type]}
          </Tag>
          {/* No scope tag before 2026-11-10: there is no stack to name (85.2). */}
          {scope !== null ? (
            <Tag tone={SCOPE_TONES[scope]} look="soft" size="s">
              {SCOPE_LABELS[scope]}
            </Tag>
          ) : (
            stack !== 'before' && (
              <Tag tone="muted" look="soft" size="s">
                스택 없음
              </Tag>
            )
          )}
          <span>{savedText(record.updatedAt)}</span>
        </p>
        {/* The total only; the split and the 청휘석 stay on the record's own page (85.5). */}
        <p className="rr-pulls">
          <span className="rr-pulls-total">{totalPulls(record)}회</span>
        </p>
        {result && (
          <p className="rr-result">
            <ResultTags tags={tags} manual={manual} />
            {stackShown && <StackChange start={record.startStack} end={record.endStack} />}
            {record.memo && <span className="rr-memo">✎ 메모</span>}
          </p>
        )}
      </div>
      <EventArt face={picture} className="rr-pickpic" />
      <ResultRow record={record} students={students} />
    </article>
  );
}

/**
 * Every ★3 copy as its own 72px portrait in the saved order, wrapping at the card's width (85.3):
 * Pick Up! at its lower left and the kind rim on each copy of this banner's pickup, New at the upper
 * left of a student's first copy, 초회 at the upper right of a pickup's first copy (103). No 픽업 /
 * 픽업 외 band. "★3 없음" and "학생은 적지 않음 · ★3 n명" are muted tags.
 */
function ResultRow({
  record,
  students,
}: {
  record: RecruitmentRecord;
  students: ReadonlyMap<number, Student>;
}) {
  const gacha = useIcons()?.gacha;
  const sticker = useFace(gacha?.new);
  if (record.studentsUnnamed || record.students.length === 0) {
    return (
      <p className="rr-stars is-empty">
        <Tag tone="muted" look="soft" size="s">
          {record.studentsUnnamed ? `학생은 적지 않음 · ★3 ${record.star3Count}명` : '★3 없음'}
        </Tag>
      </p>
    );
  }
  return (
    <ul className="portraits rr-stars" aria-label={`★3 ${record.students.length}명`}>
      {resultTiles(record).map((tile, index) => {
        const student = students.get(tile.studentId);
        return (
          <StudentPortrait
            // biome-ignore lint/suspicious/noArrayIndexKey: copies of one student share its ID; the saved order is fixed
            key={index}
            name={student?.name ?? '알 수 없는 학생'}
            collectionUrl={student?.collectionUrl}
            imageUrl={student?.imageUrl}
            size="list"
            rim={tile.kind === 'pickup' ? KIND_TONES[record.banner.type] : null}
            sticker={
              <>
                {tile.isNew &&
                  (sticker.src ? (
                    <img
                      className="pickup-new"
                      src={sticker.src}
                      alt=""
                      aria-hidden="true"
                      onError={sticker.fail}
                    />
                  ) : (
                    <span className="pickup-new is-text slant" aria-hidden="true">
                      New
                    </span>
                  ))}
                {tile.isNew && <span className="visually-hidden">New</span>}
                {tile.isFirst && <FirstMark />}
                {tile.kind === 'pickup' && <PickUpMark />}
              </>
            }
          />
        );
      })}
    </ul>
  );
}

/**
 * Pick Up! (54.x sprite) at the picture's lower left, or its words when the picture is missing. On the
 * form's tiles it is [silent]: the tile's button reads the name (72.3).
 */
export function PickUpMark({ silent = false }: { silent?: boolean }) {
  const tab = useFace(useIcons()?.gacha?.pickup);
  return tab.src ? (
    <img
      className="rr-pu"
      src={tab.src}
      alt={silent ? '' : 'Pick Up!'}
      aria-hidden={silent || undefined}
      onError={tab.fail}
    />
  ) : (
    <span className="rr-pu is-text pickup-word slant" aria-hidden={silent || undefined}>
      Pick Up!
    </span>
  );
}
