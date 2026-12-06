import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, type TacticContent } from '../../api';
import { clearCsrfCookie, fakeServer, setCsrfCookie } from '../../testing/fakeServer';
import { EXAMPLE } from '../../testing/tacticFixtures';
import {
  DroppedDraftError,
  deleteJob,
  discardJob,
  StaleRevisionError,
  saveJob,
  type WriteJob,
  WriteQueue,
} from './writeQueue';

// Plan step 8, section 7, test 9: the tactic's writes go one at a time, each with the revision of
// the answer before it, and none goes with a revision the line no longer trusts.

/** A write the test answers by hand: what it was sent with, and its answer to give. */
function heldJob<T>(result: T) {
  const sentWith: number[] = [];
  let answer: (revision: number | null) => void = () => {};
  let fail: (error: unknown) => void = () => {};
  const job: WriteJob<T> = (revision) => {
    sentWith.push(revision);
    return new Promise((resolve, reject) => {
      answer = (next) => resolve({ result, revision: next });
      fail = reject;
    });
  };
  return {
    job,
    sentWith,
    answer: (next: number | null) => answer(next),
    fail: (error: unknown) => fail(error),
  };
}

/** Lets the promises that are ready run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('WriteQueue', () => {
  it('sends one write at a time, each with the revision the one before it got', async () => {
    const queue = new WriteQueue(3);
    const first = heldJob('a');
    const second = heldJob('b');
    const one = queue.enqueue(first.job);
    const two = queue.enqueue(second.job);
    await settle();

    // The second waits for the first's answer.
    expect(first.sentWith).toEqual([3]);
    expect(second.sentWith).toEqual([]);
    expect(queue.busy).toBe(true);

    first.answer(4);
    expect(await one).toBe('a');
    await settle();
    expect(second.sentWith).toEqual([4]);
    second.answer(5);
    expect(await two).toBe('b');
    expect(queue.revision).toBe(5);
    expect(queue.busy).toBe(false);
  });

  it('is not busy any more when the caller hears the answer', async () => {
    const queue = new WriteQueue(0);
    const job = heldJob('a');
    const done = queue.enqueue(job.job).then(() => queue.busy);
    await settle();
    job.answer(1);
    expect(await done).toBe(false);
  });

  it('tells its listeners when it gets busy and when it is done', async () => {
    const queue = new WriteQueue(0);
    const seen: boolean[] = [];
    const stop = queue.subscribe(() => seen.push(queue.busy));
    const job = heldJob('a');
    const done = queue.enqueue(job.job);
    await settle();
    job.answer(1);
    await done;
    stop();
    await queue.enqueue(async () => ({ result: null, revision: 2 }));
    expect(seen).toEqual([true, false]);
  });

  it('goes on with the same revision after a refusal that changed nothing', async () => {
    const queue = new WriteQueue(7);
    const refused = heldJob('a');
    const next = heldJob('b');
    const one = queue.enqueue(refused.job);
    const two = queue.enqueue(next.job);
    await settle();
    refused.fail(new ApiError(400, 'tacticRejected'));
    await expect(one).rejects.toMatchObject({ status: 400 });
    await settle();
    expect(next.sentWith).toEqual([7]);
    next.answer(8);
    await two;
  });

  it.each([
    ['a server error', new ApiError(500, null)],
    ['no answer', new TypeError('Failed to fetch')],
    ['an answer that does not read', new SyntaxError('Unexpected token')],
  ])('sends the next write with the same revision after %s', async (_, error) => {
    // Plan 4.5 "잠시 뒤 다시 저장": if the failed write did land, the server answers this one with
    // a 409 for its old revision, so nothing is written over.
    const queue = new WriteQueue(7);
    const failing = heldJob('a');
    const queued = heldJob('b');
    const one = queue.enqueue(failing.job);
    const two = queue.enqueue(queued.job);
    await settle();
    failing.fail(error);
    await expect(one).rejects.toBe(error);
    await settle();
    expect(queued.sentWith).toEqual([7]);
    expect(queue.revision).toBe(7);
    queued.answer(8);
    expect(await two).toBe('b');

    // A save the user starts again later goes too.
    const later = heldJob('c');
    const three = queue.enqueue(later.job);
    await settle();
    expect(later.sentWith).toEqual([8]);
    later.answer(9);
    await three;
  });

  it('sends nothing more with the old revision after a conflict', async () => {
    const error = new ApiError(409, 'revisionConflict', { currentRevision: 9 });
    const queue = new WriteQueue(7);
    const failing = heldJob('a');
    const queued = heldJob('b');
    const one = queue.enqueue(failing.job);
    const two = queue.enqueue(queued.job);
    await settle();
    failing.fail(error);
    await expect(one).rejects.toBe(error);
    // The write queued behind it is dropped, not sent with 7.
    await expect(two).rejects.toBeInstanceOf(StaleRevisionError);
    expect(queued.sentWith).toEqual([]);
    expect(queue.revision).toBeNull();

    // A new write too ("내 편집 내용 남기기" then 저장), until the editor reads the tactic again.
    const later = heldJob('c');
    await expect(queue.enqueue(later.job)).rejects.toBeInstanceOf(StaleRevisionError);
    expect(later.sentWith).toEqual([]);
    expect(queue.busy).toBe(false);
  });

  it('drops the writes queued before the editor read the tactic again', async () => {
    const queue = new WriteQueue(7);
    const failing = heldJob('a');
    const one = queue.enqueue(failing.job);
    await settle();
    failing.fail(new ApiError(409, 'revisionConflict'));
    await expect(one).rejects.toMatchObject({ status: 409 });

    queue.reset(12);
    const after = heldJob('b');
    const two = queue.enqueue(after.job);
    await settle();
    expect(after.sentWith).toEqual([12]);
    after.answer(13);
    await two;
  });

  it('drops a write still waiting when the editor reads the tactic again', async () => {
    const queue = new WriteQueue(1);
    const first = heldJob('a');
    const waiting = heldJob('b');
    const one = queue.enqueue(first.job);
    const two = queue.enqueue(waiting.job);
    await settle();
    // "다시 불러오기" while the first is on its way: the second holds content of before.
    queue.reset(5);
    first.answer(2);
    await one;
    await expect(two).rejects.toBeInstanceOf(StaleRevisionError);
    expect(waiting.sentWith).toEqual([]);
  });

  it('sends nothing after a delete', async () => {
    const queue = new WriteQueue(1);
    await queue.enqueue(async () => ({ result: undefined, revision: null }));
    const after = heldJob('a');
    await expect(queue.enqueue(after.job)).rejects.toBeInstanceOf(StaleRevisionError);
    expect(after.sentWith).toEqual([]);
  });
});

// Plan step 9, section 6, test 3: the drafts in the line.
describe('WriteQueue with drafts', () => {
  const draft = (result: string) => {
    const held = heldJob(result);
    held.job.write = { kind: 'draft', draft: result };
    return held;
  };
  const save = (result: string) => {
    const held = heldJob(result);
    held.job.write = { kind: 'save', content: { title: result } as never };
    return held;
  };

  it('keeps at most one draft waiting, and is not busy with drafts alone', async () => {
    const queue = new WriteQueue(1);
    const [first, second, third] = [draft('a'), draft('b'), draft('c')];
    const one = queue.enqueue(first.job);
    await settle();
    const two = queue.enqueue(second.job);
    const three = queue.enqueue(third.job);
    expect(queue.busy).toBe(false);
    first.answer(2);
    await one;
    await expect(two).rejects.toBeInstanceOf(DroppedDraftError);
    await settle();
    expect(second.sentWith).toEqual([]);
    expect(third.sentWith).toEqual([2]);
    third.answer(3);
    await three;
  });

  it('drops a waiting draft for a save, which takes the revision of the draft on its way', async () => {
    const queue = new WriteQueue(1);
    const [out, waiting, saving] = [draft('a'), draft('b'), save('s')];
    const one = queue.enqueue(out.job);
    await settle();
    const two = queue.enqueue(waiting.job);
    const three = queue.enqueue(saving.job);
    expect(queue.busy).toBe(true);
    out.answer(2);
    await one;
    await expect(two).rejects.toBeInstanceOf(DroppedDraftError);
    await settle();
    expect(waiting.sentWith).toEqual([]);
    expect(saving.sentWith).toEqual([2]);
    saving.answer(3);
    await three;
  });

  it('drops a waiting draft for a delete', async () => {
    const queue = new WriteQueue(1);
    const [out, waiting] = [draft('a'), draft('b')];
    const one = queue.enqueue(out.job);
    await settle();
    const two = queue.enqueue(waiting.job);
    const gone = queue.enqueue(
      Object.assign(async () => ({ result: 'gone', revision: null }), { deletes: true }),
    );
    out.answer(2);
    await one;
    await expect(two).rejects.toBeInstanceOf(DroppedDraftError);
    expect(await gone).toBe('gone');
    expect(waiting.sentWith).toEqual([]);
  });

  it('drops a waiting draft for a discard, and never drops or replaces the discard', async () => {
    const queue = new WriteQueue(1);
    const [out, waiting, later] = [draft('a'), draft('b'), draft('c')];
    const discard = heldJob('discarded');
    discard.job.write = { kind: 'discard' };
    const one = queue.enqueue(out.job);
    await settle();
    const two = queue.enqueue(waiting.job);
    const three = queue.enqueue(discard.job);
    // A draft after the discard waits behind it and takes nothing's place.
    const four = queue.enqueue(later.job);
    expect(queue.busy, '"저장" waits while a discard is out').toBe(true);
    out.answer(2);
    await one;
    await expect(two).rejects.toBeInstanceOf(DroppedDraftError);
    await settle();
    expect(waiting.sentWith).toEqual([]);
    expect(discard.sentWith).toEqual([2]);
    expect(later.sentWith).toEqual([]);
    discard.answer(3);
    expect(await three).toBe('discarded');
    await settle();
    expect(later.sentWith).toEqual([3]);
    later.answer(4);
    await four;
  });

  it('remembers the writes it has no answer for, until one with a new revision', async () => {
    const queue = new WriteQueue(1);
    const bodies = () =>
      queue.unacknowledged.map((each) =>
        each.kind === 'draft' ? each.draft : each.kind === 'save' ? each.content.title : each.kind,
      );
    async function fail(held: ReturnType<typeof heldJob<string>>, error: unknown) {
      const done = queue.enqueue(held.job);
      await settle();
      held.fail(error);
      await expect(done).rejects.toBe(error);
    }

    await fail(draft('lost'), new TypeError('Failed to fetch'));
    await fail(save('server error'), new ApiError(500, null));
    expect(bodies()).toEqual(['lost', 'server error']);
    // A refusal takes out its own write only: whether the earlier ones landed is not known.
    await fail(draft('logged out'), new ApiError(401, 'unauthenticated'));
    await fail(draft('refused'), new ApiError(400, 'draftRejected'));
    expect(bodies()).toEqual(['lost', 'server error']);
    // A conflict keeps them all, for the check.
    await fail(save('conflict'), new ApiError(409, 'revisionConflict'));
    expect(bodies()).toEqual(['lost', 'server error', 'conflict']);

    queue.reset(5);
    expect(bodies()).toEqual([]);
    await fail(draft('lost again'), new TypeError('Failed to fetch'));
    const landed = draft('landed');
    const done = queue.enqueue(landed.job);
    await settle();
    landed.answer(6);
    await done;
    expect(bodies()).toEqual([]);
  });
});

describe('the jobs', () => {
  afterEach(() => {
    clearCsrfCookie();
    vi.unstubAllGlobals();
  });

  const content = { title: 't', document: EXAMPLE } as unknown as TacticContent;

  it('save the whole content with the revision and go on with the answer', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({
      'PUT /api/v1/tactics/abc': (request) =>
        Response.json({
          revision: (request.body as { revision: number }).revision + 1,
          updatedAt: '2026-11-28T00:00:00Z',
        }),
    });
    const queue = new WriteQueue(4);

    const first = queue.enqueue(saveJob('abc', content));
    const second = queue.enqueue(saveJob('abc', content));
    expect(await first).toEqual({ revision: 5, updatedAt: '2026-11-28T00:00:00Z' });
    expect(await second).toEqual({ revision: 6, updatedAt: '2026-11-28T00:00:00Z' });
    expect(server.sent.map((each) => each.body)).toEqual([
      { revision: 4, tactic: content },
      { revision: 5, tactic: content },
    ]);
    expect(queue.revision).toBe(6);
  });

  it('discard the draft with the revision in the query and go on with the answer', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({
      'DELETE /api/v1/tactics/abc/draft?revision=4': () => Response.json({ revision: 5 }),
    });
    const queue = new WriteQueue(4);
    expect(await queue.enqueue(discardJob('abc'))).toEqual({ revision: 5 });
    expect(server.requests()).toEqual(['DELETE /api/v1/tactics/abc/draft?revision=4']);
    expect(server.sent[0].body).toBeUndefined();
    expect(server.sent[0].headers.get('X-XSRF-TOKEN')).toBe('token-1');
    expect(queue.revision).toBe(5);
  });

  it('delete the tactic and end the line', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({
      'DELETE /api/v1/tactics/abc': () => new Response(null, { status: 204 }),
    });
    const queue = new WriteQueue(4);
    await queue.enqueue(deleteJob('abc'));
    expect(server.requests()).toEqual(['DELETE /api/v1/tactics/abc']);
    expect(queue.revision).toBeNull();
  });
});
