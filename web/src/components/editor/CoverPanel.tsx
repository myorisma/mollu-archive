import { useId, useState } from 'react';
import type { Boss, Season } from '../../api';
import { freeText, readVideoUrl } from '../../tactic/editor/cover';
import { seasonFits, setCover } from '../../tactic/editor/edit';
import type { EditorField } from '../../tactic/editor/reasons';
import { IgField, IgTextArea } from '../IgField';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';
import { SeasonPicker } from './SeasonPicker';

type CoverName = Extract<EditorField, { area: 'cover' }>['field'];

/**
 * "택틱 정보" (plan decision 1; direction.md 5.8 "택틱 정보(겉면)"): one fold under the boss line,
 * closed at first, with the description, the reference video, the score, the clear time and the
 * season tag. The score and the clear time are free text such as "4006+" (spec 6.5, direction.md
 * 27). The season picker (direction.md 27) holds the merged seasons that fit the boss conditions
 * (spec 4.1), each with its number, boss and days. A season tag taken off by a change opens the
 * fold and says so under the season.
 */
export function CoverPanel({
  seasons,
  bosses,
  seasonCleared,
  onSeasonCleared,
}: {
  seasons: readonly Season[];
  bosses: readonly Boss[];
  seasonCleared: boolean;
  onSeasonCleared: (cleared: boolean) => void;
}) {
  const { content, edit, errors, locked } = useEditor();
  const ids = {
    description: useId(),
    video: useId(),
    score: useId(),
    clear: useId(),
    season: useId(),
  };
  const [open, setOpen] = useState(false);
  // The typed link, with the link it left in the content (of): an undo shows the content again.
  const [typed, setTyped] = useState<{ text: string; of: string | null }>();
  const video =
    typed && typed.of === (content.videoUrl ?? null) ? typed.text : (content.videoUrl ?? '');
  const at = (name: CoverName) =>
    errorsAt(errors, (field) => field.area === 'cover' && field.field === name);
  const fitting = seasons.filter((season) => seasonFits(content, season));
  const current = seasons.find((season) => season.id === content.seasonId);
  const videoWrong = readVideoUrl(video) === undefined;
  const anyServerError = errors.some((error) => error.field?.area === 'cover');

  return (
    <>
      <h2 className="visually-hidden">택틱 정보</h2>
      <details
        className="cover"
        open={open || seasonCleared || anyServerError}
        onToggle={(event) => setOpen(event.currentTarget.open)}
      >
        <summary className="fold-summary">
          택틱 정보{' '}
          <span className="summary-hint">점수, 클리어 타임, 시즌 태그, 참고 영상, 설명</span>
        </summary>
        {/* Locked: the summary still opens and closes; only the fields are inert. The order is the
            user's (direction.md 38.5): the result first, the description last. */}
        <div className="cover-grid" inert={locked || undefined}>
          <div className="field">
            <label htmlFor={ids.score}>점수</label>
            <IgField
              id={ids.score}
              value={content.score ?? ''}
              aria-invalid={at('score').length > 0 || undefined}
              onChange={(event) =>
                edit((now) => setCover(now, 'score', freeText(event.target.value)))
              }
            />
            <p className="hint">자유롭게 입력합니다. 예: 4006+, 약 3800만</p>
            <FieldErrors texts={at('score')} />
          </div>
          <div className="field">
            <label htmlFor={ids.clear}>클리어 타임</label>
            <IgField
              id={ids.clear}
              value={content.clearTime ?? ''}
              aria-invalid={at('clearTime').length > 0 || undefined}
              onChange={(event) =>
                edit((now) => setCover(now, 'clearTime', freeText(event.target.value)))
              }
            />
            <p className="hint">자유롭게 입력합니다. 예: 02:41.500, 약 3분</p>
            <FieldErrors texts={at('clearTime')} />
          </div>
          <div className="field season-field">
            <SeasonPicker
              label="시즌"
              seasons={current && !fitting.includes(current) ? [current, ...fitting] : fitting}
              value={content.seasonId ?? null}
              bossName={(season) => bosses.find((boss) => boss.key === season.bossKey)?.name}
              unfit={(season) => !fitting.includes(season)}
              describedBy={ids.season}
              onChange={(id) => {
                onSeasonCleared(false);
                edit((now) => setCover(now, 'seasonId', id));
              }}
            />
            <p
              id={ids.season}
              className={seasonCleared ? 'hint error' : 'hint'}
              role={seasonCleared ? 'status' : undefined}
            >
              {seasonCleared
                ? '보스 조건과 맞지 않게 된 시즌 태그를 해제했습니다. 다시 골라 주세요.'
                : fitting.length === 0
                  ? '이 보스 조건에 맞는 시즌이 없습니다.'
                  : '보스 조건에 맞는 시즌만 나옵니다.'}
            </p>
            <FieldErrors texts={at('seasonId')} />
          </div>
          <div className="field">
            <label htmlFor={ids.video}>참고 영상</label>
            <IgField
              id={ids.video}
              type="url"
              value={video}
              placeholder="https://www.youtube.com/watch?v=…"
              aria-invalid={videoWrong || at('videoUrl').length > 0 || undefined}
              onChange={(event) => {
                const value = readVideoUrl(event.target.value);
                setTyped({
                  text: event.target.value,
                  of: value === undefined ? (content.videoUrl ?? null) : value,
                });
                if (value !== undefined) edit((now) => setCover(now, 'videoUrl', value));
              }}
            />
            {videoWrong && (
              <p className="hint error">http나 https로 시작하는 링크를 입력해 주세요.</p>
            )}
            <FieldErrors texts={at('videoUrl')} />
          </div>
          <div className="field wide">
            <label htmlFor={ids.description}>설명</label>
            <IgTextArea
              id={ids.description}
              value={content.description}
              onChange={(event) => edit((now) => setCover(now, 'description', event.target.value))}
            />
            <FieldErrors texts={at('description')} />
          </div>
        </div>
      </details>
    </>
  );
}
