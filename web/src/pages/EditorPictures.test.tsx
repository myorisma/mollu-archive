import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticDocument, TacticEditResponse } from '../api';
import { editResponse, editServer } from '../testing/editorFixtures';
import { heldAnswer, problem, settle } from '../testing/fakeServer';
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
const savedAnswer = () =>
  Response.json({ revision: 4, updatedAt: '2026-11-28T02:00:00Z', title: '시험 택틱' });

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
const openCard = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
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
    const css = readFileSync(join(import.meta.dirname, '..', 'styles.css'), 'utf8').replace(
      /\/\*[\s\S]*?\*\//g,
      '',
    );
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

  it('is dropped from a draft that is continued', async () => {
    const draft = { v: 2, tactic: tacticWith({ s1: 'p_gone' }, []).tactic };
    editServer(
      {},
      tacticWith({}, [], {
        draft: { ...draft, tactic: { ...draft.tactic, title: '임시저장 제목' } },
        draftSavedAt: '2026-11-28T01:00:00Z',
      }),
    );
    await openEditor();
    fireEvent.click(screen.getByRole('button', { name: '이어서 편집' }));
    await act(() => settle());
    openCard('코스트 6.5');
    expect(within(card('s1')).getByRole('button', { name: /그림 등록/ })).toBeTruthy();
  });

  it('comes off with the undo notice and [다시 실행] when the undo takes it off', async () => {
    editServer({ [UPLOAD]: () => uploaded('p_new') }, tacticWith({}, []));
    await openEditor();
    openCard('코스트 6.5');
    await choose('s1');
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await act(() => settle());

    expect(card('s1').textContent).toContain('되돌리기로 이 카드의 그림이 빠졌습니다');
    const note = card('s1').querySelector('.picture-note') as HTMLElement;
    fireEvent.click(within(note).getByRole('button', { name: '다시 실행' }));
    await act(() => settle());
    expect(within(card('s1')).getByRole('img', { name: '카드 그림 · 6.5' })).toBeTruthy();
    expect(card('s1').querySelector('.picture-note')).toBeNull();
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
