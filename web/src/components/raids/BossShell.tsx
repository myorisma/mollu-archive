import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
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
  // Until today's picture has loaded its box keeps a height of its own (the CSS), so nothing moves.
  const [loaded, setLoaded] = useState<string | null>(null);
  // The tall picture's ratio is known, so it is a background; pictures as CSS variables (rules §13).
  if (tall) {
    const picture = { '--raid-tall': `url(${JSON.stringify(tall)})` } as CSSProperties;
    return <div className="raid-picture is-tall" style={picture} />;
  }
  if (today.src)
    return (
      <div
        className={[
          'raid-picture',
          card.squareArt && 'is-square',
          loaded !== today.src && 'is-loading',
        ]
          .filter(Boolean)
          .join(' ')}
        style={
          ground
            ? ({ '--raid-ground': `url(${JSON.stringify(ground)})` } as CSSProperties)
            : undefined
        }
      >
        <img
          key={today.src}
          src={today.src}
          alt=""
          onLoad={() => setLoaded(today.src)}
          onError={today.fail}
        />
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
 * The pair's form for 능력치 inside it: whether it stands stacked, so that 능력치 measures its own
 * form again in the same commit, and [settled], which 능력치 calls once its form has changed, so that
 * the pair is judged again before the frame is drawn. No frame shows the other form.
 */
export const PairForm = createContext({ stacked: false, settled: () => {} });

/**
 * 보스 스킬 | 능력치 in the 스킬·능력치 tab (88.16): two columns when the panel is 52rem or wider (the
 * CSS); when the skills are taller than 2.5 times the 능력치 card, 능력치 comes first and the two
 * stack; they stack too when a 능력치 table would scroll in its half (88.12 keeps them unscrolled
 * from 1280). Judged in the two-column form, again when the width or the font changes; a new
 * [pick] keeps a stacked pair stacked unless its skills would fit beside.
 * Either one alone stands in the panel as a part of its own.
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
  // The node in state: a pick that brings the pair back mounts a new one, observed afresh.
  const [pair, setPair] = useState<HTMLDivElement | null>(null);
  const [stackedAt, setStackedAt] = useState<number | null>(null);
  // Why the pair stacked: a table that scrolls beside does so for every pick; tall skills may not.
  const why = useRef<'scroll' | 'tall' | null>(null);
  const judgeNow = useRef(() => {});
  const form = useMemo(
    () => ({ stacked: stackedAt !== null, settled: () => judgeNow.current() }),
    [stackedAt],
  );
  // A pick, or the fonts once loaded, keep a stacked pair stacked unless its skills would fit
  // beside: judged on a hidden copy of the pair in the side-by-side form, so that form never
  // flashes. (A pair side by side is judged again by the observer as its parts change size.)
  const reconsider = useRef(() => {});
  reconsider.current = () => {
    if (!pair || stackedAt === null || why.current !== 'tall') return;
    const probe = pair.cloneNode(true) as HTMLElement;
    probe.classList.remove('is-stacked');
    probe.setAttribute('aria-hidden', 'true');
    Object.assign(probe.style, {
      position: 'absolute',
      visibility: 'hidden',
      pointerEvents: 'none',
      width: `${pair.clientWidth}px`,
    });
    for (const each of probe.querySelectorAll('[id]')) each.removeAttribute('id');
    pair.after(probe);
    const [skillsBeside, statsBeside] = [...probe.children] as HTMLElement[];
    // 능력치 in the copy keeps its stacked form, so its height is at most what it takes beside.
    const statsHeight = Math.max(
      statsBeside?.offsetHeight ?? 0,
      (pair.children[1] as HTMLElement | undefined)?.offsetHeight ?? 0,
    );
    const tall = (skillsBeside?.offsetHeight ?? 0) > 2.5 * statsHeight;
    probe.remove();
    if (!tall) {
      why.current = null;
      setStackedAt(null);
    }
  };
  // A pair beside is judged on the pick too, before the observer: a stack set inside its callback
  // resizes what it observes, which the browser reports as a ResizeObserver loop.
  // biome-ignore lint/correctness/useExhaustiveDependencies: judged on a new pick only
  useLayoutEffect(() => {
    reconsider.current();
    judgeNow.current();
  }, [pick]);
  // A judgement in the fallback font is not the real one: judge again once the fonts load. A
  // table that scrolled beside cannot be tried on a copy (능력치 picks its own form), so that pair
  // is judged afresh; this happens once, while the page loads.
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => {
      if (!live) return;
      // At once, so that 능력치 settles and the pair is judged again before the next frame is drawn.
      if (why.current === 'scroll') flushSync(() => setStackedAt(null));
      else reconsider.current();
    });
    return () => {
      live = false;
    };
  }, []);
  useLayoutEffect(() => {
    if (!pair || typeof ResizeObserver === 'undefined') return;
    const judge = () => {
      const width = pair.clientWidth;
      if (stackedAt !== null) {
        if (stackedAt !== width) setStackedAt(null);
        return;
      }
      if (getComputedStyle(pair).display !== 'grid') return;
      const [first, second] = [...pair.children] as HTMLElement[];
      if (!first || !second) return;
      // BossStats settles its own form first: from a stacked pair it still shows its wide form (two
      // tables across, never in a half), and a table that scrolls with its 보스 column first moves
      // the names above the numbers (88.12). The observer judges again once it has.
      if (second.querySelector('.raid-stat-pair')) return;
      const scrolls = [...second.querySelectorAll('.raid-stat-scroll')].some(
        (box) => box.scrollWidth > box.clientWidth + 1,
      );
      if (scrolls && second.querySelector('.stat-who')) return;
      if (scrolls || first.offsetHeight > 2.5 * second.offsetHeight) {
        why.current = scrolls ? 'scroll' : 'tall';
        setStackedAt(width);
      }
    };
    // Drawn before the frame: a stack set in a later task would let the side-by-side form show.
    const observer = new ResizeObserver(() => flushSync(judge));
    observer.observe(pair);
    for (const child of pair.children) observer.observe(child);
    judgeNow.current = judge;
    judge();
    return () => {
      observer.disconnect();
      judgeNow.current = () => {};
    };
  }, [pair, stackedAt]);
  if (!skills) return stats;
  if (!stats) return skills;
  return (
    <div ref={setPair} className={stackedAt === null ? 'raid-pair' : 'raid-pair is-stacked'}>
      <PairForm value={form}>
        {skills}
        {stats}
      </PairForm>
    </div>
  );
}
