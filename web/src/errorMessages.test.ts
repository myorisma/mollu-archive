import { describe, expect, it } from 'vitest';
import { ApiError, type ErrorCode } from './api';
import { codeMessage, errorMessage, hasCode, tooManyText } from './errorMessages';

// Every code of the server, once: the type makes the list complete.
const CODES: Record<ErrorCode, true> = {
  unauthenticated: true,
  forbidden: true,
  csrf: true,
  tooManyRequests: true,
  noPendingIdentity: true,
  noPendingReconsent: true,
  termsVersionChanged: true,
  ageNotConfirmed: true,
  invalidDisplayName: true,
  signupClosed: true,
  alreadyRegistered: true,
  tacticNotFound: true,
  tacticRejected: true,
  draftRejected: true,
  revisionConflict: true,
  notAuthor: true,
  invalidPage: true,
  invalidFilter: true,
  tacticHidden: true,
  passkeyNotAccepted: true,
  passkeyNotFound: true,
  invalidPasskeyLabel: true,
  invalidFriendCode: true,
  invalidMemberCode: true,
  invalidNamecardLine: true,
  studentNotFound: true,
  invalidIngameNickname: true,
  gameProfileNotFound: true,
  invalidStudentSpec: true,
  invalidStudents: true,
  myStudentNotFound: true,
  lastSocialAccount: true,
  identityNotFound: true,
  providerAlreadyLinked: true,
  providerOff: true,
  adminCannotWithdraw: true,
  adminIdentity: true,
  scheduleRejected: true,
  baselinesRejected: true,
  scheduleNoticeNotFound: true,
  updateNoticeRejected: true,
  updateNoticeDuplicate: true,
  updateNoticeNotFound: true,
  couponNotFound: true,
  couponRejected: true,
  officialPictureRejected: true,
  writeSuspended: true,
};
const codes = Object.keys(CODES) as ErrorCode[];

describe('errorMessage', () => {
  it.each(codes)('has a sentence of its own for %s', (code) => {
    const message = errorMessage(new ApiError(400, code));

    expect(message).toBe(codeMessage(code));
    expect(message.trim()).not.toBe('');
    expect(message).not.toContain('HTTP');
  });

  it('gives each code another sentence', () => {
    expect(new Set(codes.map(codeMessage)).size).toBe(codes.length);
  });

  it.each([
    ['noPendingIdentity', '로그인한 지 30분이 지났거나'],
    ['noPendingReconsent', '다시 동의하는 단계가 끝났습니다. 다시 로그인해 주세요.'],
    ['alreadyRegistered', '이미 가입한 계정입니다'],
    ['unauthenticated', '로그인이 만료되었습니다'],
    ['signupClosed', '가입하는 사이에 가입이 닫혔습니다'],
    ['tacticNotFound', '없거나 볼 수 없는 택틱입니다'],
    ['tooManyRequests', '요청이 많습니다'],
  ] as const)('says what %s means', (code, words) => {
    expect(errorMessage(new ApiError(401, code))).toContain(words);
  });

  it.each([
    ['without a code', new ApiError(502, null), '(HTTP 502)'],
    ['with a code it does not know', new ApiError(400, 'x'), '(HTTP 400)'],
  ])('falls back to the status %s', (_, error, status) => {
    expect(errorMessage(error)).toBe(
      `요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요. ${status}`,
    );
  });

  // The write limits (spec 11.4): the wait from Retry-After, in seconds or, from 60, in minutes.
  it.each([
    [30, '요청이 많습니다. 30초 뒤에 다시 해 주세요.'],
    [59, '요청이 많습니다. 59초 뒤에 다시 해 주세요.'],
    [60, '요청이 많습니다. 1분 뒤에 다시 해 주세요.'],
    [61, '요청이 많습니다. 2분 뒤에 다시 해 주세요.'],
    [3600, '요청이 많습니다. 60분 뒤에 다시 해 주세요.'],
  ])('says to wait %i seconds as the server said', (seconds, sentence) => {
    expect(errorMessage(new ApiError(429, 'tooManyRequests', {}, seconds))).toBe(sentence);
    expect(tooManyText(seconds)).toBe(sentence);
  });

  it('says the server could not be reached when fetch rejects', () => {
    expect(errorMessage(new TypeError('Failed to fetch'))).toBe(
      '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
  });

  it('does not call an unreadable answer a connection failure', () => {
    const message = errorMessage(new SyntaxError('Unexpected token <'));

    expect(message).toBe('서버의 응답을 읽지 못했습니다. 화면을 새로 고친 뒤 확인해 주세요.');
    expect(message).not.toContain('연결');
  });

  it('puts what did not happen first, once', () => {
    const failed = '로그아웃하지 못했습니다.';

    expect(errorMessage(new ApiError(500, null), failed)).toBe(
      '로그아웃하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(errorMessage(new ApiError(403, 'csrf'), failed)).toBe(
      `로그아웃하지 못했습니다. ${codeMessage('csrf')}`,
    );
    expect(errorMessage(new TypeError('Failed to fetch'), failed)).toBe(
      '로그아웃하지 못했습니다. 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
  });
});

describe('hasCode', () => {
  it('is true only for an ApiError with that code', () => {
    expect(hasCode(new ApiError(409, 'termsVersionChanged'), 'termsVersionChanged')).toBe(true);
    expect(hasCode(new ApiError(409, 'termsVersionChanged'), 'signupClosed')).toBe(false);
    expect(hasCode(new ApiError(409, null), 'termsVersionChanged')).toBe(false);
    expect(hasCode(new TypeError('termsVersionChanged'), 'termsVersionChanged')).toBe(false);
    expect(hasCode({ code: 'csrf' }, 'csrf')).toBe(false);
  });
});
