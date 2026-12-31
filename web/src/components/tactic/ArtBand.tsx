import type { CSSProperties } from 'react';
import type { ArmorType, BossAttackType, Difficulty, Terrain } from '../../api';
import type { components } from '../../generated/api';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  DIFFICULTY_GAME_WORDS,
  DIFFICULTY_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../../labels';
import { BossArmorIcon, BossAttackIcon, TerrainIcon } from '../GameIcons';
import { useFace, usePicture } from '../StudentFace';

/**
 * The boss pictures a band draws (spec 8, 11.1): the illustration for the difficulty with its face
 * point and scale, and the lobby background for the terrain. Each may be missing.
 */
export type BandBoss = {
  name: string;
  portraitUrl?: string | null;
  lobbyBgUrl?: string | null;
  portraitFace?: components['schemas']['PortraitFace'] | null;
  /** The boss's 공격 타입 for the band (direction.md 64.2); null or missing draws no chip. */
  attackType?: BossAttackType | null;
};

/**
 * The art layers of the board card's band (direction.md 5.8 "내 택틱" v7, 5.9), shared by the
 * board card and the read screen head (5.10c): the terrain's lobby background, the boss's picture
 * in its own box right of the words (placed by its face point, drawn at its scale), and the scrim.
 * Each picture has its CSS stand-in while it is missing or fails to load: the gradient per terrain,
 * and the boss name in faint leaned text. All of it is decoration (`aria-hidden`, `alt=""`): the
 * words say the boss and the terrain.
 */
export function BandArt({ boss, terrain }: { boss: BandBoss; terrain: Terrain }) {
  const background = usePicture(boss.lobbyBgUrl, 'background');
  const portrait = useFace(boss.portraitUrl);
  const face = boss.portraitFace;
  // The face point places the picture in the art box; the scale sets its height (direction.md 5.8).
  const placed = face
    ? ({ '--fx': face.x, '--fy': face.y, '--s': face.scale } as CSSProperties)
    : undefined;

  return (
    <>
      {/* Keyed by address, as the boss below: a new picture never paints over the old one. */}
      <span
        key={background ?? ''}
        className={background ? 'ig-bg' : `ig-bg is-fallback is-${terrain}`}
        style={background ? { backgroundImage: `url(${JSON.stringify(background)})` } : undefined}
        aria-hidden="true"
      />
      <span className="ig-art" aria-hidden="true">
        {portrait.src ? (
          // A new element per address: while the next boss loads, the browser must not keep
          // painting the boss before (a data place, spec 11.1).
          <img
            key={portrait.src}
            className="ig-boss"
            src={portrait.src}
            alt=""
            style={placed}
            onLoad={(event) => {
              // Its own width:height (--r), for the 미래시 card's pictures of other shapes (52.3).
              const image = event.currentTarget;
              if (image.naturalHeight > 0)
                image.style.setProperty('--r', String(image.naturalWidth / image.naturalHeight));
            }}
            onError={portrait.fail}
          />
        ) : (
          <span className="ig-none">{boss.name}</span>
        )}
      </span>
      <span className="ig-scrim" aria-hidden="true" />
    </>
  );
}

/**
 * The difficulty of line 1: the game's English word for the eye (`lang="en"`), the Korean word for
 * a screen reader ("TORMENT", heard as "토먼트").
 */
export function BandDifficulty({ difficulty }: { difficulty: Difficulty }) {
  return (
    <>
      <span className="ig-diff" lang="en" aria-hidden="true">
        {DIFFICULTY_GAME_WORDS[difficulty]}
      </span>
      <span className="visually-hidden">{DIFFICULTY_LABELS[difficulty]}</span>
    </>
  );
}

/**
 * The terrain and the types of line 3: the terrain's icon and name, then each 방어 타입's shield and
 * armor name in its color on art, then the 공격 타입's sword and name (direction.md 64). A tactic has
 * one armor; a 미래시 card has one to three ([sub]: the second is the boss's sub armor), or none and
 * maybe no terrain (52.1). [attackHint] is heard after the attack type ("인세인 이상").
 */
export function BandWhere({
  armorTypes,
  sub = false,
  attackType = null,
  attackHint = null,
  terrain,
}: {
  armorTypes: readonly ArmorType[];
  sub?: boolean;
  attackType?: BossAttackType | null;
  attackHint?: string | null;
  /** One terrain, or every terrain of a boss (the 시즌·보스 정보 boss page head, 88.3). */
  terrain: Terrain | readonly Terrain[] | null;
}) {
  const terrains: readonly Terrain[] =
    terrain === null ? [] : typeof terrain === 'string' ? [terrain] : terrain;
  return (
    <span className="ig-where">
      {terrains.map((each) => (
        <span key={each} className="icon-name ig-terrain">
          <TerrainIcon terrain={each} size={20} />
          {TERRAIN_LABELS[each]}
        </span>
      ))}
      {terrains.length > 0 && (armorTypes.length > 0 || attackType) && ' '}
      {armorTypes.map((armorType, index) => (
        <span key={armorType} className={`icon-name ig-type is-${TYPE_COLORS[armorType]}`}>
          <BossArmorIcon armorType={armorType} size={20} />
          <span className="visually-hidden">
            {sub && index > 0 ? '부 방어 타입 ' : '방어 타입 '}
          </span>
          {ARMOR_TYPE_LABELS[armorType]}
        </span>
      ))}
      {attackType && armorTypes.length > 0 && ' '}
      {attackType && (
        <span className={`icon-name ig-type is-${BOSS_ATTACK_COLORS[attackType]}`}>
          <BossAttackIcon attackType={attackType} size={20} />
          <span className="visually-hidden">공격 타입 </span>
          {BOSS_ATTACK_LABELS[attackType]}
          {attackHint && <span className="visually-hidden"> ({attackHint})</span>}
        </span>
      )}
    </span>
  );
}
