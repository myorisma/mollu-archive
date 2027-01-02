import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticDocument, TacticEditResponse } from '../api';
import { editResponse, editServer } from '../testing/editorFixtures';
import { heldAnswer, problem, settle } from '../testing/fakeServer';
import { readStyles } from '../testing/styles';
import { EXAMPLE } from '../testing/tacticFixtures';

// The card pictures in the editor (plan 2026-12-08-card-pictures, sections 3.1, 4, 5.1, 5.2 and
// 10 "Screen"; direction.md 32.10): the slot's four states, the dialog, and the pictures the server
// no longer has, dropped on load and on undo with the card's notice.

// jsdom draws no canvas: the downscale's own tests (tactic/editor/pictures.test.ts) cover it.
vi.mock('../tactic/editor/pictureCanvas', () => ({
  browserCanvas: {
    decode: async () => ({ width: 640, height: 360, source: {}, close: () => {} }),
    encode: async (_source: unknown, _w: number, _h: number, type: string) =>
      new Blob([new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8L')], { type }),
  },
}));

const UPLOAD = 'POST /api/v1/tactics/T1/pictures';
const PUT = 'PUT /api/v1/tactics/T1';
const answerSaved = (droppedPictureIds: string[] = [], title = '시험 택틱') =>
  Response.json({ revision: 4, updatedAt: '2026-11-28T02:00:00Z', title, droppedPictureIds });
const savedAnswer = () => answerSaved();

const picture = (id: string) => ({
  url: `/assets/pictures/${id}.webp`,
  thumbUrl: `/assets/pictures/${id}-thumb.webp`,
  width: 1600,
  height: 900,
  stored: true,
});
const uploaded = (id: string) => Response.json({ id, ...picture(id) }, { status: 201 });

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:local-picture');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The example with [pictures] on its cards, by step id. */
function documentWith(pictures: Record<string, string>): TacticDocument {
  const [party] = EXAMPLE.parties;
  return {
    ...EXAMPLE,
    parties: [
      {
        ...party,
        steps: party.steps.map((step) =>
          step.kind === 'card' && pictures[step.id]
            ? { ...step, picture: { id: pictures[step.id] } }
            : step,
        ),
      },
    ],
  } as TacticDocument;
}

function tacticWith(
  pictures: Record<string, string>,
  live: string[],
  changes: Partial<TacticEditResponse> = {},
): TacticEditResponse {
  return editResponse(documentWith(pictures), {
    pictures: Object.fromEntries(live.map((id) => [id, picture(id)])),
    ...changes,
  });
}

async function openEditor() {
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
  render(<App router={router} />);
  await screen.findByRole('textbox', { name: '택틱 제목' });
  await act(() => settle());
}

const card = (stepId: string) => document.getElementById(`card-${stepId}`) as HTMLElement;
const openCard = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const slot = (stepId: string) => card(stepId).querySelectorAll<HTMLElement>('.picture-slot');
const fileInput = (stepId: string) =>
  card(stepId).querySelector('input[type="file"]') as HTMLInputElement;
const aPicture = () => new File([new Uint8Array([1, 2, 3])], 'shot.png', { type: 'image/png' });

async function choose(stepId: string, file = aPicture()) {
  fireEvent.change(fileInput(stepId), { target: { files: [file] } });
  await act(() => settle());
}

function lastSaved(server: ReturnType<typeof editServer>) {
  const body = server.sent.filter((each) => `${each.method} ${each.url}` === PUT).at(-1)?.body as {
    tactic: { document: TacticDocument };
  };
  return body.tactic.document.parties[0].steps;
}

describe('the picture slot', () => {
  it('keeps one slot of one size through its four states', async () => {
    const held = heldAnswer();
    editServer({ [UPLOAD]: held.answer }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');

    // Empty: "그림 등록" and the Ctrl+V hint.
    expect(slot('s1')).toHaveLength(1);
    expect(within(slot('s1')[0]).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
    expect(slot('s1')[0].textContent).toContain('Ctrl+V');

    // Uploading: the faded preview, the progress bar and 취소.
    await choose('s1');
    expect(slot('s1')).toHaveLength(1);
    expect(slot('s1')[0].classList).toContain('is-uploading');
    expect(card('s1').querySelector('progress')).not.toBeNull();
    expect(within(card('s1')).getByRole('button', { name: '취소' })).toBeTruthy();

    // Failed: the red border's class, the reason and 다시 고르기.
    held.release(problem(429, 'pictureHourly'));
    await act(() => settle());
    expect(slot('s1')).toHaveLength(1);
    expect(slot('s1')[0].classList).toContain('is-failed');
    expect(card('s1').textContent).toContain('한 시간에 올릴 수 있는 그림 수를 넘었습니다.');
    expect(within(card('s1')).getByRole('button', { name: '다시 고르기' })).toBeTruthy();

    // Registered: the thumbnail, 바꾸기 and 지우기.
    held.release(uploaded('p_new'));
    await choose('s1');
    held.release(uploaded('p_new'));
    await act(() => settle());
    expect(slot('s1')).toHaveLength(1);
    expect(slot('s1')[0].classList).toContain('is-registered');
    expect(within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' })).toBeTruthy();
    expect(within(card('s1')).getByRole('button', { name: '바꾸기' })).toBeTruthy();
    expect(within(card('s1')).getByRole('button', { name: '지우기' })).toBeTruthy();
  });

  it('is sized by one rule only, so no state changes its box (direction.md 32.10)', () => {
    const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
      selector: selector.trim(),
      body,
    }));
    const sizing =
      /(^|[;\s])(width|height|min-width|min-height|max-width|max-height|box-sizing)\s*:/;
    const base = rules.filter((rule) => rule.selector === '.picture-slot');
    expect(base).toHaveLength(1);
    expect(base[0].body).toMatch(/width:\s*7rem/);
    expect(base[0].body).toMatch(/height:\s*3\.75rem/);
    expect(base[0].body).toMatch(/box-sizing:\s*border-box/);
    const others = rules.filter(
      (rule) =>
        rule.selector !== '.picture-slot' &&
        /\.picture-slot(?![\w-])(?![^,]*\s)/.test(rule.selector) &&
        sizing.test(rule.body),
    );
    expect(others.map((rule) => rule.selector)).toEqual([]);
  });

  it('uploads a chosen file, shows it at once, and the save sends its ID', async () => {
    const server = editServer(
      { [UPLOAD]: () => uploaded('p_new'), [PUT]: savedAnswer },
      tacticWith({}, []),
    );
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');

    expect(server.requests()).toContain(UPLOAD);
    const upload = server.sent.find((each) => `${each.method} ${each.url}` === UPLOAD);
    expect(upload?.headers.get('Content-Type')).toBeNull();
    // The local file at once: the worker may not have stored it yet.
    const thumb = within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' });
    expect(thumb.getAttribute('src')).toBe('blob:local-picture');

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    const [s1] = lastSaved(server);
    expect(s1).toMatchObject({ id: 's1', picture: { id: 'p_new' } });
  });

  it('takes a picture pasted with Ctrl+V on the chosen card', async () => {
    const server = editServer({ [UPLOAD]: () => uploaded('p_pasted') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    const file = aPicture();
    fireEvent.paste(document.body, {
      clipboardData: {
        files: [file],
        items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
      },
    });
    await act(() => settle());
    expect(server.requests()).toContain(UPLOAD);
    expect(within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' })).toBeTruthy();
  });

  it('says a refused upload in Korean words', async () => {
    editServer({ [UPLOAD]: () => problem(400, 'pictureFormat') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    expect(slot('s1')[0].classList).toContain('is-failed');
    expect(card('s1').textContent).toContain('읽을 수 없는 그림입니다.');
    // A failure in this visit is announced (direction.md 32.10, from 2026-12-24).
    expect(within(card('s1')).getByRole('alert').textContent).toContain('읽을 수 없는 그림입니다.');
  });

  it('removes the picture with 지우기, and the undo brings it back', async () => {
    editServer({}, tacticWith({ s1: 'p_live' }, ['p_live']));
    await openEditor();
    openCard('코스트 6.5');
    fireEvent.click(within(card('s1')).getByRole('button', { name: '지우기' }));
    expect(slot('s1')[0].classList).not.toContain('is-registered');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());
    expect(slot('s1')[0].classList).toContain('is-registered');
  });
});

describe('the slot borders (direction.md 32.10)', () => {
  const css = readStyles().replace(/\/\*[\s\S]*?\*\//g, '');
  const bodyOf = (selector: string) =>
    [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, each]) => each.trim() === selector)
      .map(([, , body]) => body)
      .join(';');

  it('draws the registered slot 1px solid on the fog; dotted only when empty or uploading', () => {
    expect(bodyOf('.picture-slot')).toMatch(/border:\s*2px dotted/);
    const registered = bodyOf('.picture-slot.is-registered');
    expect(registered).toMatch(/border:\s*1px solid var\(--line\)/);
    expect(registered).toMatch(/background:\s*var\(--fog\)/);
    expect(bodyOf('.picture-slot.is-failed')).toMatch(/border-color:\s*var\(--error\)/);
  });
});

describe('a failed replace', () => {
  const live = () => tacticWith({ s1: 'p_live' }, ['p_live']);

  it('keeps the registered slot and its tools, and the reason is an alert under the row', async () => {
    editServer({ [UPLOAD]: () => problem(429, 'pictureHourly') }, live());
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');

    expect(slot('s1')[0].classList).toContain('is-registered');
    expect(slot('s1')[0].classList).not.toContain('is-failed');
    expect(within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' })).toBeTruthy();
    expect(within(card('s1')).getByRole('button', { name: '바꾸기' })).toBeTruthy();
    expect(within(card('s1')).getByRole('button', { name: '지우기' })).toBeTruthy();
    expect(within(card('s1')).queryByRole('button', { name: '다시 고르기' })).toBeNull();
    const alert = within(card('s1')).getByRole('alert');
    expect(alert.textContent).toContain('한 시간에 올릴 수 있는 그림 수를 넘었습니다.');
    expect(card('s1').querySelector('.picture-row')?.contains(alert)).toBe(false);
  });

  it('stays until the next pick', async () => {
    const held = heldAnswer();
    editServer({ [UPLOAD]: held.answer }, live());
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    held.release(problem(429, 'pictureHourly'));
    await act(() => settle());
    expect(within(card('s1')).getByRole('alert')).toBeTruthy();

    await choose('s1');
    expect(slot('s1')[0].classList).toContain('is-uploading');
    expect(within(card('s1')).queryByRole('alert')).toBeNull();
  });

  it('goes away with 지우기', async () => {
    editServer({ [UPLOAD]: () => problem(429, 'pictureHourly') }, live());
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    expect(within(card('s1')).getByRole('alert')).toBeTruthy();
    fireEvent.click(within(card('s1')).getByRole('button', { name: '지우기' }));
    expect(within(card('s1')).queryByRole('alert')).toBeNull();
    expect(slot('s1')[0].classList).not.toContain('is-failed');
  });
});

describe('the paste hint follows the platform', () => {
  const touched: string[] = [];

  function platform(value: string, coarse = false) {
    vi.stubGlobal(
      'matchMedia',
      (query: string) =>
        ({
          matches: coarse && query === '(hover: none) and (pointer: coarse)',
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
          addListener: () => {},
          removeListener: () => {},
        }) as unknown as MediaQueryList,
    );
    Object.defineProperty(navigator, 'platform', { value, configurable: true });
    touched.push('platform');
  }

  afterEach(() => {
    for (const key of touched.splice(0)) Reflect.deleteProperty(navigator, key);
  });

  async function hint() {
    editServer({}, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    return slot('s1')[0].querySelector('.picture-hint')?.textContent ?? null;
  }

  it('says Ctrl+V by default', async () => {
    platform('Win32');
    expect(await hint()).toBe('Ctrl+V로 붙여넣기');
  });

  it('says ⌘V on a Mac', async () => {
    platform('MacIntel');
    expect(await hint()).toBe('⌘V로 붙여넣기');
  });

  it('says ⌘V on an iPhone', async () => {
    platform('iPhone');
    expect(await hint()).toBe('⌘V로 붙여넣기');
  });

  it('prefers userAgentData.platform when there is one', async () => {
    platform('Win32');
    Object.defineProperty(navigator, 'userAgentData', {
      value: { platform: 'macOS' },
      configurable: true,
    });
    touched.push('userAgentData');
    expect(await hint()).toBe('⌘V로 붙여넣기');
  });

  it('shows no hint on a coarse touch pointer with no hover', async () => {
    platform('Win32', true);
    expect(await hint()).toBeNull();
    expect(within(slot('s1')[0]).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
  });
});

describe('the upload and its object URLs', () => {
  it('ignores an answer that arrives after the cancel', async () => {
    const held = heldAnswer();
    editServer({ [UPLOAD]: held.answer }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.click(within(card('s1')).getByRole('button', { name: '취소' }));
    held.release(uploaded('p_late'));
    await act(() => settle());

    expect(slot('s1')[0].classList).not.toContain('is-registered');
    expect(within(card('s1')).queryByRole('img', { name: '카드 그림 · 6.5' })).toBeNull();
    expect(screen.queryByText('그림을 등록했습니다.')).toBeNull();
  });

  it('shows the scaled picture, not the original file, and frees the original', async () => {
    let count = 0;
    const made: unknown[] = [];
    URL.createObjectURL = vi.fn((blob: unknown) => {
      made.push(blob);
      return `blob:${++count}`;
    });
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    const file = aPicture();
    await choose('s1', file);

    const thumb = within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' });
    const shown = Number(thumb.getAttribute('src')?.slice('blob:'.length)) - 1;
    expect(made[shown]).not.toBe(file);
    expect((made[shown] as Blob).type).toBe('image/webp');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
    expect(URL.revokeObjectURL).not.toHaveBeenCalledWith(thumb.getAttribute('src'));
  });

  it('frees the object URL of a picture a save has deleted', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new'), [PUT]: savedAnswer }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    vi.mocked(URL.revokeObjectURL).mockClear();
    fireEvent.click(within(card('s1')).getByRole('button', { name: '지우기' }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-picture');
  });

  it('frees the object URLs when the editor goes away', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    vi.mocked(URL.revokeObjectURL).mockClear();
    cleanup();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-picture');
  });
});

describe('the paste into a text field', () => {
  it('is left to the field when the clipboard has text', async () => {
    const server = editServer({ [UPLOAD]: () => uploaded('p_pasted') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    const file = aPicture();
    fireEvent.paste(screen.getByRole('textbox', { name: '택틱 제목' }), {
      clipboardData: {
        types: ['text/plain', 'Files'],
        getData: () => '붙여넣은 글',
        files: [file],
        items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
      },
    });
    await act(() => settle());
    expect(server.requests()).not.toContain(UPLOAD);
  });

  it('still takes a picture pasted while a text field has the focus', async () => {
    const server = editServer({ [UPLOAD]: () => uploaded('p_pasted') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    const file = aPicture();
    fireEvent.paste(screen.getByRole('textbox', { name: '택틱 제목' }), {
      clipboardData: {
        types: ['Files'],
        getData: () => '',
        files: [file],
        items: [{ kind: 'file', type: file.type, getAsFile: () => file }],
      },
    });
    await act(() => settle());
    expect(server.requests()).toContain(UPLOAD);
  });
});

describe('a load that drops a gone picture', () => {
  it('is no edit: no draft is sent and the bar says nothing changed', async () => {
    const server = editServer({}, tacticWith({ s1: 'p_gone' }, []));
    await openEditor();
    await act(() => settle());
    expect(server.requests().filter((each) => each.includes('/draft'))).toEqual([]);
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
    expect(screen.getByText(/^저장됨/)).toBeTruthy();
  });
});

describe('the focus after an upload', () => {
  const thumbButton = () =>
    within(card('s1')).getByRole('button', { name: /카드 그림 · 6\.5/ }) as HTMLElement;

  it('returns to the thumbnail after a replace lands', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({ s1: 'p_live' }, ['p_live']));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    expect(document.activeElement).toBe(thumbButton());
  });

  it('returns to 바꾸기 after a replace fails (the slot stays registered)', async () => {
    editServer(
      { [UPLOAD]: () => problem(429, 'pictureHourly') },
      tacticWith({ s1: 'p_live' }, ['p_live']),
    );
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    expect(document.activeElement).toBe(within(card('s1')).getByRole('button', { name: '바꾸기' }));
  });

  it('returns to the thumbnail after 바꾸기 of the large view lands', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({ s1: 'p_live' }, ['p_live']));
    await openEditor();
    openCard('코스트 6.5');
    fireEvent.click(thumbButton());
    const dialog = screen.getByRole('dialog', { name: '카드 그림' });
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
    await choose('s1');
    expect(document.activeElement).toBe(thumbButton());
  });

  it('returns to 다시 고르기 after a first upload fails', async () => {
    editServer({ [UPLOAD]: () => problem(429, 'pictureHourly') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    expect(document.activeElement).toBe(
      within(card('s1')).getByRole('button', { name: '다시 고르기' }),
    );
  });

  it('returns to the new thumbnail after a first upload lands', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    expect(document.activeElement).toBe(thumbButton());
  });
});

describe('the picture dialog', () => {
  async function openDialog() {
    editServer({}, tacticWith({ s1: 'p_live' }, ['p_live']));
    await openEditor();
    openCard('코스트 6.5');
    const opener = within(card('s1')).getByRole('button', { name: /카드 그림 · 6\.5/ });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog', { name: '카드 그림' }) as HTMLDialogElement;
    return { opener, dialog };
  }

  it('shows the large picture with 바꾸기 and 지우기', async () => {
    const { dialog } = await openDialog();
    const large = within(dialog).getByRole('img', { name: '카드 그림 · 6.5' });
    expect(large.getAttribute('src')).toBe('/assets/pictures/p_live.webp');
    expect(within(dialog).getByRole('button', { name: '바꾸기' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '지우기' })).toBeTruthy();
  });

  it('closes on Esc, the focus back on the thumbnail', async () => {
    const { opener, dialog } = await openDialog();
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('closes on its close button', async () => {
    const { opener, dialog } = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('closes on a press on the backdrop', async () => {
    const { opener, dialog } = await openDialog();
    dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 300);
    fireEvent.pointerDown(dialog, { clientX: 10, clientY: 10 });
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('removes the picture with its 지우기, the focus on 그림 등록', async () => {
    const { dialog } = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: '지우기' }));
    await act(() => settle());
    expect(dialog.isConnected).toBe(false);
    expect(slot('s1')[0].classList).not.toContain('is-registered');
    expect(document.activeElement).toBe(
      within(card('s1')).getByRole('button', { name: /그림 등록/ }),
    );
  });
});

describe('a picture the server no longer has', () => {
  it('is dropped from its card on load, with the notice', async () => {
    editServer({}, tacticWith({ s1: 'p_gone', s2: 'p_live' }, ['p_live']));
    await openEditor();

    expect(card('s1').textContent).toContain('지워진 그림이라 이 카드에서 빠졌습니다');
    expect(within(card('s2')).getByRole('img', { name: '카드 그림 · 03:30.000' })).toBeTruthy();
    openCard('코스트 6.5');
    expect(slot('s1')[0].classList).not.toContain('is-registered');
    expect(within(card('s1')).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
  });

  it('is dropped from a draft that is continued when the saved document names it too', async () => {
    const draft = { v: 2, tactic: tacticWith({ s1: 'p_gone' }, []).tactic };
    editServer(
      {},
      tacticWith({ s1: 'p_gone' }, [], {
        draft: { ...draft, tactic: { ...draft.tactic, title: '임시저장 제목' } },
        draftSavedAt: '2026-11-28T01:00:00Z',
      }),
    );
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    openCard('코스트 6.5');
    expect(slot('s1')[0].classList).not.toContain('is-failed');
    expect(within(card('s1')).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
  });

  it('is dropped after a save that answers it dropped, with the notice', async () => {
    const server = editServer(
      { [PUT]: () => answerSaved(['p_live'], '바뀐 제목') },
      tacticWith({ s1: 'p_live', s2: 'p_kept' }, ['p_live', 'p_kept']),
    );
    await openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: '택틱 제목' }), {
      target: { value: '바뀐 제목' },
    });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).toMatchObject({ picture: { id: 'p_live' } });

    expect(card('s1').textContent).toContain('지워진 그림이라 이 카드에서 빠졌습니다');
    expect(within(card('s1')).queryByRole('img')).toBeNull();
    expect(within(card('s2')).getByRole('img', { name: '카드 그림 · 03:30.000' })).toBeTruthy();
    // The edited content is what the server stored: nothing is left unsaved.
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
    openCard('코스트 6.5');
    expect(within(card('s1')).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
  });
});

describe('a picture the worker gave up on (plan 5.1)', () => {
  const GIVEN_UP = '그림을 저장하지 못했습니다. 다시 골라 주세요.';
  // The closed card's button says 「그림 실패」 after its band.
  const GIVEN_UP_CARD = /^코스트 6\.5 ?그림 실패$/;

  /** The saved tactic has no picture; its draft names [id], which the edit answer lacks. */
  function draftNaming(id: string) {
    const draft = { v: 2, tactic: tacticWith({ s1: id }, []).tactic };
    return tacticWith({}, [], {
      draft: { ...draft, tactic: { ...draft.tactic, title: '임시저장 제목' } },
      draftSavedAt: '2026-11-28T01:00:00Z',
    });
  }

  it('shows the failed slot with the reason and 다시 고르기 in the continued draft', async () => {
    editServer({}, draftNaming('p_gaveup'));
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    openCard(GIVEN_UP_CARD);

    expect(slot('s1')).toHaveLength(1);
    expect(slot('s1')[0].classList).toContain('is-failed');
    expect(card('s1').textContent).toContain(GIVEN_UP);
    expect(within(card('s1')).getByRole('button', { name: '다시 고르기' })).toBeTruthy();
    expect(card('s1').textContent).not.toContain('지워진 그림이라');
  });

  it('says the reason as plain text, and the closed card shows 그림 실패 after its band (32.10)', async () => {
    editServer({}, draftNaming('p_gaveup'));
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());

    // Closed: the soft warn tag right after the band, inside the card's button.
    const band = card('s1').querySelector('.timing-band') as HTMLElement;
    const tag = band.nextElementSibling as HTMLElement;
    expect([...tag.classList]).toEqual(
      expect.arrayContaining(['plate-tag', 'is-warn', 'is-soft', 'is-s']),
    );
    expect(tag.textContent).toBe('그림 실패');
    expect(card('s2').querySelector('.plate-tag')).toBeNull();

    openCard(GIVEN_UP_CARD);
    expect(card('s1').textContent).toContain(GIVEN_UP);
    expect(within(card('s1')).queryByRole('alert')).toBeNull();
    expect(card('s1').querySelector('.plate-tag')).toBeNull();
  });

  it('keeps 그림 실패 through a save; a new pick takes it off, and so does 지우기 after it', async () => {
    editServer(
      { [UPLOAD]: () => uploaded('p_new'), [PUT]: () => answerSaved([], '임시저장 제목') },
      draftNaming('p_gaveup'),
    );
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    const tag = () => card('s1').querySelector('.plate-tag');
    expect(tag()?.textContent).toBe('그림 실패');
    // A save leaves it (design, 2027-01-02): only a new pick, a removal or a reopen ends it.
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(tag()?.textContent).toBe('그림 실패');

    openCard(GIVEN_UP_CARD);
    await choose('s1');
    openCard('코스트 6.5');
    expect(card('s1').querySelector('.picture-thumb')).toBeTruthy();
    expect(tag()).toBeNull();

    openCard('코스트 6.5');
    fireEvent.click(within(card('s1')).getByRole('button', { name: '지우기' }));
    await act(() => settle());
    openCard('코스트 6.5');
    expect(card('s1').querySelector('.picture-thumb')).toBeNull();
    expect(tag()).toBeNull();
  });

  it('is replaced by the next pick, and the save never sends the given-up ID', async () => {
    const server = editServer(
      { [UPLOAD]: () => uploaded('p_new'), [PUT]: () => answerSaved([], '임시저장 제목') },
      draftNaming('p_gaveup'),
    );
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    openCard(GIVEN_UP_CARD);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).not.toHaveProperty('picture');
    expect(slot('s1')[0].classList).toContain('is-failed');

    await choose('s1');
    expect(slot('s1')[0].classList).toContain('is-registered');
    expect(card('s1').textContent).not.toContain(GIVEN_UP);
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).toMatchObject({ picture: { id: 'p_new' } });
    // Taken off again, the card is empty, not failed.
    fireEvent.click(within(card('s1')).getByRole('button', { name: '지우기' }));
    await act(() => settle());
    expect(slot('s1')[0].classList).toContain('is-empty');
  });
});

describe('a picture the server no longer has, after an undo', () => {
  it('comes off with the undo toast and its [다시 실행] when the undo takes it off (65.5)', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());

    // The undo's own toast says it, with 다시 실행; the card has no line of its own.
    expect(card('s1').querySelector('.picture-note')).toBeNull();
    // Only that sentence: no "실행 취소: …" before it (design, PR 701).
    const pill = document.querySelector('.toast:has(.toast-action)') as HTMLElement;
    expect(pill.querySelector('.toast-text')?.textContent).toBe(
      '되돌리기로 이 카드의 그림이 빠졌습니다',
    );
    fireEvent.click(within(pill).getByRole('button', { name: '다시 실행' }));
    await act(() => settle());
    expect(within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' })).toBeTruthy();
    expect(card('s1').querySelector('.picture-note')).toBeNull();
  });

  const undoToast = () => document.querySelector('.toast:has(.toast-action)');

  it('takes its toast away when a save drops pictures from the cards', async () => {
    editServer(
      { [UPLOAD]: () => uploaded('p_new'), [PUT]: () => answerSaved(['p_kept'], '바뀐 제목') },
      tacticWith({ s2: 'p_kept' }, ['p_kept']),
    );
    await openEditor();
    fireEvent.change(screen.getByRole('textbox', { name: '택틱 제목' }), {
      target: { value: '바뀐 제목' },
    });
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());
    expect(undoToast()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    await waitFor(() => expect(undoToast()).toBeNull());
  });

  it('takes its toast away when a save deletes the picture the undo took off', async () => {
    const server = editServer(
      { [UPLOAD]: () => uploaded('p_new'), [PUT]: savedAnswer },
      tacticWith({}, []),
    );
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).toMatchObject({ picture: { id: 'p_new' } });
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());
    expect(undoToast()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).not.toHaveProperty('picture');
    await waitFor(() => expect(undoToast()).toBeNull());
  });

  it('takes its toast away when the content is replaced (버리기)', async () => {
    const draft = { v: 2, tactic: { ...tacticWith({}, []).tactic, title: '임시저장 제목' } };
    editServer(
      {
        [UPLOAD]: () => uploaded('p_new'),
        'PUT /api/v1/tactics/T1/draft': () =>
          Response.json({ revision: 4, draftSavedAt: '2026-11-28T02:00:00Z' }),
        'DELETE /api/v1/tactics/T1/draft?*': () => Response.json({ revision: 5 }),
      },
      tacticWith({}, [], { draft, draftSavedAt: '2026-11-28T01:00:00Z' }),
    );
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());
    expect(undoToast()).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '버리기' }));
    const dialog = screen.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
    fireEvent.click(within(dialog).getByRole('button', { name: '버리기' }));
    await act(() => settle());
    await waitFor(() => expect(undoToast()).toBeNull());
  });

  it('is dropped when the undo crosses the save that deleted it, with no [다시 실행]', async () => {
    const server = editServer({ [PUT]: savedAnswer }, tacticWith({ s1: 'p_live' }, ['p_live']));
    await openEditor();
    openCard('코스트 6.5');
    fireEvent.click(within(card('s1')).getByRole('button', { name: '지우기' }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).not.toHaveProperty('picture');

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());
    const note = card('s1').querySelector('.picture-note') as HTMLElement;
    expect(note.textContent).toContain(
      '저장한 뒤 지운 그림이라 되살릴 수 없어 이 카드에서 빠졌습니다',
    );
    expect(within(note).queryByRole('button')).toBeNull();
    expect(slot('s1')[0].classList).not.toContain('is-registered');
    await waitFor(() =>
      expect(within(card('s1')).getByRole('button', { name: /그림 등록/ })).toBeTruthy(),
    );
  });
});

describe("a card brought back by the delete toast's 되돌리기 after a save", () => {
  it('drops the picture that save deleted, so the next save never sends it', async () => {
    const server = editServer({ [PUT]: savedAnswer }, tacticWith({ s1: 'p_live' }, ['p_live']));
    await openEditor();
    fireEvent.click(within(card('s1')).getByRole('button', { name: /카드 삭제$/ }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(card('s1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    await act(() => settle());
    expect(card('s1').querySelector('.picture-note')?.textContent).toContain(
      '저장한 뒤 지운 그림이라 되살릴 수 없어 이 카드에서 빠졌습니다',
    );
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(lastSaved(server)[0]).not.toHaveProperty('picture');
  });
});

describe('a party brought back by an undo that drops a gone picture', () => {
  it('keeps its own fold: the content is a new object, but the keys still come back', async () => {
    // 가 holds the picture, 나 is the second party; both start open.
    const two = tacticWith({ s1: 'p_live' }, ['p_live']);
    const [first] = two.tactic.document.parties;
    two.tactic.document.parties = ['가', '나'].map((name, at) => ({
      ...structuredClone(first),
      name,
      steps: at === 0 ? first.steps : first.steps.map((step) => ({ ...step, picture: undefined })),
    })) as typeof two.tactic.document.parties;
    editServer({ [PUT]: () => answerSaved(['p_live']) }, two);
    await openEditor();
    const fold = () =>
      document.querySelector<HTMLDetailsElement>('.party-panel:not([hidden]) details.growth');
    const settleToggle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    const tabs = () => screen.getAllByRole('tab').map((each) => each.textContent);

    fireEvent.click(fold()?.querySelector('summary') as HTMLElement);
    await settleToggle();
    fireEvent.click(screen.getByRole('button', { name: '1파티 삭제' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '파티 삭제' }));
    // Saved without 가, the server drops p_live: the undo's content loses it, a new object.
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await act(() => settle());
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());

    expect(tabs()).toEqual(['가', '나']);
    expect(fold()?.open).toBe(false);
    fireEvent.click(screen.getByRole('tab', { name: '나' }));
    expect(fold()?.open).toBe(true);
  });
});

describe('the removal notice in the editor', () => {
  const REMOVAL = {
    count: 1,
    reason: '저작권 침해 신고',
    removedAt: '2026-12-14T05:30:00Z',
    pictureIds: ['p_gone'],
  };

  it('tells the author at the top and on the card, until a picture is set or a save lands', async () => {
    const server = editServer(
      { [UPLOAD]: () => uploaded('p_new'), [PUT]: savedAnswer },
      tacticWith({ s1: 'p_gone', s2: 'p_live' }, ['p_live'], { pictureRemovals: [REMOVAL] }),
    );
    await openEditor();

    const notice = screen.getByRole('note');
    expect(notice.textContent).toContain(
      '관리자가 카드 그림 1장을 지웠습니다. 다른 사람에게는 그림 없이 보입니다.',
    );
    expect(notice.textContent).toContain('지운 이유: 저작권 침해 신고');
    expect(within(notice).getByRole('link').getAttribute('href')).toBe(
      'mailto:molluarchive.app@gmail.com',
    );

    openCard('코스트 6.5');
    const line = card('s1').querySelector('.picture-reason') as HTMLElement;
    expect(line.textContent).toBe(
      '관리자가 이 카드의 그림을 지웠습니다. 지운 이유: 저작권 침해 신고',
    );
    expect(within(card('s1')).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
    // The generic note would say the same twice.
    expect(card('s1').querySelector('.picture-note')).toBeNull();

    // A new picture clears the card's line; the top notice stays until a save.
    await choose('s1');
    expect(card('s1').querySelector('.picture-reason')).toBeNull();
    expect(screen.queryByRole('note')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^저장/ }));
    await act(() => settle());
    expect(server.sent.some((each) => `${each.method} ${each.url}` === PUT)).toBe(true);
    expect(screen.queryByText(/카드 그림 1장을 지웠습니다/)).toBeNull();
  });

  it('shows nothing when the answer has no removals', async () => {
    editServer({}, tacticWith({ s1: 'p_gone' }, []));
    await openEditor();
    expect(screen.queryByRole('note')).toBeNull();
    openCard('코스트 6.5');
    expect(card('s1').querySelector('.picture-reason')).toBeNull();
  });
});
