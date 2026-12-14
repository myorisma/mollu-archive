import type { CSSProperties } from 'react';
import type { ArmorType, Difficulty, Terrain } from '../../api';
import type { components } from '../../generated/api';
import {
  BOSS_TYPE_LABELS,
  DIFFICULTY_GAME_WORDS,
  DIFFICULTY_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../../labels';
import { BossTypeIcon, TerrainIcon } from '../GameIcons';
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
  const background = usePicture(boss.lobbyBgUrl);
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
 * The types and the terrain of line 3, one unit that does not break inside: each type's icon and
 * name in its color on art, then the terrain's. A tactic has one type; a 미래시 card has one to
 * three, or none and maybe no terrain (direction.md 52.1).
 */
export function BandWhere({
  armorTypes,
  terrain,
}: {
  armorTypes: readonly ArmorType[];
  terrain: Terrain | null;
}) {
  return (
    <span className="ig-where">
      {armorTypes.map((armorType) => (
        <span key={armorType} className={`icon-name ig-type is-${TYPE_COLORS[armorType]}`}>
          <BossTypeIcon armorType={armorType} size={20} />
          {BOSS_TYPE_LABELS[armorType]}
        </span>
      ))}
      {terrain && armorTypes.length > 0 && ' '}
      {terrain && (
        <span className="icon-name ig-terrain">
          <TerrainIcon terrain={terrain} size={20} />
          {TERRAIN_LABELS[terrain]}
        </span>
      )}
    </span>
  );
}
