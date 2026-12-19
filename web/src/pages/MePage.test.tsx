import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Me, Student } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  notLoggedIn,
  openAt,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';

beforeEach(() => {
  openAt('/me');
  setCsrfCookie('me-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'clipboard');
  openAt('/');
});

/** Made-up students for the 당번 picker. */
function student(id: number, name: string): Student {
  return {
    aliases: [],
    id,
    name,
    attackType: 'explosion',
    defenseType: 'light',
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    imageUrl: null,
    exTags: [],
    hasUniqueItem: false,
  };
}

const STUDENTS = [student(9001, '시험학생구'), student(9002, '시험학생이')];

function serveMember(
  me: Me,
  patch?: (request: { body: unknown }) => Response | Promise<Response>,
  students: Student[] = STUDENTS,
) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(me),
    'PATCH /api/v1/me': patch ?? (() => Response.json(member({ displayName: '새이름' }))),
    'POST /logout': () => new Response(null, { status: 204 }),
    'GET /api/v1/me/passkeys': () => Response.json([]),
    'GET /api/v1/students': () => Response.json({ students }),
  });
}

/** The 명함 (direction.md 5.10b). */
function card(): HTMLElement {
  return screen.getByRole('region', { name: '명함' });
}

const toastText = () => document.querySelector('.toasts [role="status"]')?.textContent;

async function openCard() {
  render(<App />);
  await screen.findByRole('region', { name: '명함' });
  await act(() => settle());
}

function pencil(name: string): HTMLButtonElement {
  return within(card()).getByRole('button', { name }) as HTMLButtonElement;
}

function field(name: string): HTMLInputElement {
  return within(card()).getByRole('textbox', { name }) as HTMLInputElement;
}

const save = () => within(card()).getByRole('button', { name: /^저장/ }) as HTMLButtonElement;

/** The sidebar, whose foot holds the account row (direction.md 31.1). */
function accountPlace(): HTMLElement {
  return document.querySelector('.frame-side') as HTMLElement;
}

/** Home, where a logout on a member's page lands, with no notice (spec 7). */
async function landedHome() {
  await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
  expect(window.location.pathname).toBe('/');
  expect(screen.queryByText('로그인하면 볼 수 있는 페이지예요')).toBeNull();
}

describe('MePage', () => {
  it('shows the 명함: the name line, no role, the join date and 로그아웃 at the foot', async () => {
    serveMember(member());
    await openCard();

    expect(card().querySelector('.namecard-name')?.textContent).toBe('테스트선생 선생님');
    expect(card().textContent).not.toContain('역할');
    const foot = card().querySelector('.namecard-foot') as HTMLElement;
    // 01:00 UTC is 10:00 in Korea, the same day.
    expect(foot.textContent).toContain('2026년 11월 27일 가입');
    expect(within(foot).getByRole('button', { name: '로그아웃' }).className).toBe('quiet-action');
    // No 당번 yet: the empty tile and "당번 학생 선택".
    expect(card().querySelector('.namecard-face.is-empty')?.textContent).toBe('+');
    expect(pencil('당번 학생 선택')).toBeTruthy();
    expect(within(card()).getByRole('button', { name: '+ 친구 코드 입력' })).toBeTruthy();
    expect(within(card()).getByRole('button', { name: '+ 회원 코드 입력' })).toBeTruthy();
  });

  it('gives the join date as the date in Korea', async () => {
    // 15:30 UTC on the 26th is 00:30 on the 27th in Korea.
    serveMember(member({ joinedAt: '2026-11-26T15:30:00Z' }));
    await openCard();

    expect(card().textContent).toContain('2026년 11월 27일 가입');
  });

  it('draws 회원 탈퇴 as small text on the ground, and the admin gets the reason instead', async () => {
    serveMember(member());
    await openCard();
    const leave = within(screen.getByRole('main')).getByRole('button', { name: '회원 탈퇴' });
    expect(leave.classList).toContain('text-action-danger');
    expect(leave.closest('.surface')).toBeNull();
    expect(screen.queryByRole('heading', { name: '계정' })).toBeNull();
    cleanup();

    serveMember(member({ role: 'admin' }));
    await openCard();
    expect(screen.queryByRole('button', { name: '회원 탈퇴' })).toBeNull();
    expect(screen.getByText('관리자 계정은 탈퇴할 수 없습니다.')).toBeTruthy();
  });

  it('renames in place with the CSRF token, and gives the focus back to the ✎', async () => {
    const server = serveMember(member());
    await openCard();

    fireEvent.click(pencil('닉네임 수정'));
    await act(() => settle());
    const name = field('닉네임');
    expect(document.activeElement).toBe(name);
    expect([name.selectionStart, name.selectionEnd]).toEqual([0, 5]);
    const hint = document.getElementById(name.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe(
      '화면에는 "이름 선생님"으로 보입니다. 앞뒤 공백을 뺀 1~16자입니다. (5/16자)',
    );

    fireEvent.change(name, { target: { value: '  새이름 ' } });
    fireEvent.click(save());
    await act(() => settle());

    expect(within(card()).getByRole('status').textContent).toBe('닉네임을 수정했습니다.');
    expect(card().querySelector('.namecard-name')?.textContent).toBe('새이름 선생님');
    expect(document.activeElement).toBe(pencil('닉네임 수정'));
    // The account place shows the new name at once.
    expect(within(accountPlace()).getByText('새이름 선생님')).toBeTruthy();

    const patch = server.sent.find((request) => request.method === 'PATCH');
    expect(patch?.url).toBe('/api/v1/me');
    expect(patch?.body).toEqual({ displayName: '  새이름 ' });
    expect(patch?.headers.get('X-XSRF-TOKEN')).toBe('me-token');
  });

  it('sends once while the answer is out, never off (direction.md 51.4)', async () => {
    const held = heldAnswer();
    const server = serveMember(member(), held.answer);
    await openCard();
    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.change(field('닉네임'), { target: { value: '새이름' } });

    const send = save();
    expect(isOff(send)).toBe(false);
    fireEvent.click(send);
    expect(send.textContent).toBe('저장하는 중');
    expect(send.disabled).toBe(false);
    expect(field('닉네임').readOnly).toBe(true);
    fireEvent.click(send);
    fireEvent.submit(send.closest('form') as HTMLFormElement);
    expect(server.requests().filter((request) => request === 'PATCH /api/v1/me')).toHaveLength(1);

    await act(async () => held.release(Response.json(member({ displayName: '새이름' }))));
    expect(within(card()).getByRole('status').textContent).toBe('닉네임을 수정했습니다.');
  });

  it('sends nothing for an empty name or one too long, and keeps the field with the reason', async () => {
    const server = serveMember(member());
    await openCard();
    fireEvent.click(pencil('닉네임 수정'));

    for (const value of ['', '가'.repeat(17)]) {
      fireEvent.change(field('닉네임'), { target: { value } });
      fireEvent.click(save());
      await act(() => settle());
      const reason = within(card()).getByRole('alert');
      expect(reason.textContent).toBe('앞뒤 공백을 뺀 1~16자로 입력해 주세요.');
      expect(field('닉네임').getAttribute('aria-describedby')).toContain(reason.id);
      expect(document.activeElement).toBe(field('닉네임'));
    }
    expect(server.requests()).not.toContain('PATCH /api/v1/me');

    // The same name closes the field without a request.
    fireEvent.change(field('닉네임'), { target: { value: ' 테스트선생 ' } });
    fireEvent.click(save());
    await act(() => settle());
    expect(within(card()).queryByRole('textbox')).toBeNull();
    expect(server.requests()).not.toContain('PATCH /api/v1/me');

    // 16 Hangul syllables as 32 jamo (NFD): the server counts them after NFC.
    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.change(field('닉네임'), { target: { value: '가'.normalize('NFD').repeat(16) } });
    fireEvent.click(save());
    expect(server.requests()).toContain('PATCH /api/v1/me');
  });

  it('cancels with 취소 and Escape, the focus back on the ✎', async () => {
    serveMember(member());
    await openCard();

    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.click(within(card()).getByRole('button', { name: '취소' }));
    await act(() => settle());
    expect(within(card()).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(pencil('닉네임 수정'));

    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.keyDown(field('닉네임'), { key: 'Escape' });
    await act(() => settle());
    expect(within(card()).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(pencil('닉네임 수정'));
  });

  it("shows the server's reason when the name is refused, and keeps the old one", async () => {
    serveMember(member(), () => problem(400, 'invalidDisplayName'));
    await openCard();
    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.change(field('닉네임'), { target: { value: 'admin' } });
    fireEvent.click(save());
    await act(() => settle());

    expect(within(card()).getByRole('alert').textContent).toMatch(/쓸 수 없는 닉네임입니다/);
    expect(field('닉네임').value).toBe('admin');
    expect(within(accountPlace()).getByText('테스트선생 선생님')).toBeTruthy();
  });

  it('goes home with the login notice when the session ended meanwhile', async () => {
    serveMember(member(), notLoggedIn);
    await openCard();
    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.change(field('닉네임'), { target: { value: '새이름' } });
    fireEvent.click(save());

    // As a guest who opened the page (spec 7): home, with the notice and 로그인 opening the popup.
    const main = screen.getByRole('main');
    expect((await within(main).findByRole('status')).textContent).toBe(
      '로그인하면 볼 수 있는 페이지예요',
    );
    expect(within(main).getByRole('button', { name: '로그인' }).getAttribute('aria-haspopup')).toBe(
      'dialog',
    );
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('logs out from the foot', async () => {
    const server = serveMember(member());
    await openCard();

    fireEvent.click(within(card()).getByRole('button', { name: '로그아웃' }));

    await landedHome();
    // Logging out is no surprise: no alert.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(server.requests()).toContain('POST /logout');
  });

  it('stays logged out when a rename answers after the logout', async () => {
    const held = heldAnswer();
    serveMember(member(), held.answer);
    await openCard();
    fireEvent.click(pencil('닉네임 수정'));
    fireEvent.change(field('닉네임'), { target: { value: '새이름' } });
    fireEvent.click(save());
    fireEvent.click(within(card()).getByRole('button', { name: '로그아웃' }));
    await landedHome();

    await act(async () => {
      held.release(Response.json(member({ displayName: '새이름' })));
      await settle();
    });

    expect(window.location.pathname).toBe('/');
    expect(within(accountPlace()).getByRole('button', { name: '로그인' })).toBeTruthy();
    expect(within(accountPlace()).queryByText('새이름 선생님')).toBeNull();
  });

  it('lets a name from before the 16-letter rule wrap, never cut', async () => {
    serveMember(member({ displayName: '가'.repeat(30) }));
    await openCard();

    expect(card().querySelector('.namecard-name')?.classList).toContain('is-legacy');
  });
});

describe('the 명함 codes', () => {
  it('turns letters uppercase as typed, keeping the caret, and saves the code', async () => {
    const server = serveMember(member(), () => Response.json(member({ friendCode: 'ABCDEFGH' })));
    await openCard();
    fireEvent.click(within(card()).getByRole('button', { name: '+ 친구 코드 입력' }));
    const code = field('친구 코드');
    expect(code.getAttribute('autocapitalize')).toBe('characters');
    expect(code.getAttribute('spellcheck')).toBe('false');
    expect(code.getAttribute('autocomplete')).toBe('off');

    // As a browser types: the value and the caret first, then the input event.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      code,
      'abXdefgh',
    );
    code.setSelectionRange(2, 3);
    fireEvent.input(code);
    expect(code.value).toBe('ABXDEFGH');
    expect([code.selectionStart, code.selectionEnd]).toEqual([2, 3]);

    fireEvent.click(save());
    await act(() => settle());
    expect(server.sent.find((request) => request.method === 'PATCH')?.body).toEqual({
      friendCode: 'ABXDEFGH',
    });
    expect(card().querySelector('.done')?.textContent).toBe('친구 코드를 수정했습니다.');
    expect(card().querySelector('.namecard-code-text')?.textContent).toBe('ABCDEFGH');
    expect(pencil('친구 코드 수정')).toBeTruthy();
  });

  it('leaves the value alone while an IME composes, and turns it at the end', async () => {
    serveMember(member());
    await openCard();
    fireEvent.click(within(card()).getByRole('button', { name: '+ 회원 코드 입력' }));
    const code = field('회원 코드');

    fireEvent.compositionStart(code);
    fireEvent.change(code, { target: { value: 'ab' } });
    expect(code.value).toBe('ab');
    fireEvent.compositionEnd(code);
    expect(code.value).toBe('AB');
  });

  it('refuses a code off its rule without a request, and clears one saved empty', async () => {
    const server = serveMember(member({ friendCode: 'ABCDEFG' }), () =>
      Response.json(member({ friendCode: null })),
    );
    await openCard();
    fireEvent.click(pencil('친구 코드 수정'));

    // A stored code of an older rule shows as it is; a new save needs exactly eight letters.
    for (const value of ['AB1', 'ABCDEFG', 'ABCDEFGHI']) {
      fireEvent.change(field('친구 코드'), { target: { value } });
      fireEvent.click(save());
      await act(() => settle());
      expect(within(card()).getByRole('alert').textContent).toBe(
        '친구 코드는 영문 대문자 8자입니다.',
      );
    }
    expect(server.requests()).not.toContain('PATCH /api/v1/me');

    fireEvent.change(field('친구 코드'), { target: { value: '  ' } });
    fireEvent.click(save());
    await act(() => settle());
    expect(server.sent.find((request) => request.method === 'PATCH')?.body).toEqual({
      friendCode: '',
    });
    expect(within(card()).getByRole('status').textContent).toBe('친구 코드를 삭제했습니다.');
    expect(within(card()).getByRole('button', { name: '+ 친구 코드 입력' })).toBeTruthy();
  });

  it('takes a 회원 코드 of exactly 13 capitals and digits', async () => {
    const server = serveMember(member(), () =>
      Response.json(member({ memberCode: 'A1B2C3D4E5F6G' })),
    );
    await openCard();
    fireEvent.click(within(card()).getByRole('button', { name: '+ 회원 코드 입력' }));

    for (const value of ['A1B2C3D4E5F6', 'A1B2C3D4E5F6GH']) {
      fireEvent.change(field('회원 코드'), { target: { value } });
      fireEvent.click(save());
      await act(() => settle());
      expect(within(card()).getByRole('alert').textContent).toBe(
        '회원 코드는 영문 대문자와 숫자 13자입니다.',
      );
    }
    expect(server.requests()).not.toContain('PATCH /api/v1/me');

    fireEvent.change(field('회원 코드'), { target: { value: 'a1b2 c3d4 e5f6 g' } });
    fireEvent.click(save());
    await act(() => settle());
    expect(server.sent.find((request) => request.method === 'PATCH')?.body).toEqual({
      memberCode: 'A1B2C3D4E5F6G',
    });
  });

  it('copies a code with its copy icon, and says how when the clipboard is refused', async () => {
    serveMember(member({ memberCode: 'AB12CD34EF' }));
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await openCard();

    const copy = within(card()).getByRole('button', { name: '회원 코드 복사' });
    expect(copy.className).toBe('copy-icon');
    fireEvent.click(copy);
    await act(() => settle());
    expect(writeText).toHaveBeenCalledWith('AB12CD34EF');
    expect(toastText()).toBe('회원 코드를 복사했습니다.');

    writeText.mockImplementation(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    fireEvent.click(copy);
    await act(() => settle());
    expect(toastText()).toBe('복사하지 못했습니다. 길게 눌러 복사해 주세요.');
    expect(window.getSelection()?.toString()).toBe('AB12CD34EF');
  });
});

describe('the 대표 대사', () => {
  it("names the 당번 under the official line only, never under the member's own", async () => {
    serveMember(
      member({
        dutyStudentId: 9002,
        namecardLineMode: 'official',
        officialLine: '시험 대사 하나.\n둘.',
        cardLine: '시험 대사 하나.\n둘.',
      }),
    );
    await openCard();
    const quote = card().querySelector('.namecard-quote') as HTMLElement;
    expect(quote.querySelector('p')?.textContent).toBe('“시험 대사 하나.\n둘.”');
    expect(quote.querySelector('figcaption')?.textContent).toBe('시험학생이');
    cleanup();

    serveMember(
      member({ dutyStudentId: 9002, namecardLineMode: 'custom', cardLine: '내가 쓴 말' }),
    );
    await openCard();
    const own = card().querySelector('.namecard-quote') as HTMLElement;
    expect(own.querySelector('p')?.textContent).toBe('“내가 쓴 말”');
    expect(own.querySelector('figcaption')).toBeNull();
    cleanup();

    // Official mode for a 당번 with no recruit line: the server falls back to the member's own.
    serveMember(
      member({
        dutyStudentId: 9002,
        namecardLineMode: 'official',
        officialLine: null,
        namecardLine: '내가 쓴 말',
        cardLine: '내가 쓴 말',
      }),
    );
    await openCard();
    const fallback = card().querySelector('.namecard-quote') as HTMLElement;
    expect(fallback.querySelector('p')?.textContent).toBe('“내가 쓴 말”');
    expect(fallback.querySelector('figcaption')).toBeNull();
  });
});

describe('the 당번 학생', () => {
  it('keeps its button on when the list fails, says why, and loads it again on a press', async () => {
    let tries = 0;
    fakeServer({
      'GET /api/v1/me': () => Response.json(member({ dutyStudentId: 9002 })),
      'GET /api/v1/me/passkeys': () => Response.json([]),
      'GET /api/v1/students': () =>
        tries++ === 0 ? problem(500) : Response.json({ students: STUDENTS }),
    });
    await openCard();

    const change = pencil('변경');
    expect(isOff(change)).toBe(false);
    const reason = within(card()).getByRole('alert');
    expect(reason.textContent).toBe(
      '학생 목록을 불러오지 못했습니다. 다시 누르면 다시 불러옵니다.',
    );
    expect(change.getAttribute('aria-describedby')).toBe(reason.id);

    fireEvent.click(change);
    await act(() => settle());
    expect(tries).toBe(2);
    expect(screen.getByRole('dialog', { name: '당번 학생 선택' })).toBeTruthy();
    expect(card().querySelector('.namecard-duty-name')?.textContent).toBe('시험학생이');
    expect(within(card()).queryByRole('alert')).toBeNull();
  });

  it('picks one in the single-pick picker and saves it at once', async () => {
    const server = serveMember(member(), () => Response.json(member({ dutyStudentId: 9002 })));
    await openCard();

    fireEvent.click(pencil('당번 학생 선택'));
    const picker = screen.getByRole('dialog', { name: '당번 학생 선택' });
    fireEvent.change(within(picker).getByRole('combobox', { name: '이름으로 찾기' }), {
      target: { value: '시험학생이' },
    });
    fireEvent.click(within(picker).getByRole('option', { name: '시험학생이' }));
    await act(() => settle());

    expect(server.sent.find((request) => request.method === 'PATCH')?.body).toEqual({
      dutyStudentId: 9002,
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card().querySelector('.namecard-duty-name')?.textContent).toBe('시험학생이');
    expect(pencil('변경')).toBeTruthy();
  });
});

describe('the 명함 꾸미기 dialog', () => {
  async function openDialog() {
    fireEvent.click(pencil('명함 꾸미기'));
    return screen.getByRole('dialog', { name: '명함 꾸미기' });
  }

  const patchBody = (server: ReturnType<typeof serveMember>) =>
    server.sent.find((request) => request.method === 'PATCH')?.body;

  it('opens from the pill on the band, and the focus comes back to it', async () => {
    serveMember(member());
    await openCard();

    const pill = pencil('명함 꾸미기');
    const dialog = await openDialog();
    expect(within(dialog).getByRole('radiogroup', { name: '배경' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(pill);
  });

  it('saves a picked background, closes, and says so on the card', async () => {
    const server = serveMember(member(), () =>
      Response.json(member({ namecardBackground: 'sunset' })),
    );
    await openCard();
    expect(card().querySelector('.namecard-band')?.className).toBe('namecard-band is-sky');

    const dialog = await openDialog();
    expect(
      (within(dialog).getByRole('radio', { name: '맑은 하늘' }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole('radio', { name: '노을' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
    await act(() => settle());

    expect(patchBody(server)).toEqual({ namecardBackground: 'sunset' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(card().querySelector('.namecard-band')?.className).toBe('namecard-band is-sunset');
    expect(within(card()).getByRole('status').textContent).toBe('명함을 꾸몄습니다.');
    expect(document.activeElement).toBe(pencil('명함 꾸미기'));
  });

  it('closes without a request when nothing changed', async () => {
    const server = serveMember(member());
    await openCard();

    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
    await act(() => settle());

    expect(server.requests()).not.toContain('PATCH /api/v1/me');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('offers 당번 학생 only with a 당번', async () => {
    serveMember(member());
    await openCard();
    let dialog = await openDialog();
    expect(within(dialog).queryByRole('radio', { name: '당번 학생' })).toBeNull();
    expect(within(dialog).getAllByRole('radio', { name: /하늘|노을|삼각|명판/ })).toHaveLength(5);
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    cleanup();

    serveMember(member({ dutyStudentId: 9001 }));
    await openCard();
    dialog = await openDialog();
    expect(within(dialog).getByRole('radio', { name: '당번 학생' })).toBeTruthy();
  });

  it('draws the 당번 picture on its swatch, and says why it looks like the sky without one', async () => {
    serveMember(member({ dutyStudentId: 9001 }));
    await openCard();
    let dialog = await openDialog();
    const plain = within(dialog).getByRole('radio', { name: '당번 학생' });
    // Still a choice, tied to the reason.
    expect((plain as HTMLInputElement).disabled).toBe(false);
    const reason = within(dialog).getByText('당번 학생 그림이 아직 없어 맑은 하늘로 보입니다.');
    expect(plain.getAttribute('aria-describedby')).toBe(reason.id);
    expect(plain.closest('label')?.querySelector('.namecard-sample')?.className).toBe(
      'namecard-sample is-sky',
    );
    cleanup();

    serveMember(member({ dutyStudentId: 9001, dutyCollectionUrl: '/test/9001.png' }));
    await openCard();
    dialog = await openDialog();
    const pictured = within(dialog).getByRole('radio', { name: '당번 학생' });
    expect(pictured.getAttribute('aria-describedby')).toBeNull();
    expect(
      within(dialog).queryByText('당번 학생 그림이 아직 없어 맑은 하늘로 보입니다.'),
    ).toBeNull();
    expect(pictured.closest('label')?.querySelector('img')?.getAttribute('src')).toBe(
      '/test/9001.png',
    );
  });

  it('draws the 당번 student band with the picture, and the sky without one', async () => {
    serveMember(
      member({
        dutyStudentId: 9001,
        namecardBackground: 'student',
        dutyCollectionUrl: '/test/9001.png',
      }),
    );
    await openCard();
    const band = card().querySelector('.namecard-band') as HTMLElement;
    expect(band.className).toBe('namecard-band is-student');
    expect(band.querySelector('img')?.getAttribute('src')).toBe('/test/9001.png');
    cleanup();

    // No upper-body picture for the student: the sky.
    serveMember(member({ dutyStudentId: 9001, namecardBackground: 'student' }));
    await openCard();
    expect(card().querySelector('.namecard-band')?.className).toBe('namecard-band is-sky');
    expect(card().querySelector('.namecard-band img')).toBeNull();
  });

  it('falls back to the sky when the picture fails to load', async () => {
    serveMember(
      member({
        dutyStudentId: 9001,
        namecardBackground: 'student',
        dutyCollectionUrl: '/test/9001.png',
      }),
    );
    await openCard();

    fireEvent.error(card().querySelector('.namecard-band img') as HTMLElement);
    expect(card().querySelector('.namecard-band')?.className).toBe('namecard-band is-sky');
  });

  it('follows the background of the member', async () => {
    for (const name of ['sunset', 'night', 'triangles', 'plate'] as const) {
      serveMember(member({ namecardBackground: name }));
      await openCard();
      expect(card().querySelector('.namecard-band')?.className).toBe(`namecard-band is-${name}`);
      cleanup();
    }
  });

  it('saves the line mode', async () => {
    const server = serveMember(member(), () =>
      Response.json(member({ namecardLineMode: 'hidden' })),
    );
    await openCard();

    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('radio', { name: '표시 안 함' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
    await act(() => settle());

    expect(patchBody(server)).toEqual({ namecardLineMode: 'hidden' });
  });

  it('says why the official line cannot show: no 당번, then a 당번 without a line', async () => {
    serveMember(member());
    await openCard();
    let dialog = await openDialog();
    expect(within(dialog).getByText('당번 학생을 선택하면 공식 대사가 보입니다.')).toBeTruthy();
    cleanup();

    serveMember(member({ dutyStudentId: 9001 }));
    await openCard();
    dialog = await openDialog();
    expect(within(dialog).getByText('이 학생은 공식 대사가 없습니다.')).toBeTruthy();
    cleanup();

    serveMember(member({ dutyStudentId: 9001, officialLine: '시험용 대사' }));
    await openCard();
    dialog = await openDialog();
    expect(within(dialog).queryByText(/공식 대사가 없습니다|선택하면/)).toBeNull();
  });

  it('writes an own line with its count, and saves mode and line together', async () => {
    const server = serveMember(member(), () =>
      Response.json(
        member({
          namecardLineMode: 'custom',
          namecardLine: '내 시험 대사',
          cardLine: '내 시험 대사',
        }),
      ),
    );
    await openCard();

    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('radio', { name: '직접 쓰기' }));
    const input = within(dialog).getByRole('textbox') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '내 시험 대사' } });
    expect(within(dialog).getByText('명함에 따옴표로 보입니다. (7/40자)')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
    await act(() => settle());

    expect(patchBody(server)).toEqual({ namecardLineMode: 'custom', namecardLine: '내 시험 대사' });
    expect(card().querySelector('.namecard-quote p')?.textContent).toBe('“내 시험 대사”');
    expect(card().querySelector('.namecard-quote figcaption')).toBeNull();
  });

  it('keeps the dialog without a request for an empty line or one of 41', async () => {
    const server = serveMember(member());
    await openCard();

    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('radio', { name: '직접 쓰기' }));
    const input = within(dialog).getByRole('textbox') as HTMLInputElement;
    const save = within(dialog).getByRole('button', { name: '저장' });
    expect(isOff(save)).toBe(false);

    fireEvent.click(save);
    expect(within(dialog).getByRole('alert').textContent).toBe(
      '앞뒤 공백을 뺀 1~40자로 입력해 주세요.',
    );
    expect(input.getAttribute('aria-describedby')).toContain(within(dialog).getByRole('alert').id);
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '가'.repeat(41) } });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).getByText('명함에 따옴표로 보입니다. (41/40자)')).toBeTruthy();
    fireEvent.click(save);
    expect(within(dialog).getByRole('alert')).toBeTruthy();

    expect(server.requests()).not.toContain('PATCH /api/v1/me');
    expect(screen.getByRole('dialog', { name: '명함 꾸미기' })).toBeTruthy();
  });

  it("keeps the dialog with the server's reason, and says it is saving meanwhile", async () => {
    const held = heldAnswer();
    serveMember(member(), held.answer);
    await openCard();

    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('radio', { name: '밤하늘' }));
    fireEvent.click(within(dialog).getByRole('button', { name: '저장' }));
    expect(within(dialog).getByRole('button', { name: '저장하는 중' })).toBeTruthy();

    held.release(problem(400, 'invalidNamecardLine'));
    await act(() => settle());
    expect(screen.getByRole('dialog', { name: '명함 꾸미기' })).toBeTruthy();
    expect(within(dialog).getByRole('alert').textContent).toContain('저장하지 못했습니다.');
    expect(within(dialog).getByRole('button', { name: '저장' })).toBeTruthy();
  });
});

describe('MePage for a visitor', () => {
  it('asks a visitor to log in (401)', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    render(<App />);

    // A member's page sends a guest home with the notice (spec 7, 2026-12-04).
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('says so when the server could not say who it is, and not that nobody is logged in', async () => {
    fakeServer({ 'GET /api/v1/me': () => problem(500) });
    render(<App />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(
      '내 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(screen.queryByText(/로그인하지 않았습니다/)).toBeNull();
  });

  it('says it is loading until the server answers', () => {
    fakeServer({ 'GET /api/v1/me': () => new Promise<Response>(() => {}) });
    render(<App />);

    expect(screen.getByText('불러오는 중입니다.').getAttribute('role')).toBe('status');
  });
});
