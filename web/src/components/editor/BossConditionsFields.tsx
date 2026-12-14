import { useId } from 'react';
import type { Boss } from '../../api';
import { BOSS_TYPE_LABELS, CONTENT_LABELS, DIFFICULTY_LABELS, TERRAIN_LABELS } from '../../labels';
import {
  ARMOR_TYPES,
  bossHasContent,
  CONTENTS,
  type ConditionsDraft,
  DIFFICULTIES,
  difficultyAllowed,
  difficultyWhy,
  fitConditions,
  highestDifficulty,
  TERRAINS,
} from '../../tactic/editor/conditions';
import { BossPicker } from '../BossPicker';
import { BossType, BossTypeIcon, TerrainIcon } from '../GameIcons';
import { Choices } from './Choices';

/**
 * The five boss conditions (plan step 8, section 4.2; direction.md 5.8 "보스 정보"): the content,
 * the boss, the terrain, the difficulty and, in a grand assault, the type. A total assault takes
 * the boss's type, shown in words. "타입" is the armor type, shown as the attack type that works
 * on it (spec 5 "타입", step 11d); the terrains and the types have their icons. The boss is
 * picked from banners ([BossPicker], step 11e). What cannot be picked stays in the list, off, with
 * the reason under its row. The new tactic screen and the editor's "보스 조건 바꾸기" share it.
 */
export function BossConditionsFields({
  bosses,
  draft,
  onChange,
}: {
  bosses: readonly Boss[];
  draft: ConditionsDraft;
  onChange: (draft: ConditionsDraft) => void;
}) {
  const bossId = useId();
  const boss = bosses.find((each) => each.key === draft.bossKey);
  const change = (part: ConditionsDraft) => onChange(fitConditions({ ...draft, ...part }, bosses));

  const terrainOff = boss !== undefined && TERRAINS.some((each) => !boss.terrains.includes(each));
  const contentOff = boss !== undefined && CONTENTS.some((each) => !bossHasContent(boss, each));

  return (
    <>
      <Choices
        words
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
      />
      <BossPicker
        className="field"
        label="보스"
        bosses={bosses}
        value={draft.bossKey ?? null}
        onChange={(key) => change({ bossKey: key ?? undefined })}
        empty="보스 선택"
        off={(each) =>
          highestDifficulty(each, draft.content) === null
            ? '아직 나오지 않음'
            : draft.content !== undefined && !bossHasContent(each, draft.content)
              ? `${CONTENT_LABELS[draft.content]} 없음`
              : null
        }
      />
      <Choices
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
          label: DIFFICULTY_LABELS[value],
          off: !difficultyAllowed(value, boss, draft.content),
        }))}
        value={draft.difficulty ?? null}
        onChange={(difficulty) => change({ difficulty })}
        why={difficultyWhy(boss, draft.content)}
      />
      {draft.content === 'grand_assault' ? (
        <Choices
          legend="타입"
          name={`${bossId}-armor`}
          choices={ARMOR_TYPES.map((value) => ({
            value,
            label: BOSS_TYPE_LABELS[value],
            icon: <BossTypeIcon armorType={value} size={20} />,
          }))}
          value={draft.armorType ?? null}
          onChange={(armorType) => change({ armorType })}
        />
      ) : (
        <div className="fixed-choice">
          <p className="fixed-choice-label">타입</p>
          <p className="fixed-value">
            {boss ? <BossType armorType={boss.armorType} /> : '보스를 고르면 정해집니다'}{' '}
            <span className="hint">(총력전은 보스의 타입으로 정해집니다)</span>
          </p>
        </div>
      )}
    </>
  );
}
