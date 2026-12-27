import { type ReactNode, useId } from 'react';
import type { Boss, Content } from '../../api';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, TERRAIN_LABELS, TYPE_COLORS } from '../../labels';
import {
  ARMOR_TYPES,
  bossHasContent,
  CONTENTS,
  type ConditionsDraft,
  DIFFICULTIES,
  difficultyAllowed,
  fitConditions,
  highestDifficulty,
  TERRAINS,
} from '../../tactic/editor/conditions';
import { bossAttackType } from '../../tactic/editor/preview';
import { BossPicker } from '../BossPicker';
import { BossArmor, BossArmorIcon, BossAttack, TerrainIcon } from '../GameIcons';
import { DifficultyWord } from '../raids/BossStats';
import { Choices } from './Choices';

/**
 * Why some difficulties are off, in one sentence, or null when none is; the word drawn in English
 * and heard in Korean (direction.md 100 "Mixed wordings").
 */
function difficultyWhy(boss: Boss | undefined, content: Content | undefined): ReactNode {
  const noLunatic = (
    <>
      대결전에는 <DifficultyWord difficulty="lunatic" /> 난이도가 없습니다.
    </>
  );
  if (boss !== undefined) {
    const highest = highestDifficulty(boss, content);
    if (highest === null) return '이 보스는 아직 어느 서버에도 나오지 않았습니다.';
    if (highest !== 'lunatic') {
      return (
        <>
          이 보스는 <DifficultyWord difficulty={highest} />
          까지 있습니다. 더 높은 난이도는 고를 수 없습니다.
          {content === 'grand_assault' && highest === 'torment' && <> {noLunatic}</>}
        </>
      );
    }
  }
  return content === 'grand_assault' ? noLunatic : null;
}

/**
 * The five boss conditions (plan step 8, section 4.2; direction.md 5.8 "보스 정보"): the content,
 * the boss, the terrain, the difficulty and, in a grand assault, the 방어 타입. A total assault takes
 * the boss's 방어 타입, shown in words. The boss's 공격 타입 for the chosen difficulty follows, read
 * only (spec 5, direction.md 64.3); the terrains and the types have their icons. The boss is
 * picked from banners ([BossPicker], step 11e). What cannot be picked stays in the list, off, with
 * the reason under its row. The new tactic screen and the editor's "보스 조건 바꾸기" share it.
 */
export function BossConditionsFields({
  bosses,
  draft,
  onChange,
  missing = false,
}: {
  bosses: readonly Boss[];
  draft: ConditionsDraft;
  onChange: (draft: ConditionsDraft) => void;
  /** A press tried to go on without them: each condition still unset says so (51.4). */
  missing?: boolean;
}) {
  // An unset condition's error once [missing]; focusMissing() then finds it by aria-invalid.
  const unset = (value: unknown, words: string) =>
    missing && value === undefined ? `${words} 골라 주세요.` : null;
  const bossId = useId();
  const boss = bosses.find((each) => each.key === draft.bossKey);
  const change = (part: ConditionsDraft) => onChange(fitConditions({ ...draft, ...part }, bosses));
  const attackType = draft.difficulty ? bossAttackType(boss, draft.difficulty) : null;

  const terrainOff = boss !== undefined && TERRAINS.some((each) => !boss.terrains.includes(each));
  const contentOff = boss !== undefined && CONTENTS.some((each) => !bossHasContent(boss, each));

  return (
    <>
      <Choices
        plate
        legend="콘텐츠"
        name={`${bossId}-content`}
        choices={CONTENTS.map((value) => ({
          value,
          label: CONTENT_LABELS[value],
          off: boss !== undefined && !bossHasContent(boss, value),
        }))}
        value={draft.content ?? null}
        onChange={(content) => change({ content })}
        why={contentOff ? '이 보스에는 없는 콘텐츠는 고를 수 없습니다.' : null}
        error={unset(draft.content, '콘텐츠를')}
      />
      <BossPicker
        className="field"
        label="보스"
        bosses={bosses}
        value={draft.bossKey ?? null}
        onChange={(key) => change({ bossKey: key ?? undefined })}
        empty="보스 선택"
        error={unset(draft.bossKey, '보스를')}
        off={(each) =>
          highestDifficulty(each, draft.content) === null
            ? '아직 나오지 않음'
            : draft.content !== undefined && !bossHasContent(each, draft.content)
              ? `${CONTENT_LABELS[draft.content]} 없음`
              : null
        }
      />
      <Choices
        plate
        legend="지형"
        name={`${bossId}-terrain`}
        choices={TERRAINS.map((value) => ({
          value,
          label: TERRAIN_LABELS[value],
          icon: <TerrainIcon terrain={value} size={32} />,
          off: boss !== undefined && !boss.terrains.includes(value),
        }))}
        value={draft.terrain ?? null}
        onChange={(terrain) => change({ terrain })}
        error={unset(draft.terrain, '지형을')}
        why={
          terrainOff && boss
            ? `이 보스는 ${boss.terrains.map((each) => TERRAIN_LABELS[each]).join(', ')}에만 나옵니다.`
            : null
        }
      />
      <Choices
        legend="난이도"
        name={`${bossId}-difficulty`}
        choices={DIFFICULTIES.map((value) => ({
          value,
          label: <DifficultyWord difficulty={value} control />,
          off: !difficultyAllowed(value, boss, draft.content),
        }))}
        value={draft.difficulty ?? null}
        onChange={(difficulty) => change({ difficulty })}
        why={difficultyWhy(boss, draft.content)}
        error={unset(draft.difficulty, '난이도를')}
      />
      {draft.content === 'grand_assault' ? (
        <Choices
          plate
          legend="방어 타입"
          name={`${bossId}-armor`}
          choices={ARMOR_TYPES.map((value) => ({
            value,
            label: ARMOR_TYPE_LABELS[value],
            icon: <BossArmorIcon armorType={value} size={20} />,
            type: TYPE_COLORS[value],
          }))}
          value={draft.armorType ?? null}
          onChange={(armorType) => change({ armorType })}
          error={unset(draft.armorType, '방어 타입을')}
        />
      ) : (
        <div className="fixed-choice">
          <p className="fixed-choice-label">방어 타입</p>
          <p className="fixed-value">
            {boss ? <BossArmor armorType={boss.armorType} labelled /> : '보스를 고르면 정해집니다'}{' '}
            <span className="hint">(총력전은 보스의 방어 타입으로 정해집니다)</span>
          </p>
        </div>
      )}
      {attackType && (
        <div className="fixed-choice">
          <p className="fixed-choice-label">공격 타입</p>
          <p className="fixed-value">
            <BossAttack attackType={attackType} labelled />{' '}
            <span className="hint">(보스와 난이도로 정해집니다)</span>
          </p>
        </div>
      )}
    </>
  );
}
