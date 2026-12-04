import { type CSSProperties, useMemo, useRef, useState } from 'react';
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
import { NEW_WINDOW, PopupButton } from './PopupButton';
import { useFace, usePicture } from './StudentFace';
import { PartyPreview } from './tactic/PartyPreview';
import { POPUP_WINDOW, popupPath } from './tactic/ReadActions';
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
> & { hidden?: boolean };

/**
 * One My tactics item, the game's difficulty card (direction.md 5.8 "내 택틱" v7; spec 7): the whole
 * card is one link to the read page, and the popup button sits over its top right corner beside
 * it (a link cannot hold a button). Line 1 is the boss, the difficulty and the party count, line 2
 * the title, line 3 the type, the terrain and the score. Behind them, the boss's picture for the
 * difficulty on the terrain's lobby background, each with a CSS stand-in while it is missing or
 * fails to load (the picture in its own box right of the words, placed by its face point and
 * drawn at its scale); at the bottom left, party 1.
 *
 * With [likes] it is the tactic list's card (direction.md 5.9, 2026-12-05): no popup button, and the
 * like mark, the heart and the count on a small plate of its own, right of the party 1 preview on its
 * row; on a card too narrow for both it goes back to the top right corner (the stylesheet decides
 * with a container query). The mark is text inside the link, not a button.
 */
export function MyTacticCard({ item, likes }: { item: TacticCardItem; likes?: number }) {
  const title = shownTitle(item.title);
  const address = `/tactics/${encodeURIComponent(item.publicId)}`;
  const names = useMemo(() => new TacticNames(item.students, []), [item.students]);
  const background = usePicture(item.boss.lobbyBgUrl);
  const portrait = useFace(item.boss.portraitUrl);
  const score = shownScore(item.score);
  const popup = useRef<Window | null>(null);
  const [blocked, setBlocked] = useState(false);

  function openPopup() {
    // The read screen's window name: the same tactic's window comes to the front.
    if (popup.current && !popup.current.closed) {
      popup.current.focus();
      return;
    }
    const opened = window.open(popupPath(item.publicId), `tactic-${item.publicId}`, POPUP_WINDOW);
    popup.current = opened;
    opened?.focus();
    setBlocked(!opened);
  }

  // The face point places the picture in the art box; the scale sets its height (direction.md 5.8).
  const face = {
    '--fx': item.boss.portraitFace.x,
    '--fy': item.boss.portraitFace.y,
    '--s': item.boss.portraitFace.scale,
  } as CSSProperties;

  return (
    <li className={likes === undefined ? 'mine-item' : 'mine-item has-likes'}>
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
            <span className={`icon-name ig-type is-${TYPE_COLORS[item.armorType]}`}>
              <BossTypeIcon armorType={item.armorType} size={20} />
              {BOSS_TYPE_LABELS[item.armorType]}
            </span>{' '}
            <span className="icon-name ig-terrain">
              <TerrainIcon terrain={item.terrain} size={20} />
              {TERRAIN_LABELS[item.terrain]}
            </span>
            {score && (
              <>
                {' '}
                <span className="ig-score">
                  <span className="ig-score-label">점수</span>{' '}
                  <span className="ig-score-value">{score}</span>
                </span>
              </>
            )}
          </p>
        </div>
        <div className="ig-party">
          <PartyPreview preview={item.preview} partyCount={item.partyCount} names={names} />
          {likes !== undefined && (
            <span className="mine-likes">
              <LikeHeart />
              {/* Read as "좋아요 128"; the picture says nothing. */}
              <span className="visually-hidden">좋아요 </span>
              {likes}
            </span>
          )}
        </div>
      </a>
      {likes === undefined && (
        <PopupButton
          className="mine-popup"
          label={`팝업 창으로 보기: ${title} ${NEW_WINDOW}`}
          onClick={openPopup}
        />
      )}
      {blocked && (
        <p role="alert" className="mine-popup-blocked">
          브라우저가 팝업 창을 막았습니다.{' '}
          <a
            className="standalone-link"
            href={popupPath(item.publicId)}
            target="_blank"
            rel="noopener"
          >
            새 탭에서 팝업 창 열기
          </a>
        </p>
      )}
    </li>
  );
}
