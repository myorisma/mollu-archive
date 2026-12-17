import type { ReportReason } from '../api';

/** The report reasons with their names, in the report window's order (direction.md 59.1). */
export const REPORT_REASONS: readonly { value: ReportReason; name: string }[] = [
  { value: 'content', name: '부적절한 내용' },
  { value: 'picture', name: '부적절한 그림' },
  { value: 'rights', name: '저작권·초상권' },
  { value: 'spam', name: '스팸·도배' },
  { value: 'other', name: '기타' },
];

/** A reason's name, "부적절한 그림". */
export function reasonName(reason: ReportReason): string {
  return REPORT_REASONS.find((each) => each.value === reason)?.name ?? reason;
}

/** The longest a note, a hide reason or a suspension reason may be (spec 11.3). */
export const REASON_MAX = 500;
