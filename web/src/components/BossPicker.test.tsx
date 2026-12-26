import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Boss } from '../api';
import { BossPicker } from './BossPicker';

afterEach(cleanup);

function boss(key: string, name: string, changes: Partial<Boss> = {}): Boss {
  return {
    key,
    name,
    supportsTotalAssault: true,
    supportsGrandAssault: false,
    armorType: 'light',
    subArmorType: null,
    terrains: ['street'],
    maxDifficultyJp: 'insane',
    maxDifficultyGlobal: 'insane',
    bannerUrl: `/images/bosses/banner/${key}-0123456789ab.png`,
    bannerFace: { x: 50, y: 50, scale: 1 },
    insaneFace: { x: 50, y: 50, scale: 1 },
    lobbyBackgrounds: [],
    stats: [],
    battleSeconds: [],
    ...changes,
  };
}

const BOSSES = [
  boss('binah', '비나', { supportsGrandAssault: true }),
  boss('chesed', '헤세드'),
  boss('hod', '호드'),
  boss('nightmare', '악몽 열차', { bannerUrl: null }),
];

function Picker({
  emptyOption = false,
  off,
  start = null,
}: {
  emptyOption?: boolean;
  off?: (boss: Boss) => string | null;
  start?: string | null;
}) {
  const [value, setValue] = useState<string | null>(start);
  return (
    <>
      <BossPicker
        label="보스"
        bosses={BOSSES}
        value={value}
        onChange={setValue}
        empty={emptyOption ? '전체' : '보스 선택'}
        emptyOption={emptyOption}
        off={off}
      />
      <output>{value ?? 'none'}</output>
    </>
  );
}

const box = () => screen.getByRole('combobox', { name: '보스' });
const picked = () => screen.getByRole('status').textContent;
const key = (name: string) => fireEvent.keyDown(box(), { key: name });

describe('BossPicker', () => {
  it('shows "보스 선택" with no pick and no list until it opens', () => {
    render(<Picker />);
    expect(box().textContent).toContain('보스 선택');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryAllByRole('option')).toEqual([]);
  });

  it('opens with the keys, moves, picks with Enter and closes', () => {
    render(<Picker />);
    key('ArrowDown');
    expect(box().getAttribute('aria-expanded')).toBe('true');
    const options = screen.getAllByRole('option');
    expect(options.map((option) => option.querySelector('.boss-row-name')?.textContent)).toEqual([
      '비나',
      '헤세드',
      '호드',
      '악몽 열차',
    ]);
    expect(box().getAttribute('aria-activedescendant')).toBe(options[0].id);

    key('ArrowDown');
    expect(box().getAttribute('aria-activedescendant')).toBe(options[1].id);
    key('End');
    expect(box().getAttribute('aria-activedescendant')).toBe(options[3].id);
    key('Home');
    key('Enter');
    expect(picked()).toBe('binah');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().textContent).toContain('비나');
    expect(box().textContent).toContain('총력전 · 대결전');
  });

  it('keeps the keyboard row when the list opens under a resting pointer; a pointer move takes it', () => {
    render(<Picker />);
    key('ArrowDown');
    const options = screen.getAllByRole('option');
    // The browser sends mouseover/mouseenter to the row that appeared under the pointer.
    fireEvent.mouseEnter(options[2]);
    expect(box().getAttribute('aria-activedescendant')).toBe(options[0].id);
    fireEvent.mouseMove(options[2]);
    expect(box().getAttribute('aria-activedescendant')).toBe(options[2].id);
  });

  it('finds a name by its first letters and closes with Esc without picking', () => {
    render(<Picker start="binah" />);
    key('ArrowDown');
    fireEvent.keyDown(box(), { key: '호' });
    const options = screen.getAllByRole('option');
    expect(box().getAttribute('aria-activedescendant')).toBe(options[2].id);
    expect(options[0].getAttribute('aria-selected')).toBe('true');
    key('Escape');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(picked()).toBe('binah');
  });

  it('draws the banner with no words, and only the name without one', () => {
    render(<Picker />);
    fireEvent.click(box());
    const binah = screen.getByRole('option', { name: '비나' });
    const picture = binah.querySelector('img');
    expect(picture?.getAttribute('src')).toBe('/images/bosses/banner/binah-0123456789ab.png');
    expect(picture?.getAttribute('alt')).toBe('');
    expect(screen.getByRole('option', { name: '악몽 열차' }).querySelector('img')).toBeNull();

    // A picture that does not load leaves the name alone, and the row keeps its place.
    if (picture) fireEvent.error(picture);
    expect(screen.getByRole('option', { name: '비나' }).querySelector('img')).toBeNull();
  });

  it('treats a picked banner that fails to load (a key whose file is gone) as no banner', () => {
    render(<Picker start="chesed" />);
    const picture = box().querySelector('img');
    expect(picture?.getAttribute('src')).toBe('/images/bosses/banner/chesed-0123456789ab.png');

    // The 404: the closed box keeps the name and its contents, with no empty picture left.
    if (picture) fireEvent.error(picture);
    expect(box().querySelector('img')).toBeNull();
    expect(box().querySelector('.boss-row-name')?.textContent).toBe('헤세드');
    expect(box().querySelector('.boss-row-tags')?.textContent).toBe('총력전');
    expect(box().className).toContain('is-set');

    // The list does not try the same address again; the other bosses keep theirs.
    fireEvent.click(box());
    expect(screen.getByRole('option', { name: '헤세드' }).querySelector('img')).toBeNull();
    expect(screen.getByRole('option', { name: '호드' }).querySelector('img')).not.toBeNull();
  });

  it('keeps an off row in the list with its reason, and does not pick it', () => {
    render(<Picker off={(each) => (each.key === 'hod' ? '아직 나오지 않음' : null)} />);
    fireEvent.click(box());
    const hod = screen.getByRole('option', { name: '호드' });
    expect(hod.getAttribute('aria-disabled')).toBe('true');
    expect(hod.textContent).toContain('아직 나오지 않음');
    fireEvent.click(hod);
    expect(picked()).toBe('none');
    expect(box().getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(screen.getByRole('option', { name: '헤세드' }));
    expect(picked()).toBe('chesed');
    expect(box().getAttribute('aria-expanded')).toBe('false');
  });

  it('offers "전체" first in a filter, which picks null', () => {
    render(<Picker emptyOption start="chesed" />);
    fireEvent.click(box());
    const options = screen.getAllByRole('option');
    expect(options[0].querySelector('.boss-row-name')?.textContent).toBe('전체');
    expect(options[2].getAttribute('aria-selected')).toBe('true');
    fireEvent.click(options[0]);
    expect(picked()).toBe('none');
    expect(box().textContent).toContain('전체');
  });
});
