import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { PreviewData, PreviewMessage } from '../tactic/editor/preview';
import { pickBoss } from '../testing/bossPicker';
import { EDIT_BOSS, EDIT_STUDENTS, editResponse, editServer } from '../testing/editorFixtures';
import { fakeServer, settle } from '../testing/fakeServer';
import { EXAMPLE, GIMMICKS, STUDENTS, tacticResponse } from '../testing/tacticFixtures';
import { PREVIEW_ANSWER_MS } from './PreviewPage';

// The editor's preview window (plan step 8, section 4.12-9; test 11). The two ends talk over
// Node's BroadcastChannel, which jsdom's window does not replace.

const channels: BroadcastChannel[] = [];

afterEach(() => {
  cleanup();
  for (const channel of channels.splice(0)) channel.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** The other end of a channel, and every message it heard. */
function end(name: string) {
  const channel = new BroadcastChannel(name);
  channels.push(channel);
  const heard: PreviewMessage[] = [];
  channel.onmessage = (event) => heard.push(event.data as PreviewMessage);
  return {
    heard,
    types: () => heard.map((message) => message.type),
    /** The last content heard. */
    last: () => heard.findLast((message) => message.type === 'content')?.data,
    send: (message: PreviewMessage) => channel.postMessage(message),
  };
}

/** Lets the channel's messages arrive and the screen draw them. */
const deliver = () => act(() => settle());

function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(<App router={router} />);
  return { ...view, router, screen: within(view.container) };
}

const openPreview = (channel: string) => open(`/tactics/T1/preview?channel=${channel}`);

function previewData(changes: Partial<PreviewData['content']> = {}): PreviewData {
  return {
    content: { ...tacticResponse().tactic, ...changes },
    students: STUDENTS,
    gimmicks: GIMMICKS,
    boss: tacticResponse().boss,
    season: { id: 1, jpDisplay: '94', globalDisplay: '91' },
    authorName: '테스트선생',
  };
}

const title = () => screen.getByRole('heading', { level: 1 }).textContent;

describe('PreviewPage', () => {
  it('asks once on opening, draws what it gets and each change, with no request', async () => {
    const server = fakeServer({});
    const editor = end('c1');
    openPreview('c1');
    expect(screen.getByRole('status').textContent).toBe('편집기의 내용을 기다리는 중입니다.');
    await deliver();
    expect(editor.types()).toEqual(['request']);

    editor.send({ type: 'content', data: previewData() });
    await deliver();
    expect(title()).toBe('시험 택틱');
    expect(document.title).toBe('시험 택틱 미리보기 · 몰루 아카이브');
    expect(screen.getByText('미리보기입니다. 저장하지 않은 편집 내용도 보입니다.')).toBeTruthy();
    expect(screen.getByText('테스트선생')).toBeTruthy();
    expect(document.querySelector('.read-season')?.textContent).toBe('시즌 S91 (일본 S94)');
    expect(screen.getByRole('tab', { name: '1파티' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '코스트 6.5' })).toBeTruthy();
    // Unsaved content has no day it changed.
    expect(screen.queryByText('수정일')).toBeNull();
    // A window with the tactic only: no footer (user request 2026-12-15; the site's pages keep the
    // notices) and no account menu. (The head band is a header inside main, not the page's banner.)
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(screen.queryByText(/비공식 팬 사이트/)).toBeNull();
    expect(screen.queryByRole('link', { name: /^참고 자료/ })).toBeNull();
    expect(document.querySelector('.site-header')).toBeNull();

    editor.send({ type: 'content', data: previewData({ title: '' }) });
    await deliver();
    expect(title()).toBe('(제목 없음)');
    expect(editor.types()).toEqual(['request']);
    expect(server.sent).toEqual([]);
  });

  it('draws the 편성 card names as text, not links: a press would take the preview away (68.4)', async () => {
    const editor = end('c1');
    openPreview('c1');
    await deliver();
    editor.send({ type: 'content', data: previewData() });
    await deliver();
    expect(document.querySelectorAll('.fcard-base').length).toBeGreaterThan(0);
    expect(document.querySelector('.fcard a')).toBeNull();
  });

  it('draws the head band with its stand-ins without pictures, no like and no strip without score or video', async () => {
    const editor = end('c1');
    openPreview('c1');
    editor.send({ type: 'content', data: { ...previewData(), season: null } });
    await deliver();

    expect(screen.queryByRole('heading', { name: '택틱 정보' })).toBeNull();
    const band = document.querySelector('header.read-band') as HTMLElement;
    expect(band.querySelector('img')).toBeNull();
    expect(band.querySelector('.ig-bg')?.className).toContain('is-fallback');
    expect(band.querySelector('.ig-none')?.textContent).toBe('시험 보스');
    expect(document.querySelector('.read-strip')).toBeNull();
    expect(screen.queryByRole('button', { name: /좋아요/ })).toBeNull();
  });

  it('draws the boss pictures it gets, placed by the face point', async () => {
    const editor = end('c1');
    openPreview('c1');
    const data = previewData();
    editor.send({
      type: 'content',
      data: {
        ...data,
        boss: {
          ...data.boss,
          portraitUrl: '/images/insane.png',
          lobbyBgUrl: '/images/street.png',
          portraitFace: { x: 60, y: 20, scale: 0.8 },
        },
      },
    });
    await deliver();

    const band = document.querySelector('header.read-band') as HTMLElement;
    const boss = band.querySelector('img.ig-boss') as HTMLImageElement;
    expect(boss.getAttribute('src')).toBe('/images/insane.png');
    expect(boss.style.getPropertyValue('--fx')).toBe('60');
    expect((band.querySelector('.ig-bg') as HTMLElement).style.backgroundImage).toContain(
      '/images/street.png',
    );
  });

  it('puts the score and the video on the strip, and the clear time under the parties', async () => {
    const editor = end('c1');
    openPreview('c1');
    const data = previewData();
    editor.send({
      type: 'content',
      data: {
        ...data,
        content: {
          ...data.content,
          score: '1234567',
          document: {
            ...data.content.document,
            parties: data.content.document.parties.map((party) => ({
              ...party,
              clearTime: '02:59.000',
            })),
          },
          videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
        },
      },
    });
    await deliver();

    expect(document.querySelector('.read-strip .read-score')?.textContent).toBe('점수 1,234,567');
    expect(screen.getByRole('button', { name: '참고 영상' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /좋아요/ })).toBeNull();
    expect(document.querySelector('.read-clear-time')?.textContent).toBe(
      '점수 1,234,567 클리어 타임 02:59.000',
    );
  });

  it('hears its own channel only', async () => {
    const mine = end('c1');
    const other = end('c2');
    openPreview('c1');
    other.send({ type: 'content', data: previewData({ title: '다른 편집기' }) });
    await deliver();
    expect(title()).toBe('미리보기');

    mine.send({ type: 'content', data: previewData() });
    await deliver();
    other.send({ type: 'content', data: previewData({ title: '다른 편집기' }) });
    other.send({ type: 'closed' });
    await deliver();
    expect(title()).toBe('시험 택틱');
    expect(screen.queryByText(/편집기가 닫혔습니다/)).toBeNull();
  });

  it('keeps the last content when the editor closes, and follows it again if it is back', async () => {
    const editor = end('c1');
    openPreview('c1');
    editor.send({ type: 'content', data: previewData() });
    editor.send({ type: 'closed' });
    await deliver();
    expect(screen.getByRole('status').textContent).toBe(
      '편집기가 닫혔습니다. 마지막으로 받은 내용입니다.',
    );
    expect(title()).toBe('시험 택틱');
    expect(screen.getByRole('button', { name: '코스트 6.5' })).toBeTruthy();

    editor.send({ type: 'content', data: previewData() });
    await deliver();
    expect(screen.queryByText(/편집기가 닫혔습니다/)).toBeNull();
  });

  it('shows a party that is left when the chosen one is taken away', async () => {
    const editor = end('c1');
    openPreview('c1');
    const [first] = EXAMPLE.parties;
    const two = { ...EXAMPLE, parties: [first, { ...first, steps: [] }] };
    editor.send({ type: 'content', data: previewData({ document: two }) });
    await deliver();
    fireEvent.click(screen.getAllByRole('tab')[1]);

    editor.send({ type: 'content', data: previewData() });
    await deliver();
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true']);
    expect(screen.getByRole('button', { name: '코스트 6.5' })).toBeTruthy();
  });

  it('says how to open it when the address has no channel', async () => {
    const server = fakeServer({});
    open('/tactics/T1/preview');
    await deliver();

    expect(screen.getByRole('status').textContent).toBe(
      '이 창은 편집기의 "미리보기" 버튼으로 엽니다. 편집기에서 열어 주세요.',
    );
    expect(document.title).toBe('미리보기 · 몰루 아카이브');
    expect(server.sent).toEqual([]);
  });

  it('says that no editor answers, and still takes a late answer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    openPreview('c1');
    act(() => vi.advanceTimersByTime(PREVIEW_ANSWER_MS - 1));
    expect(screen.getByRole('status').textContent).toBe('편집기의 내용을 기다리는 중입니다.');
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole('status').textContent).toMatch(/^편집기에서 응답이 없습니다/);

    vi.useRealTimers();
    end('c1').send({ type: 'content', data: previewData() });
    await deliver();
    expect(title()).toBe('시험 택틱');
  });

  it('says that the editor closed when it never sent anything', async () => {
    const editor = end('c1');
    openPreview('c1');
    editor.send({ type: 'closed' });
    await deliver();

    expect(screen.getByRole('status').textContent).toMatch(/^편집기가 닫혔습니다/);
  });
});

/**
 * The editor of T1, once it has loaded and its effects have run, with `window.open` answering
 * [popup]. The title box can be there before the effects: on CI the first content then went out
 * after a test's channel was made, and the test heard it.
 */
async function openEditor(popup: { focus: () => void } | null = { focus: vi.fn() }) {
  const windowOpen = vi.fn((_url?: string, _name?: string, _features?: string) => popup);
  vi.stubGlobal('open', windowOpen);
  const editor = open('/tactics/T1/edit');
  await editor.screen.findByRole('textbox', { name: '택틱 제목' });
  await deliver();
  const press = () => fireEvent.click(editor.screen.getByRole('button', { name: /^미리보기/ }));
  /** The address of the last window asked for, and its channel's id. */
  const asked = () => {
    const address = String(windowOpen.mock.lastCall?.[0]);
    return { address, channel: new URL(address, 'http://localhost').searchParams.get('channel') };
  };
  const type = (value: string) =>
    fireEvent.change(editor.screen.getByRole('textbox', { name: '택틱 제목' }), {
      target: { value },
    });
  return { ...editor, windowOpen, press, asked, type };
}

/** The example with picture [id] on its first card (s1, 코스트 6.5). */
function withPicture(id: string) {
  const document = structuredClone(EXAMPLE);
  const first = document.parties[0]?.steps[0];
  if (first?.kind !== 'card') throw new Error('the example starts with a card');
  first.picture = { id };
  return document;
}

const PICTURE = {
  url: '/assets/user/card-pictures/a.webp',
  thumbUrl: '/assets/user/card-pictures/thumb/a.webp',
  width: 800,
  height: 600,
  stored: true,
};

describe('the preview’s card pictures (plan 2026-12-08-card-pictures 5.3)', () => {
  it('opens a card’s picture in a new window, as the popup does', async () => {
    fakeServer({});
    const editor = end('c9');
    openPreview('c9');
    await deliver();
    editor.send({
      type: 'content',
      data: { ...previewData({ document: withPicture('p_1') }), pictures: { p_1: PICTURE } },
    });
    await deliver();
    const link = screen.getByRole('link', { name: /^그림 · 코스트 6\.5/ });
    expect(link.getAttribute('href')).toBe(PICTURE.url);
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('gets the editor’s pictures', async () => {
    editServer({}, editResponse(withPicture('p_1'), { pictures: { p_1: PICTURE } }));
    const editor = await openEditor();
    editor.press();
    const preview = end(editor.asked().channel as string);
    preview.send({ type: 'request' });
    await deliver();
    expect(preview.last()?.pictures).toEqual({ p_1: PICTURE });
  });
});

describe('the editor and its preview', () => {
  it('opens a narrow window with a channel of its own, answers it and sends each edit', async () => {
    editServer({}, editResponse(EXAMPLE));
    const editor = await openEditor();
    editor.press();

    const { address, channel } = editor.asked();
    expect(channel).toMatch(/^[0-9a-f-]{36}$/);
    expect(address).toBe(`/tactics/T1/preview?channel=${channel}`);
    expect(editor.windowOpen.mock.lastCall?.slice(1)).toEqual([
      `preview-${channel}`,
      'popup,width=720,height=800',
    ]);
    expect(screen.queryByRole('link', { name: '새 탭에서 미리보기 열기' })).toBeNull();

    const preview = end(channel as string);
    await deliver();
    expect(preview.heard).toEqual([]);
    preview.send({ type: 'request' });
    await deliver();
    expect(preview.types()).toEqual(['content']);
    expect(preview.last()?.content.title).toBe('시험 택틱');
    expect(preview.last()?.boss).toEqual({
      key: 'e2e-boss',
      name: '시험 보스',
      armorType: 'special',
      subArmorType: 'light',
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
      attackType: null,
    });
    expect(preview.last()?.authorName).toBe('테스트선생');
    expect(preview.last()?.students.map((each) => each.id)).toEqual(
      EDIT_STUDENTS.map((each) => each.id),
    );
    // Gimmick 32 is off: the window names it as the read screen does, with no mark.
    expect(preview.last()?.gimmicks.find((each) => each.id === 32)?.name).toBe('시험 부위');

    editor.type('고친 제목');
    await deliver();
    expect(preview.types()).toEqual(['content', 'content']);
    expect(preview.last()?.content.title).toBe('고친 제목');
  });

  it('sends the boss pictures of the edited difficulty and terrain', async () => {
    const boss = {
      ...EDIT_BOSS,
      terrains: ['street', 'outdoor'] as const,
      bannerUrl: '/images/banner.png',
      bannerFace: { x: 30, y: 40, scale: 1 },
      insaneUrl: '/images/insane.png',
      insaneFace: { x: 60, y: 20, scale: 0.8 },
      lobbyBackgrounds: [{ terrain: 'outdoor' as const, url: '/images/outdoor.png' }],
    };
    editServer(
      { 'GET /api/v1/bosses': () => Response.json({ bosses: [boss] }) },
      editResponse(EXAMPLE),
    );
    const editor = await openEditor();
    editor.press();
    const preview = end(editor.asked().channel as string);
    preview.send({ type: 'request' });
    await deliver();
    const pictures = () => {
      const { portraitUrl, lobbyBgUrl, portraitFace } = preview.last()?.boss ?? {};
      return { portraitUrl, lobbyBgUrl, portraitFace };
    };
    // Insane on the street, which has no lobby background.
    expect(pictures()).toEqual({
      portraitUrl: '/images/insane.png',
      lobbyBgUrl: null,
      portraitFace: { x: 60, y: 20, scale: 0.8 },
    });

    fireEvent.click(screen.getByRole('button', { name: '보스 조건 바꾸기' }));
    const dialog = screen.getByRole('dialog', { name: '보스 조건 바꾸기' });
    const pick = (legend: string, label: string) =>
      fireEvent.click(
        within(within(dialog).getByRole('group', { name: legend })).getByRole('radio', {
          name: label,
        }),
      );
    pick('난이도', 'EXTREME익스트림');
    pick('지형', '야외');
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
    await deliver();
    expect(pictures()).toEqual({
      portraitUrl: '/images/banner.png',
      lobbyBgUrl: '/images/outdoor.png',
      portraitFace: { x: 30, y: 40, scale: 1 },
    });
  });

  it('sends the new boss’s pictures after a boss change, and nulls for a boss without any', async () => {
    const pictured = (key: string, name: string) => ({
      ...EDIT_BOSS,
      key,
      name,
      insaneUrl: `/images/${key}-insane.png`,
      insaneFace: { x: 60, y: 20, scale: 0.8 },
      lobbyBackgrounds: [{ terrain: 'street' as const, url: `/images/${key}-street.png` }],
    });
    const bosses = [
      pictured(EDIT_BOSS.key, EDIT_BOSS.name),
      pictured('other-boss', '다른 보스'),
      { ...EDIT_BOSS, key: 'bare-boss', name: '그림 없는 보스' },
    ];
    editServer(
      {
        'GET /api/v1/bosses': () => Response.json({ bosses }),
        'GET /api/v1/bosses/other-boss/gimmicks': () => Response.json({ gimmicks: [] }),
        'GET /api/v1/bosses/bare-boss/gimmicks': () => Response.json({ gimmicks: [] }),
      },
      editResponse(EXAMPLE),
    );
    const editor = await openEditor();
    editor.press();
    const preview = end(editor.asked().channel as string);
    preview.send({ type: 'request' });
    await deliver();
    const pictures = () => {
      const { name, portraitUrl, lobbyBgUrl, portraitFace } = preview.last()?.boss ?? {};
      return { name, portraitUrl, lobbyBgUrl, portraitFace };
    };
    const changeBoss = async (name: string) => {
      fireEvent.click(screen.getByRole('button', { name: '보스 조건 바꾸기' }));
      const dialog = screen.getByRole('dialog', { name: '보스 조건 바꾸기' });
      pickBoss(dialog, name);
      fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
      await deliver();
    };
    expect(pictures().portraitUrl).toBe('/images/e2e-boss-insane.png');

    await changeBoss('다른 보스');
    expect(pictures()).toEqual({
      name: '다른 보스',
      portraitUrl: '/images/other-boss-insane.png',
      lobbyBgUrl: '/images/other-boss-street.png',
      portraitFace: { x: 60, y: 20, scale: 0.8 },
    });

    // None of the boss before stays: the window draws its stand-ins.
    await changeBoss('그림 없는 보스');
    expect(pictures()).toEqual({
      name: '그림 없는 보스',
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
    });
  });

  it('brings an open window to the front instead of loading it anew', async () => {
    editServer({}, editResponse(EXAMPLE));
    const popup = { focus: vi.fn(), closed: false };
    const editor = await openEditor(popup);

    editor.press();
    editor.press();
    expect(editor.windowOpen).toHaveBeenCalledTimes(1);
    expect(popup.focus).toHaveBeenCalledTimes(2);

    popup.closed = true;
    editor.press();
    expect(editor.windowOpen).toHaveBeenCalledTimes(2);
  });

  it('offers a new tab when the browser blocks the window', async () => {
    editServer({}, editResponse(EXAMPLE));
    const editor = await openEditor(null);
    editor.press();

    // A toast whose action is the link (65.4 "More actions").
    const link = screen.getByRole('link', { name: '새 탭에서 미리보기 열기 (새 탭)' });
    expect(link.firstElementChild?.matches('svg.external-icon[aria-hidden="true"]')).toBe(true);
    expect(link.getAttribute('href')).toBe(editor.asked().address);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.closest('.toast')?.textContent).toMatch(/^브라우저가 팝업 창을 막았습니다./);

    editor.windowOpen.mockReturnValue({ focus: vi.fn() });
    editor.press();
    await waitFor(() =>
      expect(screen.queryByRole('link', { name: /새 탭에서 미리보기 열기/ })).toBeNull(),
    );
  });

  it('says that it closes, when the page goes and when the router leaves it', async () => {
    editServer({}, editResponse(EXAMPLE));
    const editor = await openEditor();
    editor.press();
    const preview = end(editor.asked().channel as string);

    window.dispatchEvent(new Event('pagehide'));
    await deliver();
    expect(preview.types()).toEqual(['closed']);

    // Back from the back-forward cache: the content goes again.
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await deliver();
    expect(preview.types()).toEqual(['closed', 'content']);

    await act(() => editor.router.navigate('/terms'));
    await deliver();
    expect(preview.types()).toEqual(['closed', 'content', 'closed']);
  });

  it('keeps two editors of one tactic apart', async () => {
    editServer({}, editResponse(EXAMPLE));
    const first = await openEditor();
    first.press();
    const one = first.asked().channel as string;
    const second = await openEditor();
    second.press();
    const two = second.asked().channel as string;
    expect(two).not.toBe(one);

    const preview = openPreview(one);
    await deliver();
    const shown = () => preview.screen.getByRole('heading', { level: 1 }).textContent;
    expect(shown()).toBe('시험 택틱');

    second.type('둘째 편집기');
    await deliver();
    expect(shown()).toBe('시험 택틱');
    first.type('첫째 편집기');
    await deliver();
    expect(shown()).toBe('첫째 편집기');

    second.unmount();
    await deliver();
    expect(preview.screen.queryByText(/편집기가 닫혔습니다/)).toBeNull();
    first.unmount();
    await deliver();
    expect(preview.screen.getByText(/편집기가 닫혔습니다/)).toBeTruthy();
    expect(shown()).toBe('첫째 편집기');
  });
});
