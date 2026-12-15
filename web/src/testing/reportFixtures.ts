// Test support for the unit tests: the admin's report list as the server answers it (spec 8
// `GET /admin/reports`). Nothing outside *.test.* files imports it.
import type { AdminReportedTactic, AdminReports } from '../api';

/**
 * A public tactic with three pending reports, two of them 부적절한 그림 (one with a note), and one
 * card picture. Times are UTC: 2026-12-14T05:30Z is 12.14 14:30 in Korea.
 */
export function reportedTactic(changes: Partial<AdminReportedTactic> = {}): AdminReportedTactic {
  return {
    publicId: 'tc_reported1',
    title: '신고된 택틱',
    bossName: '비나',
    authorId: 42,
    authorName: '작성자',
    visibility: 'public',
    reports: [
      { id: 11, reason: 'content', createdAt: '2026-12-13T01:00:00Z' },
      {
        id: 12,
        reason: 'picture',
        note: '카드 그림이 문제입니다',
        createdAt: '2026-12-14T05:30:00Z',
      },
      { id: 13, reason: 'picture', createdAt: '2026-12-14T02:00:00Z' },
    ],
    pictures: [
      {
        pictureId: 'p_0123456789abcdef',
        thumbUrl: 'https://assets.example/user/card-pictures/thumb/a.webp',
        url: 'https://assets.example/user/card-pictures/a.webp',
      },
    ],
    ...changes,
  };
}

export function adminReports(
  tactics: AdminReportedTactic[] = [reportedTactic()],
  pendingTactics = tactics.length,
): AdminReports {
  return { pendingTactics, tactics };
}
