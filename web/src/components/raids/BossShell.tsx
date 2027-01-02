import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { RaidCard } from '../../forecast';
import { RaidCardView } from '../../pages/FuturePage';
import { useFitsWindow } from '../../useFitsWindow';
import { useFace, usePicture } from '../StudentFace';

/**
 * The head card of a boss page (direction.md 88.16 "The head card's picture"): the tall picture
 * alone ([tall], `alt=""`, the h1 names the boss); without it, or once it fails, today's picture
 * whole at its own ratio (at least 1.6 for square art) on its ground, also without text; without
 * that too, the card of 52.1 with its own fallbacks.
 */
export function HeadPicture({ tall, card }: { tall?: string | null; card: RaidCard }) {
  const today = useFace(card.boss?.portraitUrl);
  const ground = usePicture(card.drillGround ?? card.boss?.lobbyBgUrl, 'background');
  // The tall picture's ratio is known, so it is a background; pictures as CSS variables (rules §13).
  if (tall) {
    const picture = { '--raid-tall': `url(${JSON.stringify(tall)})` } as CSSProperties;
    return <div className="raid-picture is-tall" style={picture} />;
  }
  if (today.src)
    return (
      <div
        className={card.squareArt ? 'raid-picture is-square' : 'raid-picture'}
        style={
          ground
            ? ({ '--raid-ground': `url(${JSON.stringify(ground)})` } as CSSProperties)
            : undefined
        }
      >
        <img key={today.src} src={today.src} alt="" onError={today.fail} />
      </div>
    );
  return <RaidCardView card={card} />;
}

/**
 * A boss page's parts by the content width (88.16): under 40rem one column; from 40rem the head card
 * with the facts beside and [glance] (최근 시즌 | 플래티넘 컷) under them or across; from 88rem a
 * left column (24rem with the tall picture, 30rem without) beside [children], sticky while it fits
 * the window (as 68.10). The forms are the CSS's; [tall] picks the widths.
 */
export function BossLayout({
  tall,
  head,
  about,
  glance,
  children,
}: {
  tall: boolean;
  head: ReactNode;
  about: ReactNode;
  glance?: ReactNode;
  children: ReactNode;
}) {
  const [side, setSide] = useState<HTMLDivElement | null>(null);
  const fits = useFitsWindow(side, true);
  return (
    <div className={tall ? 'raid-boss has-tall' : 'raid-boss'}>
      <div ref={setSide} className={fits ? 'raid-side is-sticky' : 'raid-side'}>
        <div className="raid-head">{head}</div>
        <div className="raid-about">{about}</div>
        {glance && <div className="raid-glance">{glance}</div>}
      </div>
      <div className="raid-main">{children}</div>
    </div>
  );
}

/**
 * The tab in the address (88.16, as the student page's `?tab=`): the first tab has no key, an
 * unknown key opens the first, and a pick replaces the entry, keeping the other parameters.
 */
export function useAddressTab<T extends string>(
  tabs: readonly { value: T }[],
): [T, (tab: T) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const first = tabs[0]?.value as T;
  const asked = new URLSearchParams(location.search).get('tab');
  const tab = tabs.find((each) => each.value === asked && each.value !== first)?.value ?? first;
  const pick = (next: T) => {
    const query = new URLSearchParams(location.search);
    if (next === first) query.delete('tab');
    else query.set('tab', next);
    const search = query.toString();
    navigate({ search: search ? `?${search}` : '' }, { replace: true, preventScrollReset: true });
  };
  return [tab, pick];
}

/**
 * 보스 스킬 | 능력치 in the 스킬·능력치 tab (88.16): two columns when the panel is 52rem or wider (the
 * CSS); when the skills are taller than 2.5 times the 능력치 card, 능력치 comes first and the two
 * stack; they stack too when a 능력치 table would scroll in its half (88.12 keeps them unscrolled
 * from 1280). Judged in the two-column form, again when the width or [pick] changes. Without skills
 * 능력치 stands alone in the panel, as a part of its own.
 */
export function SkillsAndStats({
  skills,
  stats,
  pick,
}: {
  skills: ReactNode;
  stats: ReactNode;
  pick: unknown;
}) {
  const pair = useRef<HTMLDivElement>(null);
  const [stackedAt, setStackedAt] = useState<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new pick is judged again
  useLayoutEffect(() => setStackedAt(null), [pick]);
  useLayoutEffect(() => {
    const node = pair.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const judge = () => {
      const width = node.clientWidth;
      if (stackedAt !== null) {
        if (stackedAt !== width) setStackedAt(null);
        return;
      }
      if (getComputedStyle(node).display !== 'grid') return;
      const [first, second] = [...node.children] as HTMLElement[];
      if (!first || !second) return;
      const scrolls = [...second.querySelectorAll('.raid-stat-scroll')].some(
        (box) => box.scrollWidth > box.clientWidth + 1,
      );
      if (scrolls || first.offsetHeight > 2.5 * second.offsetHeight) setStackedAt(width);
    };
    const observer = new ResizeObserver(judge);
    observer.observe(node);
    for (const child of node.children) observer.observe(child);
    judge();
    return () => observer.disconnect();
  }, [stackedAt]);
  if (!skills) return stats;
  return (
    <div ref={pair} className={stackedAt === null ? 'raid-pair' : 'raid-pair is-stacked'}>
      {skills}
      {stats}
    </div>
  );
}
