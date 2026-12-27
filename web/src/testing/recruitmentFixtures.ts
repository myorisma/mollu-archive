// Test support: made-up 내 모집 기록 data for the unit tests. Not part of the app.
import type { RecruitmentBanner, RecruitmentRecord } from '../api';

export function banner(over: Partial<RecruitmentBanner> = {}): RecruitmentBanner {
  return {
    id: 1,
    periodId: 10,
    type: 'pickup',
    rerun: false,
    stackScope: 'regular',
    // 2026-12-08 11:00 to 2026-12-22 10:59 KST.
    startsAt: '2026-12-08T02:00:00Z',
    endsAt: '2026-12-22T01:59:00Z',
    pickups: [{ id: 101, name: '학생가(수영복)' }],
    recorded: false,
    event: null,
    pickupPictureUrl: null,
    ...over,
  };
}

export function record(over: Partial<RecruitmentRecord> = {}): RecruitmentRecord {
  return {
    banner: banner({ recorded: true }),
    createdAt: '2026-12-16T03:00:00Z',
    updatedAt: '2026-12-16T03:00:00Z',
    pulls: 70,
    gemPulls: 50,
    ticketPulls: 10,
    freePulls: 10,
    star3Count: 1,
    studentsUnnamed: false,
    startStack: 37,
    startStackTyped: false,
    endStack: 7,
    halfFailures: 0,
    derivedHalfFailures: 0,
    pityMode: 'auto',
    manualReason: null,
    ownChoice: false,
    memo: null,
    students: [
      { studentId: 101, kind: 'pickup', pityTag: 'half', tagSource: 'auto', isNew: false },
    ],
    warnings: [],
    ...over,
  };
}
