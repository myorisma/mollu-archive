import { type FormEvent, type RefObject, useEffect, useRef, useState } from 'react';
import type { Boss, Season } from '../../api';
import { type ConditionsDraft, completeConditions } from '../../tactic/editor/conditions';
import { setBossConditions } from '../../tactic/editor/edit';
import { bossAttackType } from '../../tactic/editor/preview';
import { Dialog } from '../Dialog';
import { focusMissing } from '../focusMissing';
import { useGameButton } from '../GameButton';
import { BossArmor, BossAttack, TerrainName } from '../GameIcons';
import { KindWord } from '../KindWord';
import { DifficultyWord } from '../raids/BossStats';
import { Tag } from '../Tag';
import { BossConditionsFields } from './BossConditionsFields';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';

/** 인세인 and up take the bad tone on the boss line (direction.md 69); the rest are muted. */
const HIGH_DIFFICULTIES: ReadonlySet<string> = new Set(['insane', 'torment', 'lunatic']);

/**
 * The boss line under the editor's bar (direction.md 5.8 "보스 줄"): the boss's name, the content
 * as its kind word (88.7), the difficulty as a tag, the terrain, the 방어 타입 and the 공격 타입
 * (direction.md 64.3), and "보스 조건 바꾸기", which opens the new tactic screen's choices in a
 * window.
 */
export function BossLine({
  bosses,
  seasons,
  onSeasonCleared,
}: {
  bosses: readonly Boss[];
  seasons: readonly Season[];
  onSeasonCleared: () => void;
}) {
  const { content, edit, errors, announce } = useEditor();
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const boss = bosses.find((each) => each.key === content.bossKey);
  const texts = errorsAt(errors, (field) => field.area === 'boss');
  const attackType = bossAttackType(boss, content.difficulty);

  return (
    <>
      <p className="boss-line">
        <strong>{boss?.name ?? content.bossKey}</strong>{' '}
        <KindWord content={content.content} piece />{' '}
        <Tag tone={HIGH_DIFFICULTIES.has(content.difficulty) ? 'bad' : 'muted'} look="soft">
          <DifficultyWord difficulty={content.difficulty} />
        </Tag>{' '}
        <TerrainName terrain={content.terrain} /> ·{' '}
        <BossArmor armorType={content.armorType} boss={boss} />{' '}
        {attackType && (
          <>
            · <BossAttack attackType={attackType} />{' '}
          </>
        )}
        <button ref={opener} type="button" className="tool-button" onClick={() => setOpen(true)}>
          보스 조건 바꾸기
        </button>
      </p>
      <FieldErrors texts={texts} />
      {open && (
        <BossDialog
          bosses={bosses}
          returnFocus={opener}
          onClose={() => setOpen(false)}
          onChange={(conditions) => {
            const fit = setBossConditions(content, conditions, seasons);
            if (fit.seasonCleared) onSeasonCleared();
            edit((now) => setBossConditions(now, conditions, seasons).content);
            announce('보스 조건을 바꿨습니다.');
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function BossDialog({
  bosses,
  returnFocus,
  onClose,
  onChange,
}: {
  bosses: readonly Boss[];
  returnFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
  onChange: (conditions: NonNullable<ReturnType<typeof completeConditions>>) => void;
}) {
  const { content } = useEditor();
  const [initial] = useState<ConditionsDraft>({
    bossKey: content.bossKey,
    content: content.content,
    terrain: content.terrain,
    armorType: content.armorType,
    difficulty: content.difficulty,
  });
  const [draft, setDraft] = useState(initial);
  // A changed draft is kept from a stray press outside: only Esc and 취소 drop it (2026-12-08).
  const changed = (Object.keys(initial) as (keyof ConditionsDraft)[]).some(
    (key) => draft[key] !== initial[key],
  );
  const complete = completeConditions(draft);
  // 바꾸기 stays on (51.4): a press with a condition unset marks it and moves the focus there,
  // after the render that marks it.
  const [missing, setMissing] = useState(false);
  const [focusAsked, setFocusAsked] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  // The dialog's yes the yellow ig-final, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('final', { small: true });
  const no = useGameButton('sub', { small: true });
  useEffect(() => {
    if (focusAsked > 0) focusMissing(form.current);
  }, [focusAsked]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (complete) {
      onChange(complete);
      return;
    }
    setMissing(true);
    setFocusAsked((count) => count + 1);
  }

  return (
    <Dialog
      title="보스 조건 바꾸기"
      onClose={onClose}
      className="boss-dialog"
      returnFocus={returnFocus}
      backdropClose={!changed}
    >
      <form ref={form} className="form dialog-form" onSubmit={onSubmit}>
        <BossConditionsFields bosses={bosses} draft={draft} onChange={setDraft} missing={missing} />
        <p className="hint">
          보스를 바꾸면 그 보스와 맞지 않는 시즌 태그는 해제되고, 다른 보스의 기믹 블록이 남아
          있으면 저장할 수 없습니다.
        </p>
        <p className="dialog-actions">
          <button type="submit" className={yes.className} style={yes.style}>
            바꾸기
          </button>
          <button type="button" className={no.className} style={no.style} onClick={onClose}>
            취소
          </button>
        </p>
      </form>
    </Dialog>
  );
}
