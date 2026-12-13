import { describe, expect, it, vi } from 'vitest';
import { keepClear } from './GrowthTable';

const rect = (left: number, width: number) => ({ left, right: left + width, width }) as DOMRect;

/** A scroller 343px wide at 16, whose sticky columns end at 263: 96px of room right of them. */
function table(chipLeft: number, chipWidth: number) {
  const scroller = document.createElement('div');
  scroller.innerHTML =
    '<table><tbody><tr><td class="growth-perfect-cell"></td><td><button></button></td></tr></tbody></table>';
  Object.defineProperty(scroller, 'clientWidth', { value: 343 });
  scroller.getBoundingClientRect = () => rect(16, 343);
  const sticky = scroller.querySelector('.growth-perfect-cell') as HTMLElement;
  sticky.getBoundingClientRect = () => rect(16, 247);
  const chip = scroller.querySelector('button') as HTMLButtonElement;
  chip.getBoundingClientRect = () => rect(chipLeft, chipWidth);
  chip.scrollIntoView = vi.fn();
  scroller.scrollBy = vi.fn();
  return { scroller, chip };
}

describe('keepClear', () => {
  it('puts the start edge of a control wider than the room at the sticky columns', () => {
    const { scroller, chip } = table(257, 112);
    keepClear(scroller, chip);
    // By the gap itself: WebKit's own start alignment stops short where the room is a few pixels.
    expect(scroller.scrollBy).toHaveBeenCalledWith({ left: -6 });
    expect(chip.scrollIntoView).not.toHaveBeenCalled();
  });

  it('leaves a control wider than the room alone once its start edge is clear', () => {
    const { scroller, chip } = table(263, 112);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).not.toHaveBeenCalled();
    expect(scroller.scrollBy).not.toHaveBeenCalled();
  });

  it('leaves the nearest scroll to a control that fits and is under the columns', () => {
    const { scroller, chip } = table(250, 80);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('does not scroll a control that fits and stands clear', () => {
    const { scroller, chip } = table(270, 80);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).not.toHaveBeenCalled();
  });
});
