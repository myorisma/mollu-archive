import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TacticContent } from '../../api';
import { editResponse } from '../../testing/editorFixtures';
import { clearCsrfCookie, setCsrfCookie } from '../../testing/fakeServer';
import { STORE_BOSS_NAME, STORED_AT, tacticStore } from '../../testing/tacticStore';
import { Autosave } from './autosave';
import { DRAFT_VERSION, draftOf, locks, openingState } from './draftReader';
import { DISCARD_TIMEOUT_MS, WriteQueue } from './writeQueue';

// Plan step 9, section 6, tests 3 and 4: when the automatic draft is sent, what each failure does,
// and the check after a 409. The clock is faked; the server is testing/tacticStore.ts.

const TURN = setImmediate;

/** Lets the requests that are ready run: the answers are real promises, not timers. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => TURN(resolve));
}

/** Moves the clock and lets what it set off run. */
async function wait(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  setCsrfCookie('token-1');
});

afterEach(() => {
  vi.useRealTimers();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

/** When the server's draft in these tests was written. */
const DRAFT_AT = '2026-12-03T10:33:00Z';

/**
 * An editor's writes over a store of one tactic, as the editor sets them up. With [draft], the
 * server holds it (stored as it is, so a non-draft makes an unreadable one) and the editor opens
 * as spec 6.1 says: on the saved content, held while the offer is unanswered.
 */
function setUp(draft?: unknown) {
  const store = tacticStore(editResponse().tactic);
  if (draft !== undefined) {
    store.row.draft = structuredClone(draft);
    store.row.draftSavedAt = DRAFT_AT;
  }
  const response = store.edit();
  const opening = openingState(response);
  const queue = new WriteQueue(response.revision);
  const told = {
    conflicts: 0,
    ended: 0,
    synced: [] as TacticContent[],
    /** Each landed save's title, and whether the snapshot still said "saving" when it was told. */
    saved: [] as { title: string; saving: boolean }[],
  };
  const autosave = new Autosave({
    publicId: 'T1',
    queue,
    response,
    content: opening.edited,
    held: locks(opening.notice),
    onSynced: (saved) => told.synced.push(saved),
    onSaved: ({ content }) =>
      told.saved.push({ title: content.title, saving: autosave.getSnapshot().saving }),
    onConflict: () => {
      told.conflicts += 1;
    },
    onSessionEnded: () => {
      told.ended += 1;
    },
  });
  autosave.start();
  let content = opening.edited;
  /** An edit: the title is enough to tell the contents apart. */
  const type = (title: string) => {
    content = { ...content, title };
    autosave.changed(content);
  };
  const state = () => autosave.getSnapshot().draft;
  /** "이어서 편집": the offered draft becomes the content. */
  const continueDraft = () => {
    if (opening.notice?.kind !== 'offer') throw new Error('No offer to continue');
    content = opening.notice.draft;
    autosave.continueWith(content);
  };
  return {
    store,
    autosave,
    queue,
    told,
    type,
    state,
    opening,
    continueDraft,
    content: () => content,
  };
}

/** The editor's own draft of the example with [title]. */
const draftTitled = (title: string) => draftOf({ ...editResponse().tactic, title });

describe('when a draft is sent', () => {
  it('waits 2 seconds after the last change', async () => {
    const { store, type, state } = setUp();
    type('ㄱ');
    await wait(1_999);
    type('가');
    await wait(1_999);
    expect(store.writes()).toEqual([]);
    expect(state()).toEqual({ kind: 'waiting' });

    await wait(1);
    expect(store.writes()).toEqual(['draft 가 @3']);
    expect(state()).toEqual({ kind: 'kept' });
    expect(store.row.draft).toEqual({ v: 2, tactic: expect.objectContaining({ title: '가' }) });
  });

  it('sends 10 seconds after the first change not sent, however long the editing goes on', async () => {
    const { store, type } = setUp();
    for (let second = 0; second < 10; second += 1) {
      type(`글 ${second}`);
      await wait(1_000);
    }
    expect(store.writes()).toEqual(['draft 글 9 @3']);

    // The next run of edits counts from its own start, over the new revision.
    for (let second = 10; second < 20; second += 1) {
      type(`글 ${second}`);
      await wait(1_000);
    }
    expect(store.writes()).toEqual(['draft 글 9 @3', 'draft 글 19 @4']);
  });

  it('sends nothing that the server holds already', async () => {
    const { store, type, autosave } = setUp();
    // Back to the saved title before the 2 seconds are over.
    type('고친 제목');
    type('시험 택틱');
    await wait(10_000);
    autosave.flush();
    await settle();
    expect(store.writes()).toEqual([]);

    type('고친 제목');
    await wait(2_000);
    type('잠깐');
    type('고친 제목');
    await wait(10_000);
    expect(store.writes()).toEqual(['draft 고친 제목 @3']);

    // Back to the saved content: the server's draft differs, so it is sent.
    type('시험 택틱');
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 고친 제목 @3', 'draft 시험 택틱 @4']);
  });

  it('sends nothing while something is dragged', async () => {
    const { store, type, autosave } = setUp();
    type('끌기 전');
    autosave.setDragging(true);
    await wait(30_000);
    expect(store.writes()).toEqual([]);

    autosave.setDragging(false);
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 끌기 전 @3']);
  });

  it('waits for a save on its way and saves over the draft’s revision, without a 409', async () => {
    const { store, type, autosave, queue, content } = setUp();
    store.hold();
    type('초안');
    await wait(2_000);
    expect(queue.busy, '"저장" stays on while a draft is out').toBe(false);

    type('저장할 글');
    const saved = autosave.save();
    await settle();
    expect(autosave.getSnapshot().saving).toBe(true);
    store.release();
    expect((await saved).kind).toBe('saved');
    expect(store.writes()).toEqual(['draft 초안 @3', 'save 저장할 글 @4']);

    // What was saved is what the next change is compared with.
    autosave.changed({ ...content() });
    await wait(10_000);
    expect(store.writes()).toHaveLength(2);
  });

  // The editor shows the saved content in the render that ends "saving" (direction.md 5.8).
  it('tells a landed save before the snapshot stops saying saving, and not a failed one', async () => {
    const { store, type, autosave, told } = setUp();
    type('저장할 글');
    expect((await autosave.save()).kind).toBe('saved');
    expect(told.saved).toEqual([{ title: '저장할 글', saving: true }]);
    expect(autosave.getSnapshot().saving).toBe(false);

    store.troubles.push(500);
    type('못 갈 글');
    expect((await autosave.save()).kind).toBe('failed');
    expect(told.saved).toHaveLength(1);
  });

  it('drops a draft still waiting when "저장" comes', async () => {
    const { store, type, autosave } = setUp();
    type('곧 저장');
    await wait(1_000);
    await autosave.save();
    await wait(10_000);
    expect(store.writes()).toEqual(['save 곧 저장 @3']);
  });

  it('stops when the editor is gone', async () => {
    const { store, type, autosave } = setUp();
    type('남기고 나감');
    autosave.stop();
    await wait(30_000);
    expect(store.writes()).toEqual([]);
  });
});

describe('when a draft fails', () => {
  it('does not send a refused draft again, and sends the next change', async () => {
    const { store, type, state } = setUp();
    store.troubles.push({
      status: 400,
      code: 'draftRejected',
      errors: [{ path: '/draft', reason: 'tooLarge' }],
    });
    type('너무 큼');
    await wait(2_000);
    expect(state()).toEqual({ kind: 'rejected', tooLarge: true });
    await wait(120_000);
    expect(store.writes()).toEqual(['draft 너무 큼 @3']);

    type('줄임');
    expect(state()).toEqual({ kind: 'waiting' });
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 너무 큼 @3', 'draft 줄임 @3']);
    expect(state()).toEqual({ kind: 'kept' });
  });

  // The write limits (spec 11.4): a 429 waits the server's Retry-After, and is no failure counted.
  it('waits as long as a 429 says, then sends what is there', async () => {
    const { store, type, state } = setUp();
    store.troubles.push({ status: 429, code: 'tooManyRequests', retryAfter: 45 });
    type('첫 글');
    await wait(2_000);
    expect(state()).toEqual({ kind: 'limited', seconds: 45 });
    type('바뀐 글');
    await wait(44_999);
    expect(store.writes()).toHaveLength(1);
    await wait(1);
    expect(store.writes()).toEqual(['draft 첫 글 @3', 'draft 바뀐 글 @3']);
    expect(state()).toEqual({ kind: 'kept' });
  });

  it('keeps the wait a 429 set when the page goes out of sight', async () => {
    const { store, type, autosave } = setUp();
    store.troubles.push({ status: 429, code: 'tooManyRequests', retryAfter: 45 });
    type('첫 글');
    await wait(2_000);
    type('바뀐 글');
    autosave.flush();
    await wait(0);
    expect(store.writes()).toEqual(['draft 첫 글 @3']);
    await wait(45_000);
    expect(store.writes()).toEqual(['draft 첫 글 @3', 'draft 바뀐 글 @3']);
  });

  // The page goes away while a draft is on its way: the newest one cannot wait in the line, which
  // would never send it. It goes at once with the revision the first one leaves.
  it('sends the newest draft past the one on its way when the page goes away', async () => {
    const { store, type, autosave } = setUp();
    store.hold();
    type('첫 글');
    await wait(2_000);
    type('마지막 글');
    autosave.leave();
    await wait(0);
    expect(store.writes()).toEqual(['draft 첫 글 @3', 'draft 마지막 글 @4']);
    store.release();
    await wait(0);
    expect(store.row.draft).toEqual({
      v: 2,
      tactic: expect.objectContaining({ title: '마지막 글' }),
    });
  });

  // A real close: beforeunload (or going out of sight) queues the draft first, then pagehide.
  it('sends the draft queued behind the one on its way when the page goes away', async () => {
    const { store, type, autosave } = setUp();
    store.hold();
    type('첫 글');
    await wait(2_000);
    type('마지막 글');
    autosave.flush();
    autosave.leave();
    await wait(0);
    expect(store.writes()).toEqual(['draft 첫 글 @3', 'draft 마지막 글 @4']);
  });

  it('sends the draft in the line when the page goes away with nothing on its way', async () => {
    const { store, type, autosave } = setUp();
    type('글');
    autosave.leave();
    await wait(0);
    expect(store.writes()).toEqual(['draft 글 @3']);
  });

  it('waits at most an hour, whatever a 429 says', async () => {
    const { store, type, state } = setUp();
    store.troubles.push({ status: 429, code: 'tooManyRequests', retryAfter: 86_400 });
    type('첫 글');
    await wait(2_000);
    expect(state()).toEqual({ kind: 'limited', seconds: 3600 });
    await wait(3_600_000);
    expect(store.writes()).toHaveLength(2);
  });

  it('tries again after 10, 30 and 60 seconds with what is there by then, then gives up', async () => {
    const { store, type, state } = setUp();
    store.troubles.push(500, 'offline', 503, 502);
    type('첫 글');
    await wait(2_000);
    expect(state()).toEqual({ kind: 'retrying', seconds: 10 });

    type('바뀐 글');
    await wait(9_999);
    expect(store.writes()).toHaveLength(1);
    await wait(1);
    expect(store.writes()).toEqual(['draft 첫 글 @3', 'draft 바뀐 글 @3']);
    expect(state()).toEqual({ kind: 'retrying', seconds: 30 });
    await wait(30_000);
    expect(state()).toEqual({ kind: 'retrying', seconds: 60 });
    await wait(60_000);
    expect(store.writes()).toHaveLength(4);
    expect(state()).toEqual({ kind: 'gaveUp' });
    await wait(300_000);
    expect(store.writes()).toHaveLength(4);

    // The next change starts again.
    type('다시');
    expect(state()).toEqual({ kind: 'waiting' });
    await wait(2_000);
    expect(store.writes()).toHaveLength(5);
    expect(state()).toEqual({ kind: 'kept' });
  });

  it('drops the wait of a failed draft once the draft behind it lands', async () => {
    const { store, type, state } = setUp();
    store.hold();
    type('앞');
    await wait(2_000);
    type('뒤');
    await wait(2_000);
    store.troubles.push(500);
    store.release();
    await settle();
    expect(store.writes()).toEqual(['draft 앞 @3', 'draft 뒤 @3']);
    expect(state()).toEqual({ kind: 'kept' });

    // No wait is left over: the next change goes after its 2 seconds.
    type('그다음');
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 앞 @3', 'draft 뒤 @3', 'draft 그다음 @4']);
  });

  it('keeps one wait when the draft behind a failed one fails too', async () => {
    const { store, type, state } = setUp();
    store.hold();
    type('앞');
    await wait(2_000);
    type('뒤');
    await wait(2_000);
    store.troubles.push(500, 500);
    store.release();
    await settle();
    expect(state()).toEqual({ kind: 'retrying', seconds: 30 });

    // The first failure's 10 seconds no longer send anything.
    await wait(29_999);
    expect(store.writes()).toEqual(['draft 앞 @3', 'draft 뒤 @3']);
    await wait(1);
    expect(store.writes()).toEqual(['draft 앞 @3', 'draft 뒤 @3', 'draft 뒤 @3']);
  });

  it('sends the content of before a draft whose answer was lost', async () => {
    const { store, type, state, told } = setUp();
    store.troubles.push('lost');
    type('잃은 편집');
    await wait(2_000);
    // Back to the saved title: the server may hold the lost draft all the same.
    type('시험 택틱');
    await wait(10_000);
    await wait(2_000);

    expect(store.row.draft).toEqual({
      v: 2,
      tactic: expect.objectContaining({ title: '시험 택틱' }),
    });
    expect(state()).toEqual({ kind: 'kept' });
    expect(told.conflicts).toBe(0);
  });

  it('drops a draft waiting to be tried again when "저장" comes', async () => {
    const { store, type, autosave } = setUp();
    store.troubles.push(500);
    type('저장할 글');
    await wait(2_000);
    expect((await autosave.save()).kind).toBe('saved');
    await wait(120_000);
    expect(store.writes()).toEqual(['draft 저장할 글 @3', 'save 저장할 글 @3']);
  });

  it('ends the session on a 401 and sends no more', async () => {
    const { store, type, told, state } = setUp();
    store.troubles.push(401);
    type('로그인 풀림');
    await wait(2_000);
    expect(told.ended).toBe(1);
    type('더 고침');
    await wait(120_000);
    expect(store.writes()).toHaveLength(1);
    expect(state()).toEqual({ kind: 'stopped' });
  });
});

describe('after a 409', () => {
  it('goes on when the write in the way was a draft of ours whose answer was lost', async () => {
    const { store, type, told, state } = setUp();
    store.troubles.push('lost');
    type('응답을 잃은 글');
    await wait(2_000);
    type('그 뒤의 글');
    // The retry carries the new content with the old revision: 409, then the check.
    await wait(10_000);
    expect(store.reads()).toBe(1);
    expect(told.conflicts).toBe(0);
    await wait(2_000);
    expect(store.writes().at(-1)).toBe('draft 그 뒤의 글 @4');
    expect(state()).toEqual({ kind: 'kept' });

    // The drafts go on.
    type('또');
    await wait(2_000);
    expect(store.writes().at(-1)).toBe('draft 또 @5');
  });

  it('sends the save that met the 409 again with the new revision', async () => {
    const { store, type, autosave, told } = setUp();
    store.troubles.push('lost');
    type('잃은 초안');
    await wait(2_000);
    type('저장');
    expect((await autosave.save()).kind).toBe('saved');
    expect(store.writes()).toEqual(['draft 잃은 초안 @3', 'save 저장 @3', 'save 저장 @4']);
    expect(told.conflicts).toBe(0);
    expect(store.row.tactic.title).toBe('저장');
  });

  it('takes a lost save as ours, though the server left its null items out', async () => {
    const { store, type, autosave, told } = setUp();
    store.troubles.push('lost');
    type('잃은 저장');
    expect((await autosave.save()).kind).toBe('failed');
    // As the real server stores it: no null items.
    store.row.tactic = JSON.parse(
      JSON.stringify(store.row.tactic, (_, value) => (value === null ? undefined : value)),
    ) as TacticContent;

    type('그 뒤');
    await wait(2_000);
    expect(store.reads()).toBe(1);
    expect(told.conflicts).toBe(0);
    expect(told.synced.map((each) => each.title)).toEqual(['잃은 저장']);
    await wait(2_000);
    expect(store.writes().at(-1)).toBe('draft 그 뒤 @4');
  });

  it('gives back the title the server stored for an emptied one, and drafts no more for it', async () => {
    const { store, type, autosave } = setUp();
    type('  ');
    const outcome = await autosave.save();
    expect(outcome).toMatchObject({
      kind: 'saved',
      content: { title: `${STORE_BOSS_NAME} 택틱` },
      sent: { title: '  ' },
    });
    // The editor's field then shows the stored title: nothing is left to send.
    type(`${STORE_BOSS_NAME} 택틱`);
    await wait(10_000);
    expect(store.writes()).toEqual(['save    @3']);
    expect(autosave.getSnapshot().draft).toEqual({ kind: 'kept' });
  });

  it('takes a lost save with an emptied title as ours, though the server named it', async () => {
    const { store, type, autosave, told } = setUp();
    store.troubles.push('lost');
    type('');
    expect((await autosave.save()).kind).toBe('failed');
    expect(store.row.tactic.title).toBe(`${STORE_BOSS_NAME} 택틱`);

    type('그 뒤');
    await wait(2_000);
    expect(told.conflicts).toBe(0);
    expect(told.synced.map((each) => each.title)).toEqual([`${STORE_BOSS_NAME} 택틱`]);
    await wait(2_000);
    expect(store.writes().at(-1)).toBe('draft 그 뒤 @4');
  });

  it('compares with every draft not answered for, not the last one alone', async () => {
    const { store, type, told } = setUp();
    // The first lands without an answer, the second never arrives, the third meets the 409.
    store.troubles.push('lost', 'offline');
    type('첫째');
    await wait(2_000);
    type('둘째');
    await wait(10_000);
    type('셋째');
    await wait(30_000);
    expect(told.conflicts).toBe(0);
    await wait(2_000);
    expect(store.writes().at(-1)).toBe('draft 셋째 @4');
  });

  it('keeps what was not answered for through a 401', async () => {
    const { store, type, autosave, told } = setUp();
    store.troubles.push('lost', 401);
    type('잃은 초안');
    await wait(2_000);
    type('로그인이 풀림');
    await wait(10_000);
    expect(told.ended).toBe(1);

    // Logged in again: the save meets the 409, and the lost draft proves ours.
    expect((await autosave.save()).kind).toBe('saved');
    expect(told.conflicts).toBe(0);
    expect(store.row.tactic.title).toBe('로그인이 풀림');
  });

  it('says that someone else wrote, and stops', async () => {
    const { store, type, autosave, told, state } = setUp();
    store.row.revision = 7;
    store.row.draft = draftOf({ ...store.row.tactic, title: '다른 탭' });
    type('내 글');
    await wait(2_000);
    expect(told.conflicts).toBe(1);
    expect(state()).toEqual({ kind: 'stopped' });
    type('더');
    await wait(60_000);
    expect(store.writes()).toEqual(['draft 내 글 @3']);
    expect((await autosave.save()).kind).toBe('conflict');
    expect(store.writes()).toHaveLength(1);
  });

  it('takes a draft that lost its turn to the check as no failure, and sends the content later', async () => {
    const { store, type, state, autosave } = setUp();
    const seen: string[] = [];
    autosave.subscribe(() => seen.push(autosave.getSnapshot().draft.kind));
    store.troubles.push('lost');
    type('잃은 초안');
    await wait(2_000);
    seen.length = 0;
    store.hold();
    await wait(10_000);
    type('그 사이');
    autosave.flush();
    store.release();
    await settle();
    await wait(2_000);
    expect(seen).not.toContain('rejected');
    expect(seen).not.toContain('gaveUp');
    expect(seen).not.toContain('stopped');
    expect(state()).toEqual({ kind: 'kept' });
    expect(store.writes().at(-1)).toBe('draft 그 사이 @4');
  });

  it('sends one save, of what is there, for the presses while it reads the tactic', async () => {
    const { store, type, autosave } = setUp();
    store.troubles.push('lost');
    store.readTroubles.push('offline');
    type('잃은 초안');
    await wait(2_000);
    await wait(10_000);
    // The check could not read the tactic: it waits 10 seconds.
    expect(autosave.getSnapshot().draft).toEqual({ kind: 'unmatched' });
    type('첫 누름');
    store.readTroubles.push('offline');
    const first = autosave.save();
    await settle();
    expect(autosave.getSnapshot().saving, '"저장" is on again while it waits').toBe(false);
    type('둘째 누름');
    const second = autosave.save();
    expect((await first).kind).toBe('saved');
    expect(await second).toBe(await first);
    expect(store.writes().filter((each) => each.startsWith('save'))).toEqual(['save 둘째 누름 @4']);
  });

  it('reads the tactic again after 10, 30 and 60 seconds, then says the save failed', async () => {
    const { store, type, autosave, told } = setUp();
    store.troubles.push('lost');
    type('잃은 초안');
    await wait(2_000);
    store.readTroubles.push(500, 'offline', 500, 500);
    let outcome: string | null = null;
    type('저장');
    void autosave.save().then((answer) => {
      outcome = answer.kind;
    });
    await settle();
    expect(store.reads()).toBe(1);
    await wait(10_000);
    await wait(30_000);
    expect(outcome).toBeNull();
    await wait(60_000);
    expect(store.reads()).toBe(4);
    expect(outcome).toBe('failed');
    expect(autosave.getSnapshot().draft).toEqual({ kind: 'unmatched' });
    // No drafts meanwhile; "저장" starts the check again.
    type('더');
    await wait(120_000);
    expect(store.writes()).toHaveLength(2);
    expect((await autosave.save()).kind).toBe('saved');
    expect(store.reads()).toBe(5);
    expect(told.conflicts).toBe(0);
    expect(store.row.tactic.title).toBe('더');
  });

  it('ends the session when the check meets a 401', async () => {
    const { store, type, told } = setUp();
    store.troubles.push('lost');
    store.readTroubles.push(401);
    type('잃은 초안');
    await wait(2_000);
    type('다음');
    await wait(10_000);
    expect(told.ended).toBe(1);
    expect(store.reads()).toBe(1);
  });

  it('keeps the time of the server’s draft', async () => {
    const { type, autosave } = setUp();
    expect(autosave.getSnapshot().keptAt).toBeNull();
    type('글');
    await wait(2_000);
    expect(autosave.getSnapshot().keptAt).toBe(STORED_AT);
    await autosave.save();
    expect(autosave.getSnapshot().keptAt).toBeNull();
  });
});

// Spec 6.1, 6.5 and 14 item 79 (2026-12-06): the editor opens the saved content and offers the
// server's draft. Each hole the design review found is a case of its own.
describe('while the draft offer is unanswered', () => {
  it('sends nothing: no edit, drag, flush, retry or start sends the held content', async () => {
    const { store, autosave, type, opening } = setUp(draftTitled('초안'));
    expect(opening.notice?.kind).toBe('offer');
    expect(opening.edited.title).toBe('시험 택틱');
    await wait(60_000);
    // The backstop is the editor's; the hold still sends nothing if a change slips through.
    type('잠긴 채 바뀜');
    autosave.setDragging(true);
    autosave.setDragging(false);
    autosave.flush();
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    expect(store.row.draft).toEqual(draftTitled('초안'));
  });

  it('keeps an unreadable draft: it is not overwritten at the next autosave', async () => {
    const unreadable = { v: DRAFT_VERSION + 1, tactic: { title: '새 판' } };
    const { store, autosave, opening } = setUp(unreadable);
    expect(opening.notice?.kind).toBe('unreadable');
    autosave.setDragging(true);
    autosave.setDragging(false);
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    expect(store.row.draft).toEqual(unreadable);
  });

  it('holds again when read again with the offer, and sends when read again without one', async () => {
    const { store, autosave, type } = setUp(draftTitled('초안'));
    autosave.reloaded(store.edit(), editResponse().tactic, true);
    type('여전히 잠김');
    await wait(10_000);
    expect(store.writes()).toEqual([]);

    autosave.reloaded(store.edit(), editResponse().tactic, false);
    type('풀림');
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 풀림 @3']);
  });
});

describe('"이어서 편집"', () => {
  it('sends nothing and keeps the draft’s time, until the first edit', async () => {
    const { store, autosave, continueDraft, type, state } = setUp(draftTitled('초안'));
    continueDraft();
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    expect(state()).toEqual({ kind: 'kept' });
    expect(autosave.getSnapshot().keptAt).toBe(DRAFT_AT);

    type('초안 고침');
    await wait(2_000);
    expect(store.writes()).toEqual(['draft 초안 고침 @3']);
  });

  it('sends nothing for an old draft read in its new shape (a v1 envelope)', async () => {
    const old = { v: 1, tactic: { ...editResponse().tactic, title: '옛 초안' } };
    const { store, continueDraft, autosave } = setUp(old);
    continueDraft();
    await wait(60_000);
    expect(store.writes()).toEqual([]);
    expect(autosave.getSnapshot().keptAt).toBe(DRAFT_AT);
  });

  it('"저장된 내용 보기" holds again and sends nothing', async () => {
    const { store, autosave, continueDraft } = setUp(draftTitled('초안'));
    continueDraft();
    autosave.hold();
    autosave.changed(editResponse().tactic);
    await wait(60_000);
    expect(store.writes()).toEqual([]);
  });
});

describe('"버리기"', () => {
  it('sends one discard with the revision while held, and the hold goes', async () => {
    const { store, autosave, type } = setUp(draftTitled('초안'));
    const outcome = await autosave.discard();
    expect(outcome).toMatchObject({ kind: 'discarded', earlierSave: false });
    expect(outcome.kind === 'discarded' && outcome.saved.title).toBe('시험 택틱');
    expect(store.writes()).toEqual(['discard @3']);
    expect(store.row.draft).toBeNull();
    expect(store.row.draftSavedAt).toBeNull();

    // Unlocked: the next edit is drafted over the discard's revision.
    type('새로 씀');
    await wait(2_000);
    expect(store.writes()).toEqual(['discard @3', 'draft 새로 씀 @4']);
  });

  it('is on its way as a flag of its own, and the save waits for it', async () => {
    const { store, autosave } = setUp(draftTitled('초안'));
    store.hold();
    const outcome = autosave.discard();
    await settle();
    expect(autosave.getSnapshot().discarding).toBe(true);
    store.release();
    await outcome;
    expect(autosave.getSnapshot().discarding).toBe(false);
  });

  it('drops a draft waiting in the line, and the discard itself is never dropped', async () => {
    const { store, autosave, continueDraft, type } = setUp(draftTitled('초안'));
    continueDraft();
    store.hold();
    type('앞');
    await wait(2_000);
    type('뒤');
    await wait(2_000);
    const outcome = autosave.discard();
    // A flush, as the leave window does, comes after the discard and sends nothing.
    autosave.flush();
    await settle();
    store.release();
    expect((await outcome).kind).toBe('discarded');
    await wait(60_000);
    expect(store.writes()).toEqual(['draft 앞 @3', 'discard @4']);
    expect(store.row.draft).toBeNull();
  });

  it('sends no draft while it is on its way, though a draft before it lands and edits go on', async () => {
    const { store, autosave, continueDraft, type } = setUp(draftTitled('초안'));
    continueDraft();
    store.hold();
    type('앞');
    await wait(2_000);
    const outcome = autosave.discard();
    type('버릴 편집');
    await wait(5_000);
    autosave.flush();
    store.release();
    expect((await outcome).kind).toBe('discarded');
    await wait(60_000);
    expect(store.writes()).toEqual(['draft 앞 @3', 'discard @4']);
    expect(store.row.draft).toBeNull();
  });

  it('ends as failed after about 15 seconds without an answer: nothing changed, still held', async () => {
    const { store, autosave, type } = setUp(draftTitled('초안'));
    store.hold();
    const outcome = autosave.discard();
    await wait(DISCARD_TIMEOUT_MS - 1);
    expect(autosave.getSnapshot().discarding).toBe(true);
    await wait(1);
    expect(await outcome).toEqual({ kind: 'failed' });
    expect(autosave.getSnapshot().discarding).toBe(false);
    type('여전히 잠김');
    await wait(120_000);
    expect(store.writes()).toEqual(['discard @3']);
  });

  it('ends as failed on a server error, with no retry', async () => {
    const { store, autosave } = setUp(draftTitled('초안'));
    store.troubles.push(500);
    expect(await autosave.discard()).toEqual({ kind: 'failed' });
    await wait(120_000);
    expect(store.writes()).toEqual(['discard @3']);
    expect(store.row.draft).toEqual(draftTitled('초안'));
  });

  it('after one that landed unanswered, judges the 409 its own and is done with no third send', async () => {
    const { store, autosave } = setUp(draftTitled('초안'));
    store.troubles.push('lost');
    expect(await autosave.discard()).toEqual({ kind: 'failed' });
    expect(store.row.draft).toBeNull();

    const outcome = await autosave.discard();
    expect(outcome).toMatchObject({ kind: 'discarded', earlierSave: false });
    expect(store.writes()).toEqual(['discard @3', 'discard @3']);
    expect(store.reads()).toBe(1);
  });

  it('after a draft of its own landed unanswered, sends the discard again with the new revision', async () => {
    const { store, autosave, continueDraft, type } = setUp(draftTitled('초안'));
    continueDraft();
    store.troubles.push('lost');
    type('잃은 답');
    await wait(2_000);
    expect(store.row.draft).toEqual(draftTitled('잃은 답'));

    const outcome = await autosave.discard();
    expect(outcome).toMatchObject({ kind: 'discarded', earlierSave: false });
    expect(store.writes()).toEqual(['draft 잃은 답 @3', 'discard @3', 'discard @4']);
    expect(store.row.draft).toBeNull();
    // The 10 seconds' retry of the lost draft is gone with it.
    await wait(60_000);
    expect(store.writes()).toHaveLength(3);
  });

  it('after a save of its own landed unanswered, says so and gives the new saved content', async () => {
    const { store, autosave, continueDraft, type, told } = setUp(draftTitled('초안'));
    continueDraft();
    type('저장한 글');
    store.troubles.push('lost');
    expect((await autosave.save()).kind).toBe('failed');

    const outcome = await autosave.discard();
    expect(outcome).toMatchObject({ kind: 'discarded', earlierSave: true });
    expect(outcome.kind === 'discarded' && outcome.saved.title).toBe('저장한 글');
    expect(store.writes()).toEqual(['save 저장한 글 @3', 'discard @3']);
    expect(told.synced).toHaveLength(1);
  });

  it('runs the check first when the check after a 409 had not read the tactic', async () => {
    const { store, autosave, continueDraft, type, state } = setUp(draftTitled('초안'));
    continueDraft();
    store.troubles.push('lost');
    type('잃은 답');
    await wait(2_000);
    // The retry meets the 409, and the check cannot read the tactic.
    store.readTroubles.push('offline', 'offline', 'offline', 'offline');
    await wait(10_000 + 10_000 + 30_000 + 60_000);
    expect(state()).toEqual({ kind: 'unmatched' });

    const outcome = await autosave.discard();
    expect(outcome.kind).toBe('discarded');
    expect(store.writes()).toEqual(['draft 잃은 답 @3', 'draft 잃은 답 @3', 'discard @4']);
    expect(store.row.draft).toBeNull();
  });

  it('after someone else’s write, says conflict and leaves the server’s draft alone', async () => {
    const { store, autosave, told } = setUp(draftTitled('초안'));
    store.row.draft = draftTitled('다른 탭');
    store.row.revision = 5;
    expect(await autosave.discard()).toEqual({ kind: 'conflict' });
    expect(told.conflicts).toBe(1);
    expect(store.row.draft).toEqual(draftTitled('다른 탭'));
    expect(store.writes()).toEqual(['discard @3']);
  });

  it('ends the session on a 401, the draft untouched', async () => {
    const { store, autosave } = setUp(draftTitled('초안'));
    store.troubles.push({ status: 401, code: 'unauthenticated' });
    expect(await autosave.discard()).toEqual({ kind: 'ended' });
    expect(store.row.draft).toEqual(draftTitled('초안'));
  });

  it.each([
    [{ status: 404, code: 'tacticNotFound' }, 'notFound'],
    [{ status: 403, code: 'notAuthor' }, 'notAuthor'],
  ])('says the tactic is gone on %o', async (trouble, why) => {
    const { store, autosave } = setUp(draftTitled('초안'));
    store.troubles.push(trouble);
    expect(await autosave.discard()).toEqual({ kind: 'gone', why });
  });

  it('sends the discard after an automatic draft of an editor opened with none', async () => {
    const { store, autosave, type, state } = setUp();
    type('자동 초안');
    await wait(2_000);
    expect(state()).toEqual({ kind: 'kept' });
    expect(store.row.draft).toEqual(draftTitled('자동 초안'));
    // Read by the discard only after a 409's check, which reads it from the server again: no
    // answer of the store tells a stale flag apart today, so the flag itself is looked at.
    // biome-ignore lint/complexity/useLiteralKeys: bracket access type-checks the private name.
    expect(autosave['serverHasDraft']).toBe(true);

    const outcome = await autosave.discard();
    expect(outcome).toMatchObject({ kind: 'discarded', earlierSave: false });
    expect(store.writes()).toEqual(['draft 자동 초안 @3', 'discard @4']);
    expect(store.row.draft).toBeNull();
  });

  it('is one flow for presses while it is on its way', async () => {
    const { store, autosave } = setUp(draftTitled('초안'));
    store.hold();
    const one = autosave.discard();
    const two = autosave.discard();
    store.release();
    expect(await one).toBe(await two);
    expect(store.writes()).toEqual(['discard @3']);
  });
});
