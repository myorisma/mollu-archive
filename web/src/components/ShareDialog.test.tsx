import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TacticContent, Visibility } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { tacticResponse } from '../testing/tacticFixtures';
import { ShareDialog } from './ShareDialog';

const PATCH = 'PATCH /api/v1/tactics/T1/visibility';
const SAVED = tacticResponse().tactic;
const UNTITLED: TacticContent = { ...SAVED, title: '' };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearCsrfCookie();
});

/** The window over a screen that keeps the range, as the read screen and the editor do. */
function Opened({
  start = 'private',
  content = SAVED,
  unsaved,
  beforeSend,
  onSessionEnded = () => {},
}: {
  start?: Visibility;
  content?: TacticContent;
  unsaved?: boolean;
  beforeSend?: () => Promise<void>;
  onSessionEnded?: () => void;
}) {
  const [visibility, setVisibility] = useState(start);
  const [open, setOpen] = useState(true);
  return (
    <>
      <p data-testid="now">{visibility}</p>
      {open && (
        <ShareDialog
          publicId="T1"
          visibility={visibility}
          content={content}
          unsaved={unsaved}
          beforeSend={beforeSend}
          onChanged={setVisibility}
          onSessionEnded={onSessionEnded}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

const dialog = () => screen.getByRole('dialog', { name: '공유 설정' });
const radio = (name: RegExp) => within(dialog()).getByRole('radio', { name });
const change = () => within(dialog()).getByRole('button', { name: '바꾸기' });
const answered = (visibility: Visibility) => () =>
  Response.json({
    visibility,
    publishedAt: visibility === 'public' ? '2026-11-30T01:00:00Z' : null,
  });

describe('ShareDialog', () => {
  it('opens at the range now, and sends nothing for it', () => {
    const server = fakeServer({});
    render(<Opened start="link" />);

    expect(within(dialog()).getByRole('group', { name: '누가 볼 수 있나요' })).toBeTruthy();
    expect((radio(/^링크 공유/) as HTMLInputElement).checked).toBe(true);
    expect(document.activeElement).toBe(radio(/^링크 공유/));
    expect(within(dialog()).getByText('지금').closest('label')?.textContent).toContain('링크 공유');
    expect(isOff(change())).toBe(true);
    expect(change().getAttribute('aria-describedby')).toBeTruthy();
    expect(
      document.getElementById(change().getAttribute('aria-describedby') ?? '')?.textContent,
    ).toBe('지금 범위와 같습니다.');

    fireEvent.click(change());
    expect(server.requests()).toEqual([]);
  });

  it('changes the range only at 바꾸기, says so and moves "지금"', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({ [PATCH]: answered('public') });
    render(<Opened />);
    // The done line is there from the start, empty, so the words that come into it are heard.
    const doneLine = dialog().querySelector('.share-done');
    expect(doneLine?.getAttribute('role')).toBe('status');
    expect(doneLine?.textContent).toBe('');

    fireEvent.click(radio(/^전체 공개/));
    expect(server.requests()).toEqual([]);
    expect(isOff(change())).toBe(false);
    fireEvent.click(change());

    expect(await within(dialog()).findByText('전체 공개로 바꿨습니다.')).toBeTruthy();
    expect(dialog().querySelector('.share-done')).toBe(doneLine);
    expect(server.sent[0].body).toEqual({ visibility: 'public' });
    expect(server.sent[0].headers.get('X-XSRF-TOKEN')).toBe('token-1');
    expect(screen.getByTestId('now').textContent).toBe('public');
    expect(within(dialog()).getByText('지금').closest('label')?.textContent).toContain('전체 공개');
    expect(isOff(change())).toBe(true);
  });

  it('shows the link only while the tactic is shared, and copies it', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    fakeServer({});
    render(<Opened start="link" />);

    const box = within(dialog()).getByRole('textbox', { name: '링크' }) as HTMLInputElement;
    expect(box.readOnly).toBe(true);
    expect(box.value).toBe(`${window.location.origin}/tactics/T1`);
    const icon = within(dialog()).getByRole('button', { name: '링크 복사' });
    // The copy icon (66.8), no word button.
    expect([icon.textContent, icon.title]).toEqual(['', '링크 복사']);
    fireEvent.click(icon);

    expect(await within(dialog()).findByText('링크를 복사했습니다.')).toBeTruthy();
    expect(icon.querySelector('.copy-check')).not.toBeNull();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/tactics/T1`);
  });

  it('chooses the address for the person when copying is blocked', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: () => Promise.reject(new Error('denied')) },
    });
    fakeServer({});
    render(<Opened start="public" />);

    fireEvent.click(within(dialog()).getByRole('button', { name: '링크 복사' }));
    expect(await within(dialog()).findByText('링크를 직접 복사해 주세요.')).toBeTruthy();
    const box = within(dialog()).getByRole('textbox', { name: '링크' }) as HTMLInputElement;
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, box.value.length]);
  });

  it('has no link for a private tactic', () => {
    fakeServer({});
    render(<Opened />);
    expect(within(dialog()).queryByRole('textbox', { name: '링크' })).toBeNull();
  });

  it('turns off the ranges the saved content may not have, with the reason', () => {
    const server = fakeServer({});
    render(<Opened content={UNTITLED} />);

    for (const [name, reason] of [
      [/^링크 공유/, '링크로 공유하려면 제목을 써서 저장하세요.'],
      [/^전체 공개/, '전체 공개하려면 제목을 써서 저장하세요.'],
    ] as const) {
      const off = radio(name);
      expect(off.getAttribute('aria-disabled')).toBe('true');
      const described = (off.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent);
      expect(described).toContain(reason);
      fireEvent.click(off);
      expect((off as HTMLInputElement).checked).toBe(false);
    }
    expect((radio(/^비공개/) as HTMLInputElement).checked).toBe(true);
    expect(radio(/^비공개/).getAttribute('aria-disabled')).toBeNull();
    expect(server.requests()).toEqual([]);
  });

  it('turns a row off with the reason the server gave', async () => {
    fakeServer({
      [PATCH]: () =>
        new Response(
          JSON.stringify({
            status: 400,
            detail: 'A fixed English text.',
            code: 'tacticRejected',
            errors: [{ reason: 'publishConditionUnmet', path: '/tactic/document/parties' }],
          }),
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    setCsrfCookie('token-1');
    render(<Opened />);

    fireEvent.click(radio(/^링크 공유/));
    fireEvent.click(change());

    const why = '링크로 공유하려면 학생을 한 명 이상 편성해 저장하세요.';
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(why);
    expect(radio(/^링크 공유/).getAttribute('aria-disabled')).toBe('true');
    expect(radio(/^전체 공개/).getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('now').textContent).toBe('private');
  });

  it.each([
    [problem(404, 'tacticNotFound'), '이 택틱을 더 볼 수 없습니다. 화면을 새로 고쳐 주세요.'],
    [problem(403, 'notAuthor'), '공개 범위를 바꾸지 못했습니다. 이 택틱을 수정할 수 없습니다.'],
    [
      new Response('oops', { status: 500 }),
      '공개 범위를 바꾸지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    ],
  ])('says why the change failed (%#)', async (response, text) => {
    setCsrfCookie('token-1');
    fakeServer({ [PATCH]: () => response });
    render(<Opened />);

    fireEvent.click(radio(/^전체 공개/));
    fireEvent.click(change());
    expect((await within(dialog()).findByRole('alert')).textContent).toBe(text);
    expect(screen.getByTestId('now').textContent).toBe('private');
  });

  it('ends the session on a 401', async () => {
    setCsrfCookie('token-1');
    const ended = vi.fn();
    fakeServer({ [PATCH]: () => problem(401, 'unauthenticated') });
    render(<Opened onSessionEnded={ended} />);

    fireEvent.click(radio(/^전체 공개/));
    fireEvent.click(change());
    const alert = await within(dialog()).findByRole('alert');
    // As the read row's login (5.10), with 로그인 in the line that opens the login popup.
    expect(alert.textContent).toBe(
      '로그인이 만료되었습니다. 다시 로그인하면 공개 범위를 바꿀 수 있습니다. 로그인',
    );
    const login = within(alert).getByRole('button', { name: '로그인' });
    expect(login.getAttribute('aria-haspopup')).toBe('dialog');
    expect(within(alert).queryByRole('link')).toBeNull();
    expect(ended).toHaveBeenCalledOnce();
  });

  it('says that the saved content goes public when there are edits not saved', () => {
    fakeServer({});
    render(<Opened unsaved />);
    expect(
      within(dialog()).getByText('저장하지 않은 편집 내용이 있습니다. 저장된 내용이 공개됩니다.'),
    ).toBeTruthy();
  });

  it('sends after the write on its way, and is off meanwhile', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({ [PATCH]: answered('link') });
    let finish = () => {};
    const write = new Promise<void>((resolve) => {
      finish = resolve;
    });
    render(<Opened beforeSend={() => write} />);

    fireEvent.click(radio(/^링크 공유/));
    fireEvent.click(change());
    await act(() => settle());
    expect(server.requests()).toEqual([]);
    expect(isOff(change())).toBe(true);

    await act(async () => {
      finish();
      await settle();
    });
    expect(server.requests()).toEqual([PATCH]);
    expect(screen.getByTestId('now').textContent).toBe('link');
  });

  it('closes at 닫기', () => {
    fakeServer({});
    render(<Opened />);
    // One family per footer (direction.md 5.2): 닫기 the small white, 바꾸기 the small yellow.
    expect(within(dialog()).getByRole('button', { name: '닫기' }).className).toBe(
      'ig-sub is-small',
    );
    expect(change().className).toBe('ig-final is-small');
    fireEvent.click(within(dialog()).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('lets one change out at a time', async () => {
    setCsrfCookie('token-1');
    const held = heldAnswer();
    const server = fakeServer({ [PATCH]: held.answer });
    render(<Opened />);

    fireEvent.click(radio(/^전체 공개/));
    fireEvent.click(change());
    fireEvent.click(change());
    await act(() => settle());
    expect(server.requests()).toEqual([PATCH]);
    await act(async () => {
      held.release(answered('public')());
      await settle();
    });
    expect(screen.getByTestId('now').textContent).toBe('public');
  });
});
