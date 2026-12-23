import { TACTIC_ROLE_LABELS, TERRAIN_LABELS } from '../../labels';
import { toggled } from '../../myStudents';
import {
  type BookFilter,
  RECRUIT_KINDS,
  type SchoolChip,
  TERRAINS,
  WEAPON_TYPES,
} from '../../studentBook';
import { MultiDropdown } from '../Dropdown';
import { maskStyle, TerrainIcon, useIcons } from '../GameIcons';
import { usePicture } from '../StudentFace';
import {
  AttackTypeGroup,
  ClassGroup,
  DefenseTypeGroup,
  EnglishWords,
  Group,
  POSITIONS,
  RoleIcon,
  TACTIC_ROLES,
} from './StudentFilters';

// 학생부's groups under the rule (direction.md 82.3, the user's order): 모집 유형, 클래스, 공격 타입,
// 방어 타입, 지형 적성 as plates, then 학교, 포지션, 역할, 무기 종류 as multi-pick dropdowns (82.6).

/** A school's emblem (`GET /icons` `school`) as a mask in the row's text colour (68.1), or nothing. */
function SchoolEmblem({ school }: { school: string }) {
  const url = usePicture(useIcons()?.school?.[school]);
  if (!url) return null;
  return <span className="game-icon is-large" style={maskStyle(url)} aria-hidden="true" />;
}

/** [schools]: the 학교 rows of the loaded list (`bookSchools`). */
export function BookGroups({
  filter,
  set,
  schools,
}: {
  filter: BookFilter;
  set: (part: Partial<BookFilter>) => void;
  schools: readonly SchoolChip[];
}) {
  return (
    <>
      <Group
        legend="모집 유형"
        // 통상, 한정 and 페스 pressed in 내 모집 기록's colours (82.4); 배포 and 아카이브 plain.
        parts={RECRUIT_KINDS.map(({ value, label }) => ({
          value,
          label,
          className:
            value === 'regular' || value === 'limited' || value === 'fes'
              ? `book-recruit-${value}`
              : undefined,
        }))}
        isOn={(value) => filter.recruitKinds.includes(value)}
        onPress={(value) => set({ recruitKinds: toggled(filter.recruitKinds, value) })}
      />
      <ClassGroup filter={filter} set={set} />
      <AttackTypeGroup filter={filter} set={set} />
      <DefenseTypeGroup filter={filter} set={set} />
      <Group
        legend="지형 적성"
        parts={TERRAINS.map((value) => ({
          value,
          label: TERRAIN_LABELS[value],
          icon: <TerrainIcon terrain={value} size={20} />,
        }))}
        isOn={(value) => filter.terrains.includes(value)}
        onPress={(value) => set({ terrains: toggled(filter.terrains, value) })}
      />
      {/* Two a row where the panel has 20rem, one under it (82.6). */}
      <div className="book-dropdowns">
        <div className="book-dropdown-grid">
          <MultiDropdown
            label="학교"
            values={filter.schools}
            options={schools.map(({ value, label, full }) => ({
              value,
              name: label,
              // A short name is drawn; the full one is read and shown on hover.
              label: (
                <>
                  <SchoolEmblem school={value} />
                  {full === label ? (
                    label
                  ) : (
                    <>
                      <span aria-hidden="true">{label}</span>
                      <span className="visually-hidden">{full}</span>
                    </>
                  )}
                </>
              ),
              title: full === label ? undefined : full,
            }))}
            onChange={(schools) => set({ schools })}
          />
          <MultiDropdown
            label="포지션"
            values={filter.positions}
            options={POSITIONS.map(({ value, en, ko }) => ({
              value,
              name: en,
              label: <EnglishWords en={en} ko={ko} />,
            }))}
            onChange={(positions) => set({ positions })}
          />
          <MultiDropdown
            label="역할"
            values={filter.tacticRoles}
            options={TACTIC_ROLES.map((value) => ({
              value,
              name: TACTIC_ROLE_LABELS[value],
              label: (
                <>
                  <RoleIcon role={value} />
                  {TACTIC_ROLE_LABELS[value]}
                </>
              ),
            }))}
            onChange={(tacticRoles) => set({ tacticRoles })}
          />
          <MultiDropdown
            label="무기 종류"
            values={filter.weaponTypes}
            options={WEAPON_TYPES.map(({ value, ko }) => ({
              value,
              name: value,
              label: <EnglishWords en={value} ko={ko} />,
            }))}
            onChange={(weaponTypes) => set({ weaponTypes })}
          />
        </div>
      </div>
    </>
  );
}
