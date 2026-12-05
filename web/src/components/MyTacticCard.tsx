import { type CSSProperties, useMemo } from 'react';
import type { MyTacticItem } from '../api';
import {
  BOSS_TYPE_LABELS,
  DIFFICULTY_GAME_WORDS,
  DIFFICULTY_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import { TacticNames } from '../tactic/names';
import { BossTypeIcon, LikeHeart, TerrainIcon } from './GameIcons';
import { NumText } from './NumText';
import { useFace, usePicture } from './StudentFace';
import { PartyPreview } from './tactic/PartyPreview';
import { shownTitle } from './tactic/TacticHead';

/** The score as written (spec 6.5, 14: free text), or null when there is none. */
export function shownScore(score: string | null | undefined): string | null {
  const written = score?.trim() ?? '';
  return written === '' ? null : written;
}

/**
 * What the card draws: a My tactics item, or a tactic list item (spec 8 `GET /tactics`, the same
 * names and rules). Only My tactics knows the hidden mark.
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
> & { hidden?: boolean };

/**
 * The board card of the tactic list and My tactics, one card for both (direction.md 5.8 "내 택틱"
 * v7, 5.9; spec 7, 2026-12-05): the whole card is one link to the read page. Line 1 is the boss,
 * the difficulty and the party count, line 2 the title, line 3 the type, the terrain, the score and
 * the like mark. Behind them, the boss's picture for the difficulty on the terrain's lobby
 * background, each with a CSS stand-in while it is missing or fails to load (the picture in its own
 * box right of the words, placed by its face point and drawn at its scale); at the bottom left,
 * party 1.
 *
 * The like mark, the heart and the count, ends line 3 after its own rule, at every width (5.9 "Like
 * mark place", option A). The heart is in color only on a tactic the viewer liked, gray otherwise
 * (5.9 "Liked and not liked"). The mark is text inside the link, not a button: liking stays on the
 * read screen.
 */
export function MyTacticCard({ item }: { item: TacticCardItem }) {
  const title = shownTitle(item.title);
  const address = `/tactics/${encodeURIComponent(item.publicId)}`;
  const names = useMemo(() => new TacticNames(item.students, []), [item.students]);
  const background = usePicture(item.boss.lobbyBgUrl);
  const portrait = useFace(item.boss.portraitUrl);
  const score = shownScore(item.score);

  // The face point places the picture in the art box; the scale sets its height (direction.md 5.8).
  const face = {
    '--fx': item.boss.portraitFace.x,
    '--fy': item.boss.portraitFace.y,
    '--s': item.boss.portraitFace.scale,
  } as CSSProperties;

  return (
    <li className="mine-item">
      <a className="mine-link" href={address}>
        <span
          className={background ? 'ig-bg' : `ig-bg is-fallback is-${item.terrain}`}
          style={background ? { backgroundImage: `url(${JSON.stringify(background)})` } : undefined}
          aria-hidden="true"
        />
        <span className="ig-art" aria-hidden="true">
          {portrait.src ? (
            <img
              className="ig-boss"
              src={portrait.src}
              alt=""
              style={face}
              onError={portrait.fail}
            />
          ) : (
            <span className="ig-none">{item.boss.name}</span>
          )}
        </span>
        <span className="ig-scrim" aria-hidden="true" />
        <div className="ig-text">
          <p className="ig-top">
            <span className="ig-boss-name">{item.boss.name}</span>{' '}
            {/* The difficulty and the party count wrap as one: a long boss name goes on a line
                of its own instead of leaving the count alone on the next (direction.md 5.8). */}
            <span className="ig-rank">
              <span className="ig-diff" lang="en" aria-hidden="true">
                {DIFFICULTY_GAME_WORDS[item.difficulty]}
              </span>
              <span className="visually-hidden">{DIFFICULTY_LABELS[item.difficulty]}</span>{' '}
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
          <h2 className={item.title.trim() === '' ? 'ig-title is-empty' : 'ig-title'}>{title}</h2>
          <p className="ig-meta">
            {/* The type and the terrain wrap as one: the row breaks only before a ruled part. */}
            <span className="ig-where">
              <span className={`icon-name ig-type is-${TYPE_COLORS[item.armorType]}`}>
                <BossTypeIcon armorType={item.armorType} size={20} />
                {BOSS_TYPE_LABELS[item.armorType]}
              </span>{' '}
              <span className="icon-name ig-terrain">
                <TerrainIcon terrain={item.terrain} size={20} />
                {TERRAIN_LABELS[item.terrain]}
              </span>
            </span>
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
              <span className="num">{item.likeCount}</span>
              {item.liked && <span className="visually-hidden">, 내가 누름</span>}
            </span>
          </p>
        </div>
        <div className="ig-party">
          <PartyPreview preview={item.preview} names={names} />
        </div>
      </a>
    </li>
  );
}
