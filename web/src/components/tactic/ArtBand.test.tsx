import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BandArt } from './ArtBand';

afterEach(cleanup);

const boss = (key: string) => ({
  name: key,
  portraitUrl: `/images/${key}.png`,
  lobbyBgUrl: `/images/${key}-street.png`,
  portraitFace: { x: 50, y: 50, scale: 1 },
});

describe('BandArt', () => {
  it('mounts new picture elements for new addresses, so the old boss is never painted', () => {
    const view = render(<BandArt boss={boss('old')} terrain="street" />);
    const oldImage = view.container.querySelector('img.ig-boss');
    const oldBackground = view.container.querySelector('.ig-bg');

    view.rerender(<BandArt boss={boss('new')} terrain="street" />);
    expect(oldImage?.isConnected).toBe(false);
    expect(oldBackground?.isConnected).toBe(false);
    expect(view.container.querySelector('img.ig-boss')?.getAttribute('src')).toBe(
      '/images/new.png',
    );
    expect(view.container.innerHTML).not.toContain('/images/old');
  });
});
