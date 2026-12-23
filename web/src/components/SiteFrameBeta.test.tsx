import { readFileSync } from 'node:fs';
import { cleanup, render, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AccountProvider } from '../account';
import type { FrameNavGroup } from '../siteFrameNav';
import { fakeServer, notLoggedIn } from '../testing/fakeServer';
import { SiteFrame } from './SiteFrame';

// The Beta tag on a menu item (direction.md 86.3), drawn from a fixture item: no real item has
// the flag until its own screen's PR sets it.
const fixture = vi.hoisted(() => ({ groups: [] as FrameNavGroup[] }));
vi.mock('../siteFrameNav', async (original) => ({
  ...(await original<typeof import('../siteFrameNav')>()),
  frameNavFor: () => fixture.groups,
}));

afterEach(() => cleanup());

function renderMenu(groups: FrameNavGroup[]) {
  fixture.groups = groups;
  fakeServer({ 'GET /api/v1/me': notLoggedIn });
  render(
    <AccountProvider>
      <SiteFrame path="/terms">
        <h1>본문</h1>
      </SiteFrame>
    </AccountProvider>,
    { wrapper: MemoryRouter },
  );
  return document.querySelector('.frame-side') as HTMLElement;
}

describe('a menu item in beta', () => {
  it('shows a beta tag after the name, read as "{name}, beta", and leaves the others bare', () => {
    const side = renderMenu([
      {
        id: 'top',
        audience: 'everyone',
        items: [
          { href: '/a', label: '가나', beta: true },
          { href: '/b', label: '다라' },
        ],
      },
    ]);
    const tagged = within(side).getByRole('link', { name: '가나, beta' });
    expect(tagged.querySelector('.frame-label')?.textContent).toBe('가나');
    expect(tagged.querySelector('.frame-beta .plate-tag')?.textContent).toBe('beta');
    expect(tagged.querySelector('.plate-tag')?.getAttribute('aria-hidden')).toBe('true');
    const bare = within(side).getByRole('link', { name: '다라' });
    expect(bare.querySelector('.frame-beta')).toBeNull();
  });
});

describe('the beta tag styles', () => {
  const css = readFileSync('src/styles/site-frame.css', 'utf8');
  const rules = (css.split('The beta tag after')[1] ?? '').replace(/\/\*[\s\S]*?\*\//g, '');

  it('holds a tile tag out of flow, so a tagged tile keeps the icon and name line of a bare one', () => {
    expect(rules).toMatch(
      /\[data-nav="tiles"\][^{]*\.frame-beta\s*\{[^}]*position:\s*absolute[^}]*inset-block-start:\s*-5px[^}]*inset-inline-end:\s*0/,
    );
  });

  it('hides the tag on the collapsed rail and draws it with the Tag size, no transform', () => {
    expect(rules).toMatch(/\[data-collapsed\][^{]*\.frame-beta\s*\{\s*display:\s*none/);
    expect(rules).not.toMatch(/transform|scale\(/);
  });
});
