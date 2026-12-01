import { type Ref, useEffect, useRef, useState } from 'react';
import type { TacticBoss, TacticContent, TacticForkedFrom, TacticSeason } from '../../api';
import { CONTENT_LABELS, DIFFICULTY_LABELS, seasonBossLabel } from '../../labels';
import { clearTimeText, dateText, scoreText, videoHost } from '../../tactic/format';
import { playerUrl, type YouTubeVideo, youTubeVideo } from '../../tactic/youtube';
import { BossType, TerrainName } from '../GameIcons';
import { PlayIcon } from '../icons';

/** What stands for the empty title of a private tactic. */
const UNTITLED = '(제목 없음)';

/** The tactic's title as a screen writes it. */
export function shownTitle(title: string): string {
  return title.trim() === '' ? UNTITLED : title;
}

/**
 * What stands above a tactic's parties (direction.md 5.7): the title, the boss line, the byline
 * and "택틱 정보". The read screen and the editor's preview draw it; [updatedAt] is the saved
 * tactic's day, which unsaved content does not have. The read screen also passes [forkedFrom], the
 * original of a fork (plan step 11, section 6.2), for its line under the byline.
 */
export function TacticHead({
  tactic,
  boss,
  authorName,
  season,
  updatedAt,
  heading,
  forkedFrom,
}: {
  tactic: TacticContent;
  boss: TacticBoss;
  authorName: string;
  season: TacticSeason | null | undefined;
  updatedAt?: string;
  heading?: Ref<HTMLHeadingElement>;
  forkedFrom?: TacticForkedFrom | null;
}) {
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="read-title">
        {shownTitle(tactic.title)}
      </h1>
      <p className="read-meta">
        {boss.name} <span className="tag slant">{CONTENT_LABELS[tactic.content]}</span>,{' '}
        <span className="tag slant">{DIFFICULTY_LABELS[tactic.difficulty]}</span>,{' '}
        <TerrainName terrain={tactic.terrain} />,{' '}
        <BossType armorType={tactic.armorType} boss={boss} />
      </p>
      <p className="read-byline">
        글쓴이 <span className="read-person">{authorName}</span> 선생님
        {tactic.originalAuthor && (
          <>
            {' · 원작 '}
            <span className="read-person">{tactic.originalAuthor}</span>
          </>
        )}
      </p>
      {forkedFrom && <ForkLine original={forkedFrom} />}
      <TacticFacts tactic={tactic} bossName={boss.name} season={season} updatedAt={updatedAt} />
    </>
  );
}

/**
 * "복제한 택틱입니다. 원본: [title]" (direction.md 5.10): the original's title links to it when the
 * viewer may read it (`available`), else the line says that it cannot be seen.
 */
function ForkLine({ original }: { original: TacticForkedFrom }) {
  return (
    <p className="read-fork">
      {original.available && original.publicId ? (
        <>
          복제한 택틱입니다. 원본:{' '}
          <a className="read-fork-link" href={`/tactics/${encodeURIComponent(original.publicId)}`}>
            {shownTitle(original.title ?? '')}
          </a>
        </>
      ) : (
        '복제한 택틱입니다. 원본은 볼 수 없습니다.'
      )}
    </p>
  );
}

/**
 * Where a phone ends (plan step 7, section 4.1): a long description starts closed below it. The
 * same range form as the @media rules of styles.css, so a 480px window is wide for both.
 */
export const PHONE = '(width < 30rem)';

/** A description longer than this, or of more lines, folds into "설명 보기" (plan 4.1). */
const SHORT_DESCRIPTION = { characters: 160, lines: 3 };

/**
 * "택틱 정보" (plan step 7, decision 5): the score, the clear time and the reference video first,
 * then the season ("S91 (일본 S94) 비나") and the day it changed, each only with a value; the
 * description after them. The preview has no day it changed, and with nothing to show it draws no section.
 */
function TacticFacts({
  tactic,
  bossName,
  season,
  updatedAt,
}: {
  tactic: TacticContent;
  bossName: string;
  season: TacticSeason | null | undefined;
  updatedAt?: string;
}) {
  const description = tactic.description.trim();
  const short =
    description.length <= SHORT_DESCRIPTION.characters &&
    description.split('\n').length <= SHORT_DESCRIPTION.lines;
  const empty =
    tactic.score == null &&
    tactic.clearTimeMs == null &&
    !tactic.videoUrl &&
    !season &&
    updatedAt === undefined;
  const video = tactic.videoUrl ? youTubeVideo(tactic.videoUrl) : null;
  const player = usePlayer();
  if (empty && !description) return null;

  return (
    <section className="read-facts" aria-labelledby="facts-heading">
      <h2 id="facts-heading">택틱 정보</h2>
      <dl className="details tactic-facts">
        {tactic.score != null && (
          <>
            <dt>점수</dt>
            <dd>{scoreText(tactic.score)}</dd>
          </>
        )}
        {tactic.clearTimeMs != null && (
          <>
            <dt>클리어 타임</dt>
            <dd>{clearTimeText(tactic.clearTimeMs)}</dd>
          </>
        )}
        {tactic.videoUrl && (
          <>
            <dt>참고 영상</dt>
            <dd>
              <span className="video-cell">
                {/* The link in a new tab; the address is the writer's. */}
                <a
                  className="standalone-link"
                  href={tactic.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer nofollow ugc"
                >
                  {videoHost(tactic.videoUrl)}
                  <span className="visually-hidden"> (새 탭에서 열림)</span>
                </a>
                {video && !player.open && (
                  <button
                    ref={player.playButton}
                    type="button"
                    className="tool-button"
                    onClick={player.play}
                  >
                    <PlayIcon />
                    여기서 재생
                  </button>
                )}
              </span>
            </dd>
          </>
        )}
        {season && (
          <>
            <dt>시즌</dt>
            <dd>{seasonBossLabel(season, bossName)}</dd>
          </>
        )}
        {updatedAt !== undefined && (
          <>
            <dt>고친 날</dt>
            <dd>{dateText(updatedAt)}</dd>
          </>
        )}
      </dl>
      {video && player.open && (
        <VideoPlayer video={video} frame={player.frame} onClose={player.close} />
      )}
      {description &&
        (short ? (
          <p className="read-description">{description}</p>
        ) : (
          <LongDescription text={description} />
        ))}
    </section>
  );
}

/**
 * "여기서 재생" and its player (plan step 11, section 7.2): nothing of YouTube is made before the
 * press. The press moves the focus into the player; its close moves it back to the button that
 * comes back in its place.
 */
function usePlayer() {
  const [open, setOpen] = useState(false);
  const playButton = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  // Set by a press, so the first render does not take the focus.
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    (open ? frame.current : playButton.current)?.focus();
  }, [open]);

  return {
    open,
    playButton,
    frame,
    play: () => {
      moved.current = true;
      setOpen(true);
    },
    close: () => {
      moved.current = true;
      setOpen(false);
    },
  };
}

/** The player under the facts, 16:9 in the text column, with its note and "× 재생 창 닫기". */
function VideoPlayer({
  video,
  frame,
  onClose,
}: {
  video: YouTubeVideo;
  frame: Ref<HTMLIFrameElement>;
  onClose: () => void;
}) {
  return (
    <div className="video-frame">
      <div className="video-box">
        <iframe
          ref={frame}
          className="video-player"
          src={playerUrl(video)}
          title="참고 영상"
          referrerPolicy="strict-origin-when-cross-origin"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      </div>
      <div className="video-bar">
        <p className="video-note">
          재생 창은 YouTube가 띄웁니다. 누르기 전에는 YouTube로 아무것도 보내지 않습니다.
        </p>
        <button type="button" className="tool-button" onClick={onClose}>
          <span aria-hidden="true">×</span> 재생 창 닫기
        </button>
      </div>
    </div>
  );
}

/**
 * A long description, open from the start on a wide screen and closed on a phone (plan 4.1).
 * After that it is the person's: a change of the window does not open or close it again.
 */
function LongDescription({ text }: { text: string }) {
  const [open, setOpen] = useState(() =>
    typeof window.matchMedia === 'function' ? !window.matchMedia(PHONE).matches : true,
  );
  return (
    <details
      className="read-description"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>설명 보기</summary>
      <p className="read-description-text">{text}</p>
    </details>
  );
}
