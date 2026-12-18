import {
  ApiError,
  type DiscardDraftResponse,
  discardTacticDraft,
  type SaveDraftResponse,
  type SaveTacticResponse,
  saveTactic,
  saveTacticDraft,
  type TacticContent,
} from '../../api';

// The tactic's writes in a line (plan step 8, section 4.4; spec 6.5 "쓰기 요청"): one at a time,
// each with the revision the answer before it gave. The save and (step 9, plan 4.3)
// the automatic draft go through the same line, and so does the draft discard ("버리기", from
// 2026-12-06). At most one draft waits; a newer draft, a save or a discard drops it. A
// discard is never dropped or replaced: it waits only behind the writes queued before it (spec
// 6.5). The line also remembers the writes it sent without hearing that they landed, which tells
// after a 409 whether the other write was the editor's own (autosave.ts).

/** A write the line remembers until an answer says what the server holds. */
export type SentWrite =
  | { kind: 'save'; content: TacticContent }
  | { kind: 'draft'; draft: unknown }
  /** A draft discard: what it leaves on the server is no draft. */
  | { kind: 'discard' };

/**
 * One write: sends with [revision] and gives its result and the revision after it. [write] is what
 * it puts on the server.
 */
export type WriteJob<T> = {
  (revision: number): Promise<{ result: T; revision: number }>;
  write?: SentWrite;
};

/**
 * A write that was not sent, because the line does not know the tactic's revision any more: a
 * write before it got a conflict (409), or the editor read the tactic again after the write was
 * queued. Sending it with the old revision would be refused at best, or write
 * over the content the editor read again at worst, so the line drops it.
 */
export class StaleRevisionError extends Error {
  constructor() {
    super('The revision of this write is not known any more.');
    this.name = 'StaleRevisionError';
  }
}

/** A draft that was not sent: a newer draft, a save or a discard came while it waited. */
export class DroppedDraftError extends Error {
  constructor() {
    super('This draft was not sent.');
    this.name = 'DroppedDraftError';
  }
}

/**
 * Whether the line's revision is surely old: a conflict (409). Any other failure keeps it, so the
 * editor can save again ("잠시 뒤 다시 저장", plan 4.5). A refusal (400, 401, 403, 404) wrote
 * nothing. A 5xx, no answer, or an answer that does not read may have written all the same; then
 * the next save goes with the old revision and the server's revision check answers it with a 409,
 * so nothing is written over.
 */
function revisionIsOld(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

/**
 * Whether the server surely did not take this write: a refusal (4xx). A 409 is left out: the list
 * stays as it is for the check that follows it (plan step 9, 4.3 "이어 가기").
 */
function wroteNothing(error: unknown): boolean {
  return (
    error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 409
  );
}

/** The tactic's write line, from the revision the editor read. */
export class WriteQueue {
  private known: number | null;
  /** Grows when the revision stops being known or is set again: writes queued before go stale. */
  private generation = 0;
  private tail: Promise<unknown> = Promise.resolve();
  /** Saves and discards queued or on their way. A draft does not count: "저장" stays on. */
  private pending = 0;
  /** The draft waiting for its turn, at most one. */
  private waitingDraft: { dropped: boolean } | null = null;
  private sent: SentWrite[] = [];
  /** Whether a write is on its way, without its answer yet. */
  private onItsWay = false;
  private readonly listeners = new Set<() => void>();

  constructor(revision: number) {
    this.known = revision;
  }

  /** The revision the next write goes with, or null when it is not known. */
  get revision(): number | null {
    return this.known;
  }

  /** Whether a save or a discard is queued or on its way (the save button is off then, plan 4.4). */
  get busy(): boolean {
    return this.pending > 0;
  }

  /**
   * The saves and drafts sent since the last answer with a new revision and not refused: any of
   * them may be on the server without the editor having heard.
   */
  get unacknowledged(): readonly SentWrite[] {
    return this.sent;
  }

  /** Whether a write is on its way: one queued now waits for its answer. */
  get sending(): boolean {
    return this.onItsWay;
  }

  /**
   * Sends [job] at once, past the write on its way, with the revision that write leaves when it
   * lands (each write raises it by one): the page is going away and the line would never send it.
   * When that write has not landed first, the server answers 409 and writes nothing. The answer
   * is not waited for.
   */
  sendAhead(job: WriteJob<unknown>): void {
    if (this.known === null) return;
    if (job.write) this.sent = [...this.sent, job.write];
    job(this.known + 1).catch(() => undefined);
  }

  /** Forgets them, once the check after a 409 has its verdict. */
  forget(): void {
    this.sent = [];
  }

  /** Calls [listener] when [busy] or [revision] changes; gives the function that stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * The revision of the tactic as the editor read it again ("다시 불러오기", or the check after a
   * 409). The writes queued before it are dropped: they carry content of before.
   */
  reset(revision: number): void {
    this.known = revision;
    this.generation += 1;
    this.sent = [];
    this.notify();
  }

  /**
   * Sends [job] once the writes before it have their answers. Fails with [StaleRevisionError],
   * without sending, when the revision is not known by then; with [DroppedDraftError] for a draft
   * that something newer took the place of; with the job's own error when it fails.
   */
  enqueue<T>(job: WriteJob<T>): Promise<T> {
    const generation = this.generation;
    const isDraft = job.write?.kind === 'draft';
    const entry = { dropped: false };
    if (job.write) {
      if (this.waitingDraft) this.waitingDraft.dropped = true;
      this.waitingDraft = isDraft ? entry : null;
    }
    const counted = isDraft ? 0 : 1;
    this.pending += counted;
    this.notify();
    const send = async (): Promise<T> => {
      if (this.waitingDraft === entry) this.waitingDraft = null;
      if (entry.dropped) throw new DroppedDraftError();
      const revision = this.known;
      if (revision === null || generation !== this.generation) throw new StaleRevisionError();
      const write = job.write;
      if (write) this.sent = [...this.sent, write];
      this.onItsWay = true;
      try {
        const answer = await job(revision);
        this.known = answer.revision;
        // Only an answer with a new revision empties the list.
        this.sent = [];
        return answer.result;
      } catch (error) {
        if (wroteNothing(error)) this.sent = this.sent.filter((each) => each !== write);
        if (revisionIsOld(error)) {
          this.known = null;
          this.generation += 1;
        }
        throw error;
      } finally {
        this.onItsWay = false;
      }
    };
    const run = async (): Promise<T> => {
      try {
        return await send();
      } finally {
        // Before the caller hears the answer, so the screen is not busy when it shows it.
        this.pending -= counted;
        this.notify();
      }
    };
    const result = this.tail.then(run);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }
}

/** A save of the whole [content] (`PUT /tactics/{publicId}`): its answer's revision goes on. */
export function saveJob(publicId: string, content: TacticContent): WriteJob<SaveTacticResponse> {
  const job: WriteJob<SaveTacticResponse> = async (revision) => {
    const saved = await saveTactic(publicId, { revision, tactic: content });
    return { result: saved, revision: saved.revision };
  };
  job.write = { kind: 'save', content };
  return job;
}

/** An automatic draft (`PUT /tactics/{publicId}/draft`): [draft] as it is. */
export function draftJob(
  publicId: string,
  draft: Record<string, unknown>,
): WriteJob<SaveDraftResponse> {
  const job: WriteJob<SaveDraftResponse> = async (revision) => {
    const kept = await saveTacticDraft(publicId, { revision, draft: draft as never });
    return { result: kept, revision: kept.revision };
  };
  job.write = { kind: 'draft', draft };
  return job;
}

/** How long a draft discard waits for its answer before it counts as unanswered (14 item 79). */
export const DISCARD_TIMEOUT_MS = 15_000;

/** The discard's own error when its answer did not come in time. It may still land. */
export class NoAnswerError extends Error {
  constructor() {
    super('The draft discard got no answer in time.');
    this.name = 'NoAnswerError';
  }
}

/**
 * Empties the server's draft (`DELETE /tactics/{publicId}/draft`, spec 8). An answer that does
 * not come within [DISCARD_TIMEOUT_MS] ends the request with [NoAnswerError], so that the line
 * goes on; the line keeps it among the writes that may have landed.
 */
export function discardJob(publicId: string): WriteJob<DiscardDraftResponse> {
  const job: WriteJob<DiscardDraftResponse> = async (revision) => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort();
        reject(new NoAnswerError());
      }, DISCARD_TIMEOUT_MS);
    });
    try {
      const answer = await Promise.race([
        discardTacticDraft(publicId, revision, controller.signal),
        late,
      ]);
      return { result: answer, revision: answer.revision };
    } finally {
      clearTimeout(timer);
    }
  };
  job.write = { kind: 'discard' };
  return job;
}
