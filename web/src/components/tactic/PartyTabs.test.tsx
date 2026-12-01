import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PartyTabs } from './PartyTabs';

afterEach(cleanup);

function Tabs({ names }: { names: string[] }) {
  const [selected, setSelected] = useState(0);
  return (
    <>
      <h2 id="heading">파티</h2>
      <PartyTabs names={names} selected={selected} onSelect={setSelected} labelledBy="heading" />
    </>
  );
}

const tab = (name: string) => screen.getByRole('tab', { name });
const chosen = () =>
  screen
    .getAllByRole('tab')
    .filter((each) => each.getAttribute('aria-selected') === 'true')
    .map((each) => each.textContent);

describe('PartyTabs', () => {
  it('is a tab list named by its heading, joined to the panels by id', () => {
    render(<Tabs names={['앞 파티', '2파티']} />);

    expect(screen.getByRole('tablist', { name: '파티' })).toBeTruthy();
    expect(tab('앞 파티').id).toBe('party-tab-1');
    expect(tab('앞 파티').getAttribute('aria-controls')).toBe('party-panel-1');
    expect(tab('2파티').getAttribute('aria-controls')).toBe('party-panel-2');
    expect(chosen()).toEqual(['앞 파티']);
  });

  it('keeps only the chosen tab in the tab order', () => {
    render(<Tabs names={['1파티', '2파티', '3파티']} />);

    expect(screen.getAllByRole('tab').map((each) => each.tabIndex)).toEqual([0, -1, -1]);
    fireEvent.click(tab('3파티'));
    expect(screen.getAllByRole('tab').map((each) => each.tabIndex)).toEqual([-1, -1, 0]);
  });

  it('chooses with the arrows, wrapping at the ends, and with Home and End', () => {
    render(<Tabs names={['1파티', '2파티', '3파티']} />);
    const list = screen.getByRole('tablist');

    fireEvent.keyDown(tab('1파티'), { key: 'ArrowRight' });
    expect(chosen()).toEqual(['2파티']);
    expect(document.activeElement).toBe(tab('2파티'));

    fireEvent.keyDown(list, { key: 'ArrowRight' });
    fireEvent.keyDown(list, { key: 'ArrowRight' });
    expect(chosen()).toEqual(['1파티']);

    fireEvent.keyDown(list, { key: 'ArrowLeft' });
    expect(chosen()).toEqual(['3파티']);
    expect(document.activeElement).toBe(tab('3파티'));

    fireEvent.keyDown(list, { key: 'Home' });
    expect(chosen()).toEqual(['1파티']);
    fireEvent.keyDown(list, { key: 'End' });
    expect(chosen()).toEqual(['3파티']);
  });

  it('does nothing with the arrows when there is one tab', () => {
    render(<Tabs names={['1파티']} />);

    fireEvent.keyDown(tab('1파티'), { key: 'ArrowRight' });
    expect(chosen()).toEqual(['1파티']);
  });
});
