import { expect, test } from '@playwright/test';
import { E2E_STUDENT } from './global-setup';

// The student icons (plan step 8, test 18). The run's asset folder has a 1×1 WebP for each icon
// student's image key (global-setup.ts). The home screen's student list checked these headers
// until the editor's pickers took its place (plan 5).
test('a student icon is served as webp, kept a year, and not indexed', async ({ request }) => {
  const path = `/images/${E2E_STUDENT.imageKey}`;
  const response = await request.get(path);

  expect(response.status(), path).toBe(200);
  const headers = response.headers();
  expect(headers['content-type']).toBe('image/webp');
  expect(headers['cache-control']).toBe('max-age=31536000, public, immutable');
  expect(headers['x-robots-tag']).toBe('noindex, nofollow');
  expect((await response.body()).subarray(0, 4).toString('ascii')).toBe('RIFF');
});

test('the students api names the icon address', async ({ request }) => {
  const response = await request.get('/api/v1/students');
  const { students } = (await response.json()) as {
    students: { id: number; imageUrl: string | null }[];
  };

  const student = students.find((each) => each.id === E2E_STUDENT.id);
  expect(student?.imageUrl).toBe(`/images/${E2E_STUDENT.imageKey}`);
});
