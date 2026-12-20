import { describe, expect, it, vi } from 'vitest';
import { keepClear } from './TableScroll';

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
  return { scroller, chip };
}

describe('keepClear', () => {
  it('puts the start edge of a control wider than the room at the sticky columns', () => {
    const { scroller, chip } = table(257, 112);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'start' });
  });

  it('leaves a control wider than the room alone once its start edge is clear', () => {
    const { scroller, chip } = table(263, 112);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).not.toHaveBeenCalled();
  });

  it("puts a wide control back after the browser's own scroll took it under the columns", async () => {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    const { scroller, chip } = table(300, 112);
    document.body.append(scroller);
    chip.focus();
    keepClear(scroller, chip);
    await frame();
    expect(chip.scrollIntoView).not.toHaveBeenCalled();
    // WebKit's scroll comes after the first frame.
    chip.getBoundingClientRect = () => rect(252, 112);
    await frame();
    expect(chip.scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      block: 'nearest',
      inline: 'start',
    });

    // Not once the focus has moved on.
    keepClear(scroller, chip);
    chip.blur();
    await frame();
    await frame();
    expect(chip.scrollIntoView).toHaveBeenCalledTimes(2);
    scroller.remove();
  });

  it('leaves the nearest scroll to a control that fits and is under the columns', () => {
    const { scroller, chip } = table(250, 80);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('brings a control out from under the shade at the end, as wide as the end padding', () => {
    // The box ends at 359; a 16px shade starts at 343.
    const { scroller, chip } = table(270, 80);
    scroller.style.scrollPaddingInlineEnd = '16px';
    document.body.append(scroller);
    keepClear(scroller, chip);
    scroller.remove();
    expect(chip.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('keeps clear of the names where they are the only sticky column', () => {
    const { scroller, chip } = table(250, 80);
    scroller.querySelector('.growth-perfect-cell')?.setAttribute('class', 'growth-who');
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
  });

  it('does not scroll a control that fits and stands clear', () => {
    const { scroller, chip } = table(270, 80);
    keepClear(scroller, chip);
    expect(chip.scrollIntoView).not.toHaveBeenCalled();
  });
});
