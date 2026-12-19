import type { InquiryKind } from './api';

/** The address the guest page and the legal texts give (spec 11.4). */
export const CONTACT_EMAIL = 'molluarchive.app@gmail.com';

export const INQUIRY_PATH = '/inquiry';

/**
 * What a link to `/inquiry` carries in the router's state: the page it was opened from (path and
 * query, the "보낸 곳") and, from a 신고 button, the address to report (direction.md 66.2, 66.5).
 */
export type InquiryArrival = { from?: string; report?: string };

/** The kinds in the form's order, with their names and the body's placeholder (direction.md 66.2). */
export const INQUIRY_KINDS: readonly { value: InquiryKind; name: string; placeholder: string }[] = [
  { value: 'suggestion', name: '제안', placeholder: '있으면 좋겠는 것을 적어 주세요.' },
  {
    value: 'bug',
    name: '버그',
    placeholder: '어떤 화면에서 무엇을 눌렀을 때 어떻게 됐는지 적어 주세요.',
  },
  {
    value: 'data_error',
    name: '데이터 오류',
    placeholder: '어느 화면의 어떤 값이 어떻게 틀렸는지 적어 주세요.',
  },
  { value: 'content_report', name: '콘텐츠 신고', placeholder: '신고하는 이유를 적어 주세요.' },
  {
    value: 'rights',
    name: '권리·삭제 요청',
    placeholder: '어떤 권리의 어떤 내용을 지워야 하는지 적어 주세요.',
  },
  { value: 'privacy', name: '개인정보 문의', placeholder: '궁금한 것을 적어 주세요.' },
  { value: 'other', name: '기타', placeholder: '내용을 적어 주세요.' },
];

/** A kind's name, "콘텐츠 신고". */
export function kindName(kind: InquiryKind): string {
  return INQUIRY_KINDS.find((each) => each.value === kind)?.name ?? kind;
}

export const BODY_MAX = 2000;

/** The body's first line, for the 보낸 문의 row. */
export function firstLine(body: string): string {
  return body.split('\n', 1)[0];
}
