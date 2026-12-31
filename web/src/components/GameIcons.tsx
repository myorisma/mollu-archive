import { type CSSProperties, createContext, type ReactNode, use, useEffect, useState } from 'react';
import {
  type ArmorType,
  type BossAttackType,
  type EventStageArmor,
  fetchIcons,
  type Icons,
  type Student,
  type Terrain,
} from '../api';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  ROLE_LABELS,
  STAGE_ARMOR_COLORS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import { HeartIcon } from './icons';
import { usePicture } from './StudentFace';

// The UI pictures (step 11d, direction.md 2.5): the terrain icons, the type icons and the
// class lettering. Each is one color, so none is an <img>: a span uses it as a CSS mask and paints
// it with a color token, which follows light, dark and forced colors. The addresses come from
// `GET /icons` once per page; a picture with no address (not copied yet, taken down, or the request
// failed) or one that fails to load (a key whose file is gone) is left out and the name alone stays.

const IconsContext = createContext<Icons | null>(null);

/** Asks for the addresses once. Below it, [useIcons] has them; without it every picture is left out. */
export function IconsProvider({ children }: { children: ReactNode }) {
  const [icons, setIcons] = useState<Icons | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchIcons(controller.signal)
      .then(setIcons)
      .catch(() => {
        // The names stay; the pictures only help.
      });
    return () => controller.abort();
  }, []);
  return <IconsContext value={icons}>{children}</IconsContext>;
}

/** Hands known addresses down without a request: the preview window and the tests. */
export function IconsGiven({ icons, children }: { icons: Icons | null; children: ReactNode }) {
  return <IconsContext value={icons}>{children}</IconsContext>;
}

export function useIcons(): Icons | null {
  return use(IconsContext);
}

/** The mask of one picture: the address goes into a custom property the stylesheet reads. */
export function maskStyle(url: string): CSSProperties {
  // Asset keys are lowercase letters, digits and / _ . -, and the base is ours: nothing to escape
  // but the quotes JSON adds.
  return { '--icon': `url(${JSON.stringify(url)})` } as CSSProperties;
}

/**
 * A terrain's icon in --ink, or nothing. [size] 16 in text, 20 in a list filter, 32 on the 보스 정보
 * pick buttons (direction.md 27).
 */
export function TerrainIcon({
  terrain,
  size = 16,
}: {
  terrain: Terrain;
  /** 32 is the 보스 정보 pick buttons' size (direction.md 27). */
  size?: 16 | 20 | 32;
}) {
  const url = usePicture(useIcons()?.terrain[terrain]);
  if (!url) return null;
  const sizeClass = size === 32 ? ' is-large is-xl' : size === 20 ? ' is-large' : '';
  return (
    <span
      className={`game-icon${sizeClass} terrain-icon`}
      style={maskStyle(url)}
      aria-hidden="true"
    />
  );
}

/** A terrain's icon and name: "▲시가지". */
export function TerrainName({ terrain }: { terrain: Terrain }) {
  return (
    <span className="icon-name">
      <TerrainIcon terrain={terrain} />
      {TERRAIN_LABELS[terrain]}
    </span>
  );
}

/** A type icon (the shield or the sword) painted in a type color, or nothing (direction.md 64). */
function TypeIcon({
  url,
  color,
  size,
}: {
  url: string | null | undefined;
  color: string;
  size: 16 | 20;
}) {
  const shown = usePicture(url);
  if (!shown) return null;
  return (
    <span
      className={`game-icon${size === 20 ? ' is-large' : ''} type-icon type-${color}`}
      style={maskStyle(shown)}
      aria-hidden="true"
    />
  );
}

/** The defense icon in the color of the boss's armor (방어 타입, direction.md 64.1), or nothing. */
export function BossArmorIcon({ armorType, size = 16 }: { armorType: ArmorType; size?: 16 | 20 }) {
  return <TypeIcon url={useIcons()?.type.defense} color={TYPE_COLORS[armorType]} size={size} />;
}

/** The defense icon in the color of a stage enemy's armour, 일반 in gray (90.8), or nothing. */
export function StageArmorIcon({ armor }: { armor: EventStageArmor }) {
  return <TypeIcon url={useIcons()?.type.defense} color={STAGE_ARMOR_COLORS[armor]} size={16} />;
}

/** The attack icon in the color of the boss's attack type (공격 타입, direction.md 64.2), or nothing. */
export function BossAttackIcon({
  attackType,
  size = 16,
}: {
  attackType: BossAttackType;
  size?: 16 | 20;
}) {
  return (
    <TypeIcon url={useIcons()?.type.attack} color={BOSS_ATTACK_COLORS[attackType]} size={size} />
  );
}

/**
 * The boss's 방어 타입 (direction.md 64.1): the armor's icon and name, "방어 타입" in hidden words
 * unless a label stands before it ([labelled]). With the boss's sub armor when the tactic fights the
 * main one: "특수 · 경장", the second heard as "부 방어 타입 경장".
 */
export function BossArmor({
  armorType,
  boss,
  labelled = false,
}: {
  armorType: ArmorType;
  boss?: { armorType: ArmorType; subArmorType?: ArmorType | null };
  labelled?: boolean;
}) {
  const sub = boss && armorType === boss.armorType ? (boss.subArmorType ?? null) : null;
  return (
    <>
      <span className="icon-name" title={`방어 타입 ${ARMOR_TYPE_LABELS[armorType]}`}>
        <BossArmorIcon armorType={armorType} />
        {!labelled && <span className="visually-hidden">방어 타입 </span>}
        {ARMOR_TYPE_LABELS[armorType]}
      </span>
      {sub && (
        <>
          {' · '}
          <span className="icon-name" title={`부 방어 타입 ${ARMOR_TYPE_LABELS[sub]}`}>
            <BossArmorIcon armorType={sub} />
            <span className="visually-hidden">부 방어 타입 </span>
            {ARMOR_TYPE_LABELS[sub]}
          </span>
        </>
      )}
    </>
  );
}

/**
 * The boss's 공격 타입 (direction.md 64.2): the sword and the name, "공격 타입" in hidden words unless
 * a label stands before it ([labelled]).
 */
export function BossAttack({
  attackType,
  labelled = false,
}: {
  attackType: BossAttackType;
  labelled?: boolean;
}) {
  return (
    <span className="icon-name" title={`공격 타입 ${BOSS_ATTACK_LABELS[attackType]}`}>
      <BossAttackIcon attackType={attackType} />
      {!labelled && <span className="visually-hidden">공격 타입 </span>}
      {BOSS_ATTACK_LABELS[attackType]}
    </span>
  );
}

/**
 * A class name tag (spec 11.1, direction.md 2.5 "분류 글자 그림"): the class lettering in red or
 * blue, read as the Korean name; without its picture, the name in words.
 */
export function RoleName({ role }: { role: Student['role'] }) {
  const url = usePicture(useIcons()?.role[role]);
  if (!url) return <>{ROLE_LABELS[role]}</>;
  return (
    <span
      className={`role-letters role-${role}`}
      style={maskStyle(url)}
      role="img"
      aria-label={ROLE_LABELS[role]}
    />
  );
}

/**
 * The undo icon before the words of an undo button (direction.md 27 "Undo icon"): a mask in the
 * text color, so it follows the button in light, dark and forced colors. Decorative; the button's
 * name stays its words. Nothing without the picture, and the button shows the words alone.
 */
export function UndoIcon({ redo = false, drawn = false }: { redo?: boolean; drawn?: boolean }) {
  const url = usePicture(useIcons()?.common?.undo);
  // 다시 실행 is the same arrow turned round (direction.md 29.8).
  const className = redo ? 'undo-icon is-redo' : 'undo-icon';
  if (!url) {
    // [drawn]: the button may be icon-only on a phone (29.8), so a drawn arrow stands in.
    if (!drawn) return null;
    return (
      <svg className={`${className} is-drawn`} viewBox="0 0 16 14" aria-hidden="true">
        <path
          d="M5 1.5 1.5 5 5 8.5M1.5 5h8a4 4 0 0 1 0 8H6"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return <span className={className} style={maskStyle(url)} aria-hidden="true" />;
}

/**
 * The filled like heart (direction.md 5.9 "Like heart", 5.10; spec 11.1): the game's heart at 16px
 * (`GET /icons` common.heart) on the pressed like button and the tactic list card's like mark. It
 * keeps its own colors, so it is a background, not a mask. Without the picture (not uploaded, taken
 * down, or it fails to load) the drawn filled heart stands in. Decorative: the names stay the words.
 * [drawnToo] also draws the drawn heart after the picture, for a place that shows it instead in
 * forced colors (the popup's mark).
 */
export function LikeHeart({ drawnToo = false }: { drawnToo?: boolean }) {
  const url = usePicture(useIcons()?.common?.heart, 'background');
  if (!url) return <HeartIcon on />;
  const picture = (
    <span
      className="like-heart"
      style={{ backgroundImage: `url(${JSON.stringify(url)})` }}
      aria-hidden="true"
    />
  );
  return drawnToo ? (
    <>
      {picture}
      <HeartIcon on />
    </>
  ) : (
    picture
  );
}
