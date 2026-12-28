import { useMemo } from 'react';
import { Link } from 'react-router';
import type { MyTacticItem } from '../api';
import { TacticNames } from '../tactic/names';
import { shownScore } from '../tactic/score';
import { visibilityName } from '../tactic/visibility';
import { LikeHeart } from './GameIcons';
import { NumText } from './NumText';
import { Tag } from './Tag';
import { BandArt, BandDifficulty, BandWhere } from './tactic/ArtBand';
import { PartyPreview } from './tactic/PartyPreview';
import { removedLine } from './tactic/PictureRemovalNotice';
import { shownTitle } from './tactic/TacticHead';

/** The range tag's tone on My tactics (direction.md 5.8 "내 택틱"). */
const RANGE_TONES = { private: 'muted', link: 'info', public: 'good' } as const;

/**
 * What the card draws: a My tactics item, or a tactic list item (spec 8 `GET /tactics`, the same
 * names and rules). Only My tactics knows the range, the hidden mark and its reason.
 */
export type TacticCardItem = Pick<
  MyTacticItem,
  | 'publicId'
  | 'title'
  | 'boss'
  | 'difficulty'
  | 'terrain'
  | 'armorType'
  | 'partyCount'
  | 'score'
  | 'preview'
  | 'students'
  | 'likeCount'
  | 'liked'
> & {
  visibility?: MyTacticItem['visibility'];
  hidden?: boolean;
  hiddenReason?: string | null;
  removedPictures?: number | null;
};

/**
 * The board card of the tactic list and My tactics, one card for both (direction.md 5.8 "내 택틱"
 * v7, 5.9; spec 7, 2026-12-05): the whole card is one link to the read page. Line 1 is the boss,
 * the difficulty and the party count, line 2 the title, line 3 the terrain, the type, the score and
 * the like mark. Behind them, the boss's picture for the difficulty on the terrain's lobby
 * background, each with a CSS stand-in while it is missing or fails to load (the picture in its own
 * box right of the words, placed by its face point and drawn at its scale); at the bottom left,
 * party 1.
 *
 * On My tactics, a tag at the top right, over the art, says who can see the tactic.
 *
 * The like mark, the heart and the count, ends line 3 after its own rule, at every width (5.9 "Like
 * mark place", option A). The heart is in color only on a tactic the viewer liked, gray otherwise
 * (5.9 "Liked and not liked"). The mark is text inside the link, not a button: liking stays on the
 * read screen. The link hands on [state], the tactic list's entry (fromList).
 */
export function MyTacticCard({ item, state }: { item: TacticCardItem; state?: unknown }) {
  const title = shownTitle(item.title);
  const untitled = item.title.trim() === '';
  const address = `/tactics/${encodeURIComponent(item.publicId)}`;
  const names = useMemo(() => new TacticNames(item.students, []), [item.students]);
  const score = shownScore(item.score);

  return (
    <li className="mine-item">
      <Link className="mine-link" to={address} state={state}>
        <BandArt boss={item.boss} terrain={item.terrain} />
        <div className="ig-text">
          <p className="ig-top">
            <span className="ig-boss-name">{item.boss.name}</span>{' '}
            {/* The difficulty and the party count wrap as one: a long boss name goes on a line
                of its own instead of leaving the count alone on the next (direction.md 5.8). */}
            <span className="ig-rank">
              <BandDifficulty difficulty={item.difficulty} />{' '}
              <span className="pc">
                <b>{item.partyCount}</b> <small>파티</small>
              </span>
            </span>
            {item.hidden && (
              <>
                {' '}
                <span className="ig-hidden">숨김</span>
              </>
            )}
          </p>
          {/* The whole title on a pointer's hover, where the line cuts a long one (2026-12-11). */}
          <h2
            className={untitled ? 'ig-title is-empty' : 'ig-title'}
            title={untitled ? undefined : item.title}
          >
            {title}
          </h2>
          <p className="ig-meta">
            {/* The terrain and the type wrap as one: the row breaks only before a ruled part. */}
            <BandWhere armorTypes={[item.armorType]} terrain={item.terrain} />
            {score && (
              <>
                {' '}
                <span className="ig-score">
                  <span className="ig-score-label">점수</span>{' '}
                  {/* Free text: .num only when it is digits, capitals and signs alone (3.4). */}
                  <span className="ig-score-value">
                    <NumText text={score} />
                  </span>
                </span>
              </>
            )}{' '}
            <span className={item.liked ? 'mine-likes is-liked' : 'mine-likes'}>
              <LikeHeart />
              {/* Read as "좋아요 128", or "좋아요 128, 내가 누름"; the picture says nothing. */}
              <span className="visually-hidden">좋아요</span>{' '}
              {/* No .num: in the heart-tall line the digits already meet the heart (3.4, 3.5). */}
              <span className="react-count">{item.likeCount}</span>
              {item.liked && <span className="visually-hidden">, 내가 누름</span>}
            </span>
          </p>
        </div>
        <div className="ig-party">
          <PartyPreview preview={item.preview} names={names} />
        </div>
        {item.visibility && (
          <>
            {' '}
            <Tag tone={RANGE_TONES[item.visibility]} look="soft" size="s">
              {visibilityName(item.visibility)}
            </Tag>
          </>
        )}
      </Link>
      {/* The admin's reason for its author, under the card and outside its link (59.3). */}
      {item.hidden && item.hiddenReason && (
        <p className="mine-hidden-reason">숨긴 이유: {item.hiddenReason}</p>
      )}
      {/* How many card pictures an admin removed, after the hide reason (design standard 60). */}
      {!!item.removedPictures && item.removedPictures > 0 && (
        <p className="mine-hidden-reason">{removedLine(item.removedPictures)}</p>
      )}
    </li>
  );
}
