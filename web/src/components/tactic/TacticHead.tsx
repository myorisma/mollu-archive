import { type ReactNode, type Ref, useLayoutEffect, useRef, useState } from 'react';
import type { TacticContent, TacticForkedFrom, TacticSeason } from '../../api';
import { CONTENT_LABELS, seasonLabel } from '../../labels';
import { dateText } from '../../tactic/format';
import { shownScore } from '../../tactic/score';
import { youTubeVideo } from '../../tactic/youtube';
import { NumText } from '../NumText';
import { BandArt, type BandBoss, BandDifficulty, BandWhere } from './ArtBand';
import { useVideo, VideoControl, VideoPlayer } from './VideoPlayer';

/** What stands for the empty title of a private tactic. */
const UNTITLED = '(제목 없음)';

/** The tactic's title as a screen writes it. */
export function shownTitle(title: string): string {
  return title.trim() === '' ? UNTITLED : title;
}

/**
 * The read screen head (direction.md 5.10c, user decision "a2l1", 2026-12-06): the board card's art
 * band (shared with the card, ArtBand.tsx) with the boss, the difficulty and the content, the h1,
 * and the type, terrain and season; at its foot a strip with the score and [like] at the left, and
 * "▶ 참고 영상" at the right end (strip "s1", user decision 2026-12-07; 편집 is in [actions]).
 * Under the band the player when it is open, the byline with 수정일, the original of a fork, the
 * description and [actions], the button row.
 *
 * The read screen passes the like button, the popup its text mark, and the preview nothing. With
 * neither a score nor a video there is no strip, and the like ends line 3. The preview has no
 * [updatedAt].
 */
/** From this many letters (spaces counted) the byline takes the 12px step, as the account name (31.4). */
const LONG_AUTHOR_NAME = 14;

export function TacticHead({
  tactic,
  boss,
  authorName,
  season,
  updatedAt,
  heading,
  forkedFrom,
  like,
  actions,
}: {
  tactic: TacticContent;
  boss: BandBoss;
  authorName: string;
  season: TacticSeason | null | undefined;
  updatedAt?: string;
  heading?: Ref<HTMLHeadingElement>;
  forkedFrom?: TacticForkedFrom | null;
  like?: ReactNode;
  actions?: ReactNode;
}) {
  const score = shownScore(tactic.score);
  const url = tactic.videoUrl?.trim() || null;
  const youTube = url ? youTubeVideo(url) : null;
  const video = useVideo();
  const band = useBandHeight();
  const strip = score !== null || url !== null;
  const description = tactic.description.trim();

  return (
    <div className="read-head">
      <header ref={band} className="read-band">
        <BandArt boss={boss} terrain={tactic.terrain} />
        <div className="ig-text">
          <p className="ig-top">
            <span className="ig-boss-name">{boss.name}</span>{' '}
            <span className="ig-rank">
              <BandDifficulty difficulty={tactic.difficulty} />{' '}
              <span className="pc read-content">
                <small>{CONTENT_LABELS[tactic.content]}</small>
              </span>
            </span>
          </p>
          <h1
            ref={heading}
            tabIndex={-1}
            className={tactic.title.trim() === '' ? 'read-title is-empty' : 'read-title'}
          >
            {shownTitle(tactic.title)}
          </h1>
          <p className="ig-meta">
            <BandWhere
              armorTypes={[tactic.armorType]}
              attackType={boss.attackType}
              terrain={tactic.terrain}
            />
            {season && (
              <>
                {' '}
                <span className="ig-score read-season">
                  <span className="ig-score-label">시즌</span> <span>{seasonLabel(season)}</span>
                </span>
              </>
            )}
            {!strip && like && (
              <>
                {' '}
                <span className="read-like-end">{like}</span>
              </>
            )}
          </p>
        </div>
        {strip && (
          <div className="read-strip">
            {(score !== null || like) && (
              <div className="read-strip-start">
                {score !== null && (
                  <span className="read-score">
                    <span className="ig-score-label">점수</span>{' '}
                    {/* Free text: .num only when it is digits, capitals and signs alone (3.4). */}
                    <span className="read-score-value">
                      <NumText text={score} />
                    </span>
                  </span>
                )}
                {score !== null && like && <span className="read-rule" aria-hidden="true" />}
                {like}
              </div>
            )}
            {url && <VideoControl url={url} youTube={youTube} video={video} />}
          </div>
        )}
      </header>
      {url && youTube && video.open && <VideoPlayer youTube={youTube} url={url} video={video} />}
      <p className="read-byline">
        {/* One line (direction.md 53): from 14 letters one step smaller, then only the name is cut. */}
        <span
          className={[...authorName].length >= LONG_AUTHOR_NAME ? 'read-by is-long' : 'read-by'}
        >
          작성자{' '}
          <span className="read-person" title={authorName}>
            {authorName}
          </span>{' '}
          선생님
        </span>
        {updatedAt !== undefined && (
          <>
            {' '}
            {/* One unit with its dot, so a narrow line breaks before the dot, not after it. */}
            <span className="read-when">
              <span className="read-dot" aria-hidden="true">
                ·
              </span>{' '}
              <span className="read-changed">
                수정일 <time dateTime={updatedAt}>{dateText(updatedAt)}</time>
              </span>
            </span>
          </>
        )}
      </p>
      {forkedFrom && <ForkLine original={forkedFrom} />}
      {description && <Description text={description} />}
      {actions}
    </div>
  );
}

/**
 * The band grows with its title (direction.md 5.10c "Band growth"): its measured height goes into
 * `--band-h`, which the boss picture's formulas use where the card uses `--card-h`, so the picture
 * grows with the band and the face stays in the middle of its box.
 */
function useBandHeight() {
  const band = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = band.current;
    if (!element || typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(() => {
      // The padding box, which .ig-art fills: the band's border is not the picture's.
      element.style.setProperty('--band-h', `${element.clientHeight}px`);
      // The wide layout keeps the boss above the score strip (O4b); 0 without a strip.
      const strip = element.querySelector<HTMLElement>('.read-strip');
      element.style.setProperty('--strip-h', `${strip?.offsetHeight ?? 0}px`);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return band;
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

/** What the writer typed: as it is when short, else in the "설명 보기" fold. */
function Description({ text }: { text: string }) {
  const short =
    text.length <= SHORT_DESCRIPTION.characters &&
    text.split('\n').length <= SHORT_DESCRIPTION.lines;
  return short ? <p className="read-description">{text}</p> : <LongDescription text={text} />;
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
      <summary className="fold-summary">설명 보기</summary>
      <p className="read-description-text">{text}</p>
    </details>
  );
}
