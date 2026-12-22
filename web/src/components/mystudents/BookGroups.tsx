import { useId } from 'react';
import type { Icons } from '../../api';
import { TERRAIN_LABELS } from '../../labels';
import { toggled } from '../../myStudents';
import {
  type BookFilter,
  RANKS,
  type Rank,
  RECRUIT_KINDS,
  rankLabel,
  type SchoolChip,
  TERRAINS,
  terrainNote,
  WEAPON_TYPES,
} from '../../studentBook';
import { maskStyle, TerrainIcon, useIcons } from '../GameIcons';
import { usePicture } from '../StudentFace';
import { TogglePlate } from '../TogglePlate';
import { Group } from './StudentFilters';

// 학생부's groups after 역할 (Step 12 plan A2.1 item 3; direction.md 68.1; the mock
// `book-filters`): 학교, 무기 종류, 지형 적성, 획득 유형.

/**
 * shortcut: the aptitude mood icons have no address in `GET /icons`; until they do, a rank shows
 * its word alone.
 */
type BookIcons = Icons & { aptitude?: Partial<Record<Rank, string | null>> };

const useBookIcons = () => useIcons() as BookIcons | null;

/** A school's emblem (`GET /icons` `school`) as a mask in the part's text colour (68.1), or nothing. */
function SchoolEmblem({ school }: { school: string }) {
  const url = usePicture(useIcons()?.school?.[school]);
  if (!url) return null;
  return <span className="game-icon is-large" style={maskStyle(url)} aria-hidden="true" />;
}

/** A rank's mood icon in its own colours (68.1), or nothing. */
function RankIcon({ rank }: { rank: Rank }) {
  const url = usePicture(useBookIcons()?.aptitude?.[rank]);
  if (!url) return null;
  return <img className="book-rank-icon" src={url} alt="" width={20} height={20} />;
}

/** [schools]: the 학교 chips of the loaded list (`bookSchools`). */
export function BookGroups({
  filter,
  set,
  schools,
}: {
  filter: BookFilter;
  set: (part: Partial<BookFilter>) => void;
  schools: readonly SchoolChip[];
}) {
  const noteId = useId();
  return (
    <>
      <Group
        legend="학교"
        perRow={3}
        parts={schools.map(({ value, label, full }) => ({
          value,
          // A short label is drawn; the full name is read and shown on hover. The drawn label cuts
          // with "…" rather than spill if a fallback font or rounding makes it wider than its part.
          label:
            full === label ? (
              <span className="book-school-label">{label}</span>
            ) : (
              <>
                <span className="book-school-label" aria-hidden="true">
                  {label}
                </span>
                <span className="visually-hidden">{full}</span>
              </>
            ),
          title: full === label ? undefined : full,
          className: 'book-school',
          icon: <SchoolEmblem school={value} />,
        }))}
        isOn={(value) => filter.schools.includes(value)}
        onPress={(value) => set({ schools: toggled(filter.schools, value) })}
      />
      <Group
        legend="무기 종류"
        perRow={4}
        parts={WEAPON_TYPES.map(({ value, ko }) => ({
          value,
          label: (
            <>
              <span lang="en">{value}</span> <span className="visually-hidden">{ko}</span>
            </>
          ),
        }))}
        isOn={(value) => filter.weaponTypes.includes(value)}
        onPress={(value) => set({ weaponTypes: toggled(filter.weaponTypes, value) })}
      />
      <fieldset className="mys-group book-terrain">
        <legend className="mys-legend">지형 적성</legend>
        <TogglePlate
          role="group"
          aria-label="지형"
          aria-describedby={noteId}
          parts={TERRAINS.map((value) => ({
            value,
            label: TERRAIN_LABELS[value],
            icon: <TerrainIcon terrain={value} size={20} />,
          }))}
          isOn={(value) => filter.terrain === value}
          onPress={(value) => set({ terrain: filter.terrain === value ? null : value })}
        />
        <TogglePlate
          role="group"
          aria-label="적성 등급"
          aria-describedby={noteId}
          parts={RANKS.map((value) => ({
            value,
            label: <span lang="en">{rankLabel(value)}</span>,
            icon: <RankIcon rank={value} />,
          }))}
          isOn={(value) => filter.ranks.includes(value)}
          onPress={(value) => set({ ranks: toggled(filter.ranks, value) })}
        />
        <p id={noteId} className="book-note">
          {terrainNote(filter.terrain, filter.ranks)}
        </p>
      </fieldset>
      <Group
        legend="획득 유형"
        parts={RECRUIT_KINDS}
        isOn={(value) => filter.recruitKinds.includes(value)}
        onPress={(value) => set({ recruitKinds: toggled(filter.recruitKinds, value) })}
      />
    </>
  );
}
