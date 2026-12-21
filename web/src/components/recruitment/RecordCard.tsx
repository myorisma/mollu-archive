import { Link } from 'react-router';
import type { RecruitmentRecord, Student } from '../../api';
import {
  bannerStack,
  gemsText,
  pickupNames,
  pullSplit,
  resultTags,
  savedText,
  scopeOf,
  TYPE_LABELS,
  totalPulls,
} from '../../recruitment';
import { useFace } from '../StudentFace';
import { portraitPicture } from '../StudentPortrait';
import {
  Dotted,
  EventBand,
  ResultTags,
  ScopeLabel,
  StackChange,
  StarChips,
  scopeClass,
} from './RecordParts';

/** Names from this many letters take one size smaller before "…" (direction.md 53). */
const LONG_NAME = 10;

/**
 * One record (direction.md 63.4): the pickup student's portrait (a data place, 63.10) and the
 * text: name and 편집, the event, the type chips with the scope and the saved day, the pulls, the
 * ★3 students and the result. An `article` whose h3 is the name.
 */
export function RecordCard({
  record,
  students,
}: {
  record: RecruitmentRecord;
  students: ReadonlyMap<number, Student>;
}) {
  const { banner } = record;
  const name = pickupNames(banner);
  const stack = bannerStack(banner);
  return (
    <article
      className={`rr-card ${scopeClass(banner)}`}
      id={`record-${banner.id}`}
      aria-labelledby={`record-${banner.id}-name`}
    >
      <RecordPortrait
        collectionUrl={banner.pickups[0]?.collectionUrl}
        faceUrl={students.get(banner.pickups[0]?.id ?? -1)?.imageUrl}
      />
      <div className="rr-card-text">
        <div className="rr-card-head">
          <h3
            id={`record-${banner.id}-name`}
            className={name.length >= LONG_NAME ? 'rr-name is-long' : 'rr-name'}
            title={name}
          >
            {name}
          </h3>
          <Link
            className="text-action"
            to={`/me/recruitment/${banner.id}`}
            aria-label={`${name} 기록 편집`}
          >
            편집
          </Link>
        </div>
        <EventBand banner={banner} />
        <p className="rr-card-meta">
          <span className="rr-type">{TYPE_LABELS[banner.type]}</span>
          {banner.rerun && <span className="rr-type is-rerun">복각</span>}
          <ScopeLabel scope={scopeOf(banner)} />
          <span>{savedText(record.updatedAt)}</span>
        </p>
        <p className="rr-pulls">
          <span className="rr-pulls-total">{totalPulls(record)}회</span>
          <span>
            <Dotted parts={pullSplit(record).split(' · ')} />
          </span>
          <span>{gemsText(record.gemPulls)}</span>
        </p>
        <StarChips record={record} students={students} />
        <p className="rr-result">
          <ResultTags tags={resultTags(record)} manual={record.pityMode === 'manual'} />
          {(stack === 'full' || stack === 'endOnly') && (
            <StackChange start={record.startStack} end={record.endStack} />
          )}
          {stack === 'before' && <span className="rr-quiet">11월 10일 이전 배너</span>}
          {record.memo && <span className="rr-memo">✎ 메모</span>}
        </p>
      </div>
    </article>
  );
}

/**
 * The upper-body picture cropped as the portrait (direction.md 5.15) on the face ground, with the
 * bottom edge in the scope colour; the face, then the drawn shape, when it is missing.
 */
function RecordPortrait({
  collectionUrl,
  faceUrl,
}: {
  collectionUrl: string | null | undefined;
  faceUrl: string | null | undefined;
}) {
  const collection = useFace(collectionUrl);
  const face = useFace(faceUrl);
  const picture = portraitPicture(collection.src, face.src);
  return (
    <span className={`rr-portrait is-${picture}`}>
      {picture === 'collection' && (
        <img src={collection.src ?? undefined} alt="" loading="lazy" onError={collection.fail} />
      )}
      {picture === 'face' && (
        <img src={face.src ?? undefined} alt="" loading="lazy" onError={face.fail} />
      )}
      {picture === 'shape' && (
        <span className="portrait-shape" aria-hidden="true">
          <span />
        </span>
      )}
    </span>
  );
}
