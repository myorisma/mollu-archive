import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TableScroll } from './TableScroll';

// The box's sizes, which jsdom does not lay out: 341px of room for a 1171px table (390px phone).
const size = { room: 341, table: 1171, names: 175.6 };
const resized: (() => void)[] = [];

beforeEach(() => {
  Object.assign(size, { room: 341, table: 1171, names: 175.6 });
  resized.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resized.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => size.room);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(() => size.table);
  // The box stands 16px from the window's edge, its sticky names at its start.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => ({ left: 16, right: 16 + size.names, width: size.names }) as DOMRect,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows a cue on each side with hidden columns, on scroll and when the table changes', () => {
  render(
    <TableScroll className="growth-scroll" labelledBy="head" sticky="thead .growth-who">
      <table>
        <thead>
          <tr>
            <th className="growth-who">학생</th>
          </tr>
        </thead>
      </table>
    </TableScroll>,
  );
  const box = screen.getByRole('group');
  const frame = box.parentElement as HTMLElement;
  const cue = () => frame.className.replace('table-cue', '').trim();
  const scrollTo = (left: number) => {
    box.scrollLeft = left;
    fireEvent.scroll(box);
  };
  expect(cue()).toBe('has-end');
  expect(frame.style.getPropertyValue('--edge')).toBe('175.6px');
  scrollTo(400);
  expect(cue()).toBe('has-start has-end');
  scrollTo(830);
  expect(cue()).toBe('has-start');
  scrollTo(0);
  // A filter leaves shorter names, and the table fits a wider box.
  Object.assign(size, { room: 1171, names: 136 });
  act(() => {
    for (const callback of resized) callback();
  });
  expect(cue()).toBe('');
  expect(frame.style.getPropertyValue('--edge')).toBe('136px');
});

it('brings a focused cell out of the shade (WebKit ignores the scroll padding on Tab)', () => {
  const rect = (left: number, width: number) => ({ left, right: left + width, width }) as DOMRect;
  render(
    <TableScroll className="growth-scroll" labelledBy="head" sticky="thead .growth-who">
      <table>
        <tbody>
          <tr>
            <th className="growth-who">아루</th>
            <td>
              <input aria-label="레벨" />
            </td>
          </tr>
        </tbody>
      </table>
    </TableScroll>,
  );
  const box = screen.getByRole('group');
  const cell = screen.getByRole('textbox');
  box.style.scrollPaddingInlineEnd = '16px';
  box.getBoundingClientRect = () => rect(0, 341);
  (box.querySelector('.growth-who') as HTMLElement).getBoundingClientRect = () => rect(0, 176);
  cell.getBoundingClientRect = () => rect(290, 44);
  cell.scrollIntoView = vi.fn();
  fireEvent.focus(cell);
  expect(cell.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
});

it('starts the shade after the line drawn outside the last sticky column', () => {
  render(
    <TableScroll className="spec-table-wrap" label="표" sticky="thead th" line={2}>
      <table>
        <thead>
          <tr>
            <th>학생</th>
          </tr>
        </thead>
      </table>
    </TableScroll>,
  );
  const frame = screen.getByRole('group', { name: '표' }).parentElement as HTMLElement;
  expect(Number.parseFloat(frame.style.getPropertyValue('--edge'))).toBeCloseTo(177.6);
});
