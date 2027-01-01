import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetServedHeadOnLeave } from './servedHead';

// The head as the server fills it for /students/9001 (made-up student).
const SERVED =
  '<title>학생9001 · 학생부 · 몰루 아카이브</title>' +
  '<link rel="canonical" href="https://mollu-archive.app/students/9001" />';

function router(path: string) {
  return createMemoryRouter(
    [
      { path: '/students/:id', element: null },
      { path: '/students', element: null },
    ],
    { initialEntries: [path] },
  );
}

describe('the served head', () => {
  beforeEach(() => {
    document.head.innerHTML = SERVED;
  });
  afterEach(() => {
    document.head.innerHTML = '';
  });

  it('stays while the visitor stays on the first page, its query or a closing slash changed', async () => {
    const memory = router('/students/9001');
    forgetServedHeadOnLeave(memory);
    await memory.navigate('/students/9001?form=2');
    await memory.navigate('/students/9001/');

    expect(document.title).toBe('학생9001 · 학생부 · 몰루 아카이브');
    expect(document.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  });

  it('goes at the first move to another path: no canonical, the title is the site name', async () => {
    const memory = router('/students/9001');
    forgetServedHeadOnLeave(memory);
    await memory.navigate('/students/9002');

    expect(document.title).toBe('몰루 아카이브');
    expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
  });
});
