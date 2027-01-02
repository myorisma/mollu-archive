import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { doneToast } from '../testing/toasts';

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
  routes: Parameters<typeof fakeServer>[0] = {},
) {
  return fakeServer({
    ...routes,
    'GET /api/v1/me': () => Response.json(me),
    'PATCH /api/v1/me': patch ?? (() => Response.json(member({ displayName: '새이름' }))),
    'POST /logout': () => new Response(null, { status: 204 }),
    'GET /api/v1/me/passkeys': () => Response.json([]),
    'GET /api/v1/students': () => Response.json({ students }),
  });
}

/** The 명함 (direction.md 5.10b, 97.2). */
function card(): HTMLElement {
  return screen.getByRole('region', { name: '명함' });
}

/** 기본 정보: 닉네임 and the two codes (direction.md 97.2). */
function basic(): HTMLElement {
  return screen.getByRole('region', { name: '기본 정보' });
}

/** The 계정 row: the join date, 로그아웃 and 회원 탈퇴 (direction.md 97.2). */
function accountRow(): HTMLElement {
  return document.querySelector('.me-account') as HTMLElement;
}

async function openCard() {
  render(<App />);
  await screen.findByRole('region', { name: '명함' });
  await act(() => settle());
}

function pencil(name: string): HTMLButtonElement {
  return within(card()).getByRole('button', { name }) as HTMLButtonElement;
}

function field(name: string): HTMLInputElement {
  return within(basic()).getByRole('textbox', { name }) as HTMLInputElement;
}

const save = () => within(basic()).getByRole('button', { name: /^저장/ }) as HTMLButtonElement;

/** The texts a field names as its description, in order. */
function described(input: HTMLElement): string[] {
  return (input.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? '');
}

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

describe('MePage, the A form (direction.md 97.2)', () => {
  it('is one card: the 명함 and 기본 정보 together, then 인증 및 보안, then the 계정 row', async () => {
    serveMember(member());
    await openCard();

    const one = document.querySelector('.me-card') as HTMLElement;
    expect(one).not.toBeNull();
    // The 명함 and 기본 정보 share a wrapper: one card under 80rem, two cells from 80rem.
    const pair = one.querySelector(':scope > .me-namecard') as HTMLElement;
    expect([...pair.children]).toEqual([card(), basic()]);
    const security = screen.getByRole('region', { name: '인증 및 보안' });
    expect([...one.children]).toEqual([pair, security, accountRow()]);
    // 기본 정보 in this order, each an always-open field.
    expect(
      within(basic())
        .getAllByRole('textbox')
        .map((input) => (input as HTMLInputElement).labels?.[0]?.textContent),
    ).toEqual(['닉네임', '친구 코드', '회원 코드']);
    expect(basic().querySelectorAll('.ig-field')).toHaveLength(3);
    // The settings carry no card frame of their own inside the one card.
    expect(basic().closest('.surface')).toBeNull();
  });

  it('shows the 명함: the name with no ✎, no role, and 명함 꾸미기 on the band', async () => {
    serveMember(member());
    await openCard();

    expect(card().querySelector('.namecard-name')?.textContent).toBe('테스트선생 선생님');
    expect(within(card()).queryByRole('button', { name: '닉네임 수정' })).toBeNull();
    expect(card().textContent).not.toContain('역할');
    expect(card().querySelector('.namecard-cover .namecard-decorate')).not.toBeNull();
    // The join date and 로그아웃 left the 명함 for the 계정 row.
    expect(card().querySelector('.namecard-foot')).toBeNull();
    // No 당번 yet: the empty tile and "당번 학생 선택".
    expect(card().querySelector('.namecard-face.is-empty')?.textContent).toBe('+');
    expect(pencil('당번 학생 선택')).toBeTruthy();
  });

  it('opens 기본 정보 as fields: the name filled, the empty codes with their format', async () => {
    serveMember(member());
    await openCard();

    expect(field('닉네임').value).toBe('테스트선생');
    // At rest the short line of the mocks, no count and no keys.
    expect(described(field('닉네임'))).toEqual(['화면에는 "이름 선생님"으로 보입니다. 1~16자']);
    expect(field('친구 코드').placeholder).toBe('영문 8자');
    expect(field('회원 코드').placeholder).toBe('영문·숫자 13자');
    expect(within(basic()).queryByRole('button', { name: '저장' })).toBeNull();
  });

  it('puts the join date, 로그아웃 and 회원 탈퇴 in the 계정 row', async () => {
    serveMember(member());
    await openCard();

    const row = accountRow();
    // 01:00 UTC is 10:00 in Korea, the same day.
    expect(row.textContent).toContain('2026년 11월 27일 가입');
    expect(within(row).getByRole('button', { name: '로그아웃' }).className).toBe(
      'quiet-action me-logout',
    );
    const leave = within(row).getByRole('button', { name: '회원 탈퇴' });
    expect(leave.classList).toContain('text-action-danger');
    // 회원 탈퇴 last, at the row's far end.
    expect(row.lastElementChild?.contains(leave)).toBe(true);
    expect(screen.queryByRole('heading', { name: '계정' })).toBeNull();
  });

  it('gives the join date as the date in Korea', async () => {
    // 15:30 UTC on the 26th is 00:30 on the 27th in Korea.
    serveMember(member({ joinedAt: '2026-11-26T15:30:00Z' }));
    await openCard();

    expect(accountRow().textContent).toContain('2026년 11월 27일 가입');
  });

  it('gives the admin the reason in place of 회원 탈퇴, in the 계정 row', async () => {
    serveMember(member({ role: 'admin' }));
    await openCard();
    expect(screen.queryByRole('button', { name: '회원 탈퇴' })).toBeNull();
    expect(within(accountRow()).getByText('관리자 계정은 탈퇴할 수 없습니다.')).toBeTruthy();
  });

  it('renames from its field with the CSRF token, the focus staying in the field', async () => {
    const server = serveMember(member());
    await openCard();

    const name = field('닉네임');
    fireEvent.change(name, { target: { value: '  새이름 ' } });
    expect(save()).toBeTruthy();
    fireEvent.click(save());
    await act(() => settle());

    expect(doneToast()).toBe('닉네임을 수정했습니다.');
    expect(card().querySelector('.namecard-name')?.textContent).toBe('새이름 선생님');
    expect(field('닉네임').value).toBe('새이름');
    expect(document.activeElement).toBe(field('닉네임'));
    expect(within(basic()).queryByRole('button', { name: '저장' })).toBeNull();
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
    fireEvent.change(field('닉네임'), { target: { value: '새이름' } });

    const send = save();
    expect(isOff(send)).toBe(false);
    fireEvent.click(send);
    // The status on the line under the field, so the button keeps its width (a 13-letter code at
    // 320 stays whole); 저장 stays where it was.
    expect(send.textContent).toBe('저장');
    expect(described(field('닉네임')).at(-1)).toBe('저장하는 중');
    expect(send.disabled).toBe(false);
    expect(field('닉네임').readOnly).toBe(true);
    fireEvent.click(send);
    fireEvent.submit(send.closest('form') as HTMLFormElement);
    expect(server.requests().filter((request) => request === 'PATCH /api/v1/me')).toHaveLength(1);

    await act(async () => held.release(Response.json(member({ displayName: '새이름' }))));
    expect(doneToast()).toBe('닉네임을 수정했습니다.');
  });

  it.each([
    ['saved', () => Response.json(member({ displayName: '새이름' }))],
    ['refused', () => problem(400, 'invalidDisplayName')],
  ] as const)(
    'leaves the focus in another field when a late answer comes: %s',
    async (_, answer) => {
      const held = heldAnswer();
      serveMember(member(), held.answer);
      await openCard();
      fireEvent.change(field('닉네임'), { target: { value: '새이름' } });
      save().focus();
      fireEvent.click(save());

      // Meanwhile the person moved on to 친구 코드 and types there.
      field('친구 코드').focus();
      fireEvent.change(field('친구 코드'), { target: { value: 'ABC' } });
      await act(async () => held.release(answer()));
      await act(() => settle());

      expect(document.activeElement).toBe(field('친구 코드'));
    },
  );

  it('sends nothing for an empty name or one too long, and keeps the field with the reason', async () => {
    const server = serveMember(member());
    await openCard();

    for (const value of ['', '가'.repeat(17)]) {
      fireEvent.change(field('닉네임'), { target: { value } });
      fireEvent.click(save());
      await act(() => settle());
      const reason = within(basic()).getByRole('alert');
      expect(reason.textContent).toBe('앞뒤 공백을 뺀 1~16자로 입력해 주세요.');
      expect(field('닉네임').getAttribute('aria-describedby')).toContain(reason.id);
      expect(document.activeElement).toBe(field('닉네임'));
    }
    expect(server.requests()).not.toContain('PATCH /api/v1/me');

    // The same name puts the saved one back without a request; 저장 goes, the focus stays in the
    // field (a browser focuses the pressed button, so it would fall to the body with it).
    fireEvent.change(field('닉네임'), { target: { value: ' 테스트선생 ' } });
    save().focus();
    fireEvent.click(save());
    await act(() => settle());
    expect(field('닉네임').value).toBe('테스트선생');
    expect(document.activeElement).toBe(field('닉네임'));
    expect(within(basic()).queryByRole('button', { name: '저장' })).toBeNull();
    expect(server.requests()).not.toContain('PATCH /api/v1/me');

    // 16 Hangul syllables as 32 jamo (NFD): the server counts them after NFC.
    fireEvent.change(field('닉네임'), { target: { value: '가'.normalize('NFD').repeat(16) } });
    fireEvent.click(save());
    expect(server.requests()).toContain('PATCH /api/v1/me');
  });

  it('puts the saved name back with Escape', async () => {
    serveMember(member());
    await openCard();

    fireEvent.change(field('닉네임'), { target: { value: '다른이름' } });
    // While changed: the count and the keys, not the rest line.
    expect(described(field('닉네임'))).toEqual(['4/16자', 'Enter로 저장 · Esc로 취소']);
    fireEvent.keyDown(field('닉네임'), { key: 'Escape' });
    expect(field('닉네임').value).toBe('테스트선생');
    expect(described(field('닉네임'))).toEqual(['화면에는 "이름 선생님"으로 보입니다. 1~16자']);
    expect(within(basic()).queryByRole('button', { name: '저장' })).toBeNull();
  });

  it("shows the server's reason when the name is refused, and keeps the old one", async () => {
    serveMember(member(), () => problem(400, 'invalidDisplayName'));
    await openCard();
    fireEvent.change(field('닉네임'), { target: { value: 'admin' } });
    fireEvent.click(save());
    await act(() => settle());

    expect(within(basic()).getByRole('alert').textContent).toMatch(/쓸 수 없는 닉네임입니다/);
    expect(field('닉네임').value).toBe('admin');
    expect(within(accountPlace()).getByText('테스트선생 선생님')).toBeTruthy();
  });

  it('goes home with the login notice when the session ended meanwhile', async () => {
    serveMember(member(), notLoggedIn);
    await openCard();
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

  it('logs out from the 계정 row', async () => {
    const server = serveMember(member());
    await openCard();

    fireEvent.click(within(accountRow()).getByRole('button', { name: '로그아웃' }));

    await landedHome();
    // Logging out is no surprise: no alert.
    expect(screen.queryByRole('alert')).toBeNull();
    expect(server.requests()).toContain('POST /logout');
  });

  it('stays logged out when a rename answers after the logout', async () => {
    const held = heldAnswer();
    serveMember(member(), held.answer);
    await openCard();
    fireEvent.change(field('닉네임'), { target: { value: '새이름' } });
    fireEvent.click(save());
    fireEvent.click(within(accountRow()).getByRole('button', { name: '로그아웃' }));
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

describe('the codes in 기본 정보', () => {
  it('turns letters uppercase as typed, keeping the caret, and saves the code', async () => {
    const server = serveMember(member(), undefined, STUDENTS, {
      'PUT /api/v1/me/game-profiles/kr': () =>
        Response.json(member({ gameProfiles: [{ server: 'kr', friendCode: 'ABCDEFGH' }] })),
    });
    await openCard();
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
    // The 한국 game profile's code (plan 2026-12-22 14), one field.
    expect(server.sent.find((request) => request.method === 'PUT')?.body).toEqual({
      friendCode: 'ABXDEFGH',
    });
    expect(doneToast()).toBe('친구 코드를 수정했습니다.');
    // Saved: the field shows the stored code, and the copy icon takes 저장's place.
    expect(field('친구 코드').value).toBe('ABCDEFGH');
    expect(document.activeElement).toBe(field('친구 코드'));
    expect(within(basic()).getByRole('button', { name: '친구 코드 복사' })).toBeTruthy();
  });

  it('shows 저장 and the keys once the value differs, and Escape puts the saved value back', async () => {
    const server = serveMember(member({ memberCode: 'A1B2C3D4E5F6G' }));
    await openCard();

    // Empty: typing shows 저장 inside the field and the hint; Escape empties it again.
    const friend = field('친구 코드');
    fireEvent.change(friend, { target: { value: 'ABC' } });
    expect(save().closest('.ig-field')).toBe(friend.closest('.ig-field'));
    const hint = document.getElementById(friend.getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('Enter로 저장 · Esc로 취소');
    fireEvent.keyDown(friend, { key: 'Escape' });
    expect(friend.value).toBe('');
    expect(within(basic()).queryByRole('button', { name: '저장' })).toBeNull();

    // Set: the field holds the code with its copy icon, 저장 in its place once it changes.
    const member13 = field('회원 코드');
    expect(member13.value).toBe('A1B2C3D4E5F6G');
    const copy = within(basic()).getByRole('button', { name: '회원 코드 복사' });
    expect(copy.closest('.ig-field')).toBe(member13.closest('.ig-field'));
    fireEvent.change(member13, { target: { value: 'A1B2C3D4E5F6H' } });
    expect(within(basic()).queryByRole('button', { name: '회원 코드 복사' })).toBeNull();
    expect(save().closest('.ig-field')).toBe(member13.closest('.ig-field'));
    fireEvent.keyDown(member13, { key: 'Escape' });
    expect(member13.value).toBe('A1B2C3D4E5F6G');
    expect(within(basic()).getByRole('button', { name: '회원 코드 복사' })).toBeTruthy();
    expect(server.requests()).not.toContain('PATCH /api/v1/me');
  });

  it('leaves the value alone while an IME composes, and turns it at the end', async () => {
    serveMember(member());
    await openCard();
    const code = field('회원 코드');

    fireEvent.compositionStart(code);
    fireEvent.change(code, { target: { value: 'ab' } });
    expect(code.value).toBe('ab');
    fireEvent.compositionEnd(code);
    expect(code.value).toBe('AB');
  });

  it('refuses a code off its rule without a request, and clears one saved empty', async () => {
    const server = serveMember(
      member({ gameProfiles: [{ server: 'kr', friendCode: 'ABCDEFG' }] }),
      undefined,
      STUDENTS,
      { 'DELETE /api/v1/me/game-profiles/kr/friendCode': () => Response.json(member()) },
    );
    await openCard();

    // A stored code of an older rule shows as it is; a new save needs exactly eight letters.
    for (const value of ['AB1', 'ABCDEFGHI']) {
      fireEvent.change(field('친구 코드'), { target: { value } });
      fireEvent.click(save());
      await act(() => settle());
      expect(within(basic()).getByRole('alert').textContent).toBe(
        '친구 코드는 영문 대문자 8자입니다.',
      );
    }
    expect(server.requests()).not.toContain('PUT /api/v1/me/game-profiles/kr');

    fireEvent.change(field('친구 코드'), { target: { value: '  ' } });
    save().focus();
    fireEvent.click(save());
    await act(() => settle());
    expect(server.requests()).toContain('DELETE /api/v1/me/game-profiles/kr/friendCode');
    expect(doneToast()).toBe('친구 코드를 삭제했습니다.');
    // Cleared: the empty field again, with the focus, as 저장 has gone; no copy icon.
    expect(field('친구 코드').value).toBe('');
    expect(document.activeElement).toBe(field('친구 코드'));
    expect(within(basic()).queryByRole('button', { name: '친구 코드 복사' })).toBeNull();
  });

  it('takes a 회원 코드 of exactly 13 capitals and digits', async () => {
    const server = serveMember(member(), () =>
      Response.json(member({ memberCode: 'A1B2C3D4E5F6G' })),
    );
    await openCard();

    for (const value of ['A1B2C3D4E5F6', 'A1B2C3D4E5F6GH']) {
      fireEvent.change(field('회원 코드'), { target: { value } });
      fireEvent.click(save());
      await act(() => settle());
      expect(within(basic()).getByRole('alert').textContent).toBe(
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

  it('copies a code with its icon (66.8): a check and a toast, and says how when refused', async () => {
    serveMember(member({ memberCode: 'AB12CD34EF' }));
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    await openCard();

    const icon = within(basic()).getByRole('button', { name: '회원 코드 복사' });
    expect(icon.textContent).toBe('');
    expect(icon.title).toBe('회원 코드 복사');
    fireEvent.click(icon);
    await act(() => settle());
    expect(writeText).toHaveBeenCalledWith('AB12CD34EF');
    expect(doneToast()).toBe('회원 코드를 복사했습니다.');
    expect(icon.querySelector('.copy-check')).not.toBeNull();

    writeText.mockImplementation(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    fireEvent.click(icon);
    await act(() => settle());
    expect(document.querySelector('.toast.is-error [role="alert"]')?.textContent).toBe(
      '복사하지 못했습니다. 길게 눌러 복사해 주세요.',
    );
    // Refused: the code is selected in its field for the person to copy.
    const code = field('회원 코드');
    expect(document.activeElement).toBe(code);
    expect([code.selectionStart, code.selectionEnd]).toEqual([0, 10]);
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

  it('says a list that fails again on the press in an error toast (direction.md 65.5)', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member({ dutyStudentId: 9002 })),
      'GET /api/v1/me/passkeys': () => Response.json([]),
      'GET /api/v1/students': () => problem(500),
    });
    await openCard();
    fireEvent.click(pencil('변경'));
    await act(() => settle());

    const toast = document.querySelector('.toast.is-error .toast-text');
    expect(toast?.textContent).toBe(
      '학생 목록을 불러오지 못했습니다. 다시 누르면 다시 불러옵니다.',
    );
    // The line of the page's load stays, with its retry.
    expect(within(card()).getByRole('alert').textContent).toBe(toast?.textContent);
    expect(screen.queryByRole('dialog')).toBeNull();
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

  it("takes a failed pick's toast away once the next pick is saved", async () => {
    let tries = 0;
    serveMember(member(), () =>
      tries++ === 0 ? problem(500) : Response.json(member({ dutyStudentId: 9002 })),
    );
    await openCard();
    async function pick() {
      if (!screen.queryByRole('dialog')) fireEvent.click(pencil('당번 학생 선택'));
      const picker = screen.getByRole('dialog', { name: '당번 학생 선택' });
      fireEvent.change(within(picker).getByRole('combobox', { name: '이름으로 찾기' }), {
        target: { value: '시험학생이' },
      });
      fireEvent.click(within(picker).getByRole('option', { name: '시험학생이' }));
      await act(() => settle());
    }
    await pick();
    expect(document.querySelector('.toast.is-error')).not.toBeNull();

    await pick();
    expect(card().querySelector('.namecard-duty-name')?.textContent).toBe('시험학생이');
    expect(doneToast()).toBe('당번 학생을 변경했습니다.');
    await waitFor(() => expect(document.querySelector('.toast.is-error')).toBeNull());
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
    // rules §11: 취소 first, the yes on the right (5.2a).
    expect(
      [...dialog.querySelectorAll('.dialog-actions button')].map((button) => button.textContent),
    ).toEqual(['취소', '저장']);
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
    expect(doneToast()).toBe('명함을 꾸몄습니다.');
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

  it('offers the CSS backgrounds only, also with a 당번 (65.6)', async () => {
    serveMember(member({ dutyStudentId: 9001 }));
    await openCard();
    const dialog = await openDialog();
    const names = within(within(dialog).getByRole('radiogroup', { name: '배경' }))
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')?.querySelector('.namecard-swatch-name')?.textContent);
    expect(names).toEqual(['맑은 하늘', '노을', '밤하늘', '삼각 무늬', '작전 명판']);
    expect(dialog.querySelector('img')).toBeNull();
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

    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
  });
});

describe('조력자 찾기 in 내 정보 (direction.md 76.7 "내 정보, from 2027-01-03")', () => {
  const assist = () => screen.getByRole('region', { name: '조력자 찾기' });
  const server = (name: string) => within(assist()).getByRole('region', { name });
  const admin = (changes: Partial<Me> = {}) => member({ role: 'admin', ...changes });

  it('is the admin alone until the board opens; a member keeps the 친구 코드 row of 기본 정보', async () => {
    serveMember(member());
    await openCard();
    expect(screen.queryByRole('region', { name: '조력자 찾기' })).toBeNull();
    expect(field('친구 코드')).toBeTruthy();
    cleanup();

    serveMember(admin());
    await openCard();
    // 기본 정보 loses its 친구 코드: the code is per server now.
    expect(within(basic()).queryByRole('textbox', { name: '친구 코드' })).toBeNull();
    // Between 기본 정보 and 인증 및 보안.
    const security = screen.getByRole('region', { name: '인증 및 보안' });
    expect(assist().nextElementSibling).toBe(security);
    expect(
      within(assist())
        .getAllByRole('heading', { level: 3 })
        .map((head) => head.textContent),
    ).toEqual(['한국', '일본']);
    const kr = server('한국');
    expect(within(kr).getByRole('textbox', { name: '친구 코드' })).toBeTruthy();
    expect(
      (within(kr).getByRole('textbox', { name: '인게임 닉네임' }) as HTMLInputElement).placeholder,
    ).toBe('선택');
    // 친구 신청: neither pressed until the member picks.
    const accept = within(kr).getByRole('group', { name: '친구 신청' });
    expect(
      within(accept)
        .getAllByRole('button')
        .map((part) => [part.textContent, part.getAttribute('aria-pressed')]),
    ).toEqual([
      ['자동 수락', 'false'],
      ['직접 확인', 'false'],
    ]);
    expect(
      within(assist()).getByRole('switch', { name: '프로필 공개' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(assist().textContent).toContain(
      '글을 올리면 닉네임과 명함은 누구에게나, 친구 코드와 인게임 닉네임은 로그인한 선생님에게 보입니다.',
    );
  });

  it('switches 프로필 공개 on and off, each with its toast', async () => {
    const requests = serveMember(admin(), undefined, STUDENTS, {
      'PUT /api/v1/me/profile-public': () => Response.json(admin({ profilePublic: true })),
      'DELETE /api/v1/me/profile-public': () => Response.json(admin()),
    });
    await openCard();
    const toggle = () => within(assist()).getByRole('switch', { name: '프로필 공개' });

    fireEvent.click(toggle());
    await act(() => settle());
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(doneToast()).toBe('프로필을 공개했습니다.');

    fireEvent.click(toggle());
    await act(() => settle());
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(doneToast()).toBe('프로필 공개를 껐습니다.');
    expect(requests.requests()).toEqual(
      expect.arrayContaining(['PUT /api/v1/me/profile-public', 'DELETE /api/v1/me/profile-public']),
    );
  });

  it('saves each field of one server on its own', async () => {
    const saved = admin({
      gameProfiles: [
        { server: 'jp', friendCode: 'ABCDEFGH', ingameNickname: '지어낸닉', autoAccept: true },
      ],
    });
    const requests = serveMember(admin(), undefined, STUDENTS, {
      'PUT /api/v1/me/game-profiles/jp': () => Response.json(saved),
      'DELETE /api/v1/me/game-profiles/jp/ingameNickname': () => Response.json(admin()),
    });
    await openCard();
    const jp = server('일본');

    fireEvent.change(within(jp).getByRole('textbox', { name: '인게임 닉네임' }), {
      target: { value: '  지어낸닉 ' },
    });
    fireEvent.click(within(jp).getByRole('button', { name: /^저장/ }));
    await act(() => settle());
    expect(requests.sent.at(-1)?.body).toEqual({ ingameNickname: '지어낸닉' });
    expect(doneToast()).toBe('인게임 닉네임을 수정했습니다.');

    fireEvent.click(within(server('일본')).getByRole('button', { name: '직접 확인' }));
    await act(() => settle());
    expect(requests.sent.at(-1)?.body).toEqual({ autoAccept: false });
    expect(doneToast()).toBe('친구 신청을 수정했습니다.');
    expect(
      within(server('일본'))
        .getByRole('button', { name: '자동 수락' })
        .getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.change(within(server('일본')).getByRole('textbox', { name: '인게임 닉네임' }), {
      target: { value: '' },
    });
    fireEvent.click(within(server('일본')).getByRole('button', { name: /^저장/ }));
    await act(() => settle());
    expect(requests.requests()).toContain('DELETE /api/v1/me/game-profiles/jp/ingameNickname');
    expect(doneToast()).toBe('인게임 닉네임을 삭제했습니다.');
  });

  it('keeps a nickname over 20 characters at the field, without a request', async () => {
    const requests = serveMember(admin());
    await openCard();
    const nickname = within(server('한국')).getByRole('textbox', { name: '인게임 닉네임' });

    fireEvent.change(nickname, { target: { value: '가'.repeat(21) } });
    fireEvent.click(within(server('한국')).getByRole('button', { name: /^저장/ }));
    await act(() => settle());
    expect(within(server('한국')).getByRole('alert').textContent).toBe(
      '인게임 닉네임은 앞뒤 공백을 뺀 1~20자입니다.',
    );
    expect(requests.requests().some((each) => each.startsWith('PUT'))).toBe(false);
  });

  it('tells a suspended member in a toast that switching on was refused', async () => {
    serveMember(admin(), undefined, STUDENTS, {
      'PUT /api/v1/me/profile-public': () => problem(403, 'writeSuspended'),
    });
    await openCard();

    fireEvent.click(within(assist()).getByRole('switch', { name: '프로필 공개' }));
    await act(() => settle());
    expect(document.body.textContent).toContain(
      '글쓰기가 정지된 계정이라 프로필을 공개할 수 없습니다.',
    );
    expect(
      within(assist()).getByRole('switch', { name: '프로필 공개' }).getAttribute('aria-checked'),
    ).toBe('false');
  });
});
