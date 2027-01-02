import { ApiError, type ErrorCode } from './api';

/** What the screen says for each problem+json `code` of the server. */
const MESSAGES: Record<ErrorCode, string> = {
  unauthenticated: '로그인이 만료되었습니다. 다시 로그인해 주세요.',
  forbidden: '권한이 없습니다.',
  csrf: '요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.',
  // The write request limits (spec 11.4) without a wait; with one, [tooManyText].
  tooManyRequests: '요청이 많습니다. 잠시 뒤에 다시 해 주세요.',
  noPendingIdentity: '로그인한 지 30분이 지났거나 로그인 정보가 없습니다. 다시 로그인해 주세요.',
  // 탈퇴 at re-consent (spec 8): the step expired, or the member agreed in another tab.
  noPendingReconsent: '다시 동의하는 단계가 끝났습니다. 다시 로그인해 주세요.',
  termsVersionChanged: '약관이 바뀌었습니다. 바뀐 약관을 읽고 다시 동의해 주세요.',
  ageNotConfirmed: '만 14세 이상인지 확인해 주세요.',
  invalidDisplayName:
    '쓸 수 없는 닉네임입니다. 보이지 않는 글자, 여러 이모지를 이어 붙인 이모지, 운영자로 보일 수 있는 이름(관리자, admin 등)은 쓸 수 없습니다.',
  // Only a sign-up meets it: the server keeps a waiting login only while sign-up is open, and the
  // sign-up screen then says that it is closed now.
  signupClosed: '가입하는 사이에 가입이 닫혔습니다.',
  alreadyRegistered: '이미 가입한 계정입니다. 다시 로그인해 주세요.',
  tacticNotFound: '없거나 볼 수 없는 택틱입니다.',
  // The editor's (plan step 8, section 4.5). A refused save shows its fields beside this one.
  tacticRejected: '수정할 곳이 있어 저장하지 못했습니다.',
  // The automatic draft's refusal; the editor bar has its own words for it (direction.md 5.8).
  draftRejected: '임시저장하지 못했습니다.',
  revisionConflict: '다른 곳에서 먼저 저장했습니다.',
  notAuthor: '이 택틱을 수정할 수 없습니다.',
  invalidPage: '없는 페이지 번호입니다.',
  // The public list's (plan step 11, section 4): a filter of the address that the server refuses.
  invalidFilter: '사용할 수 없는 조건이 있습니다. 조건을 다시 골라 주세요.',
  // The fork of a hidden tactic (direction.md 5.10 "숨긴 택틱의 복제").
  tacticHidden: '숨긴 택틱은 복제할 수 없습니다.',
  // The passkeys' (spec 8): the login refused the passkey, or the one to delete is gone.
  passkeyNotAccepted:
    '이 패스키로는 로그인할 수 없어요. 구글이나 디스코드로 로그인한 뒤 내 정보에서 다시 등록하세요.',
  passkeyNotFound: '이미 삭제한 패스키입니다.',
  // A name the registration refused (PasskeyLabelFilter): the field's own rule, sent around it.
  invalidPasskeyLabel:
    '쓸 수 없는 패스키 이름입니다. 앞뒤 공백을 뺀 1~40자로, 줄바꿈 같은 제어 문자 없이 입력해 주세요.',
  // The 명함's fields (spec 6.2, 8).
  invalidFriendCode: '친구 코드는 영문 대문자 8자입니다.',
  invalidMemberCode: '회원 코드는 영문 대문자와 숫자 13자입니다.',
  invalidIngameNickname: '인게임 닉네임은 앞뒤 공백을 뺀 1~20자입니다.',
  gameProfileNotFound: '그런 서버나 항목은 없습니다.',
  invalidNamecardLine:
    '쓸 수 없는 대사입니다. 보이지 않는 글자나 줄바꿈 없이 1~40자로 입력해 주세요.',
  studentNotFound: '없는 학생입니다. 다시 골라 주세요.',
  // 내 학생 (spec 8); the screen checks the ranges first, so these mean the data moved meanwhile.
  invalidStudentSpec: '범위를 벗어난 값이 있어 저장하지 못했습니다.',
  // Too many students, one named twice, or a body the server cannot read.
  invalidStudents: '학생 목록을 저장할 수 없습니다. 학생 수나 입력한 값을 확인해 주세요.',
  myStudentNotFound: '이미 내 학생에서 뺀 학생입니다.',
  // The account settings' (direction.md 5.10b "Codes"): none of them names a provider.
  lastSocialAccount: 'Google이나 Discord 가운데 하나는 남아 있어야 해서 끊을 수 없습니다.',
  identityNotFound: '이미 끊은 연결입니다.',
  providerAlreadyLinked: '이미 연결한 로그인 방법입니다.',
  providerOff: '지금은 연결할 수 없는 로그인 방법입니다.',
  adminCannotWithdraw: '관리자 계정은 탈퇴할 수 없습니다.',
  adminIdentity: '관리자로 지정된 로그인 방법은 끊을 수 없습니다.',
  // The confirmed schedule admin screen's (plan 2026-11-29-future-schedule, section 5). A refused
  // draft or date shows its fields beside this one.
  scheduleRejected: '초안에 수정할 곳이 있습니다.',
  baselinesRejected: '일본 기준일에 수정할 곳이 있습니다.',
  scheduleNoticeNotFound: '이미 삭제한 공지입니다.',
  // The update notices (plan 2026-12-22-home-update-news, 3.2); a duplicate is said with the stored row.
  updateNoticeRejected: '업데이트 소식에 수정할 곳이 있습니다.',
  updateNoticeDuplicate: '이미 등록된 공지 주소입니다.',
  updateNoticeNotFound: '이미 삭제한 업데이트 소식입니다.',
  // 쿠폰's mark (spec 8): only a coupon open now may be marked.
  couponNotFound: '기간이 끝난 쿠폰입니다.',
  // The coupon entry on the admin schedule screen (spec 8 `/admin/coupons`), with its fields.
  couponRejected: '쿠폰 초안에 수정할 곳이 있습니다.',
  officialPictureRejected: '받을 수 없는 그림 요청이에요.',
  // A write the admin's suspension refuses (spec 11.3); the presses of 59.5 say theirs with
  // [suspendedText].
  writeSuspended: '글쓰기가 정지된 계정입니다.',
};

function isErrorCode(code: string): code is ErrorCode {
  return Object.hasOwn(MESSAGES, code);
}

/** A 429's sentence with the server's wait: seconds, or from 60 the minutes rounded up (design). */
export function tooManyText(seconds: number): string {
  const wait = seconds < 60 ? `${seconds}초` : `${Math.ceil(seconds / 60)}분`;
  return `요청이 많습니다. ${wait} 뒤에 다시 해 주세요.`;
}

/** What a refused press could not do (design standard 59.5). */
export type SuspendedPress =
  | '복제할'
  | '좋아요를 누를'
  | '이름을 바꿀'
  | '저장할'
  | '프로필을 공개할';

/** A press refused with 403 `writeSuspended` (design standard 59.5). */
export function suspendedText(press: SuspendedPress): string {
  return `글쓰기가 정지된 계정이라 ${press} 수 없습니다.`;
}

/** The sentence for one `code`, for a screen that shows it without the error at hand. */
export function codeMessage(code: ErrorCode): string {
  return MESSAGES[code];
}

/**
 * A sentence for the person: the server's `code` when it has one, else what went wrong. [failed]
 * says what did not happen ("로그아웃하지 못했습니다."), for a screen that does not say so already.
 */
export function errorMessage(error: unknown, failed?: string): string {
  const lead = failed ? `${failed} ` : '';
  if (error instanceof ApiError) {
    if (error.code === 'tooManyRequests' && error.retryAfter !== null) {
      return lead + tooManyText(error.retryAfter);
    }
    if (error.code !== null && isErrorCode(error.code)) return lead + MESSAGES[error.code];
    return `${failed ?? '요청을 처리하지 못했습니다.'} 잠시 뒤 다시 시도해 주세요. (HTTP ${error.status})`;
  }
  // fetch rejects with a TypeError when the server cannot be reached at all.
  if (error instanceof TypeError) {
    return `${lead}서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.`;
  }
  // Anything else came after an answer: a body that is not the JSON it should be. A write may
  // have gone through, so the person looks again rather than sends again.
  return `${lead}서버의 응답을 읽지 못했습니다. 화면을 새로 고친 뒤 확인해 주세요.`;
}

/** Whether [error] is the server's answer with this `code`. */
export function hasCode(error: unknown, code: ErrorCode): boolean {
  return error instanceof ApiError && error.code === code;
}
