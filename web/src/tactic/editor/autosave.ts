import type { TacticError } from '../../api';
import {
  ApiError,
  fetchTacticForEdit,
  type TacticContent,
  type TacticEditResponse,
} from '../../api';
import { draftOf, startingContent } from './draftReader';
import { sameContent } from './edit';
import { dropGonePictures } from './pictures';
import {
  DroppedDraftError,
  discardJob,
  draftJob,
  StaleRevisionError,
  saveJob,
  type WriteQueue,
} from './writeQueue';

// The automatic draft and everything that goes with writing the tactic (plan step 9, section 4.3):
// when the draft is sent, what a failure does, and, after a 409, the check whether the other write
// was the editor's own ("이어 가기"). It knows nothing of the screen: the editor gives it the
// content at every change and reads its snapshot.
//
// From 2026-12-06 (spec 6.1, 6.5, 14 item 79) the editor opens the saved content and offers the
// server's draft. While the offer is unanswered the draft is held: nothing is sent at all.
// "이어서 편집" ([continueWith]) sends nothing either; "버리기" ([discard]) empties the server's
// draft and counts as done only when the server surely holds none.

/** Sent when the content has not changed for this long. */
export const IDLE_MS = 2_000;
/** Sent this long after the first change not sent, however long the editing goes on. */
export const MAX_WAIT_MS = 10_000;
/** The waits before a failed draft, or a failed check after a 409, is tried again. */
export const RETRY_MS = [10_000, 30_000, 60_000] as const;

/** The longest wait a 429 sets for the automatic draft (review of PR 247). */
const MAX_LIMITED_SECONDS = 3600;

/** Where the automatic draft stands (direction.md 5.8 "자동 임시저장과 초안", the second line). */
export type DraftState =
  /** The server holds the content: as the draft, or, with nothing to keep, as saved. */
  | { kind: 'kept' }
  /** A change waits for its time. */
  | { kind: 'waiting' }
  | { kind: 'sending' }
  /** The server refused this content: it is not sent again. */
  | { kind: 'rejected'; tooLarge: boolean }
  /** No answer or a server error: sent again after [seconds]. */
  | { kind: 'retrying'; seconds: number }
  /** Over the write limits (429, spec 11.4): sent again after the server's [seconds]. */
  | { kind: 'limited'; seconds: number }
  /** Every retry failed: the next change starts again. */
  | { kind: 'gaveUp' }
  /** After a 409 the tactic could not be read: whose write it was is not known yet. */
  | { kind: 'unmatched' }
  /** Someone else wrote, or the tactic is not ours or gone: no more drafts. */
  | { kind: 'stopped' };

export type AutosaveSnapshot = {
  draft: DraftState;
  /** A pressed save is on its way (not while it waits to read the tactic again). */
  saving: boolean;
  /** A draft discard ("버리기") is on its way, its check after a 409 included. */
  discarding: boolean;
  /** When the server's draft was written, or null when the server has none. */
  keptAt: string | null;
};

export type SaveOutcome =
  /**
   * [content] is what the server holds now: [sent], with the title the server stored and without
   * the removed pictures it [dropped]. An empty title is stored as "{boss name} 택틱" (spec 8), and
   * a removed picture is no picture (card pictures plan 3.1), so the two differ in those only.
   */
  | {
      kind: 'saved';
      content: TacticContent;
      sent: TacticContent;
      updatedAt: string;
      dropped: readonly string[];
    }
  | { kind: 'rejected'; content: TacticContent; errors: readonly TacticError[] }
  | { kind: 'conflict' }
  /** [retryAfter]: over the write limits (429), the seconds the server said to wait. */
  | { kind: 'failed'; retryAfter?: number }
  | { kind: 'ended' }
  | { kind: 'gone'; why: 'notAuthor' | 'notFound' };

export type SavedOutcome = Extract<SaveOutcome, { kind: 'saved' }>;

/**
 * How a draft discard went (14 item 79):
 * - `discarded`: the server holds no draft. [saved] is the saved content it holds, which the editor
 *   now shows, and [savedAt] when it was saved; [earlierSave] says a save of this editor had landed
 *   unanswered and changed it;
 * - `conflict`: someone else wrote the tactic, and nothing was discarded;
 * - `failed`: no answer, a server error, a refusal or a write in the way: nothing changed.
 */
export type DiscardOutcome =
  | { kind: 'discarded'; saved: TacticContent; savedAt: string; earlierSave: boolean }
  | { kind: 'conflict' }
  /** [retryAfter]: as the save's. */
  | { kind: 'failed'; retryAfter?: number }
  | { kind: 'ended' }
  | { kind: 'gone'; why: 'notAuthor' | 'notFound' };

/**
 * Whose write the editor met: `save`, someone else saved the tactic (its saved content or its
 * `updatedAt` changed); `draft`, someone else only wrote or discarded the draft, which leaves both
 * as they were (TacticService).
 */
export type ForeignWrite = 'save' | 'draft';

/** What the check after a 409 found. */
type Verdict = 'mine' | 'foreign' | 'unmatched' | 'ended' | 'notAuthor' | 'notFound';

export type AutosaveOptions = {
  publicId: string;
  queue: WriteQueue;
  /** The tactic as the editor read it. */
  response: TacticEditResponse;
  /** The content the editor opens with. */
  content: TacticContent;
  /** Whether the editor opens with the draft offered and nothing may be sent (spec 6.1). */
  held?: boolean;
  /**
   * A save of ours had landed without an answer: [saved] is what the server holds now, saved at
   * [savedAt].
   */
  onSynced: (saved: TacticContent, savedAt: string) => void;
  /**
   * "저장" landed. Called before the snapshot's `saving` turns false, so that the editor shows the
   * saved content in the same render: a listener of the snapshot renders at once, before the
   * caller of save() goes on, and would otherwise show the edits as unsaved for one render, which
   * the bar's live region then says (direction.md 5.8).
   */
  onSaved?: (outcome: SavedOutcome) => void;
  /** Someone else wrote the tactic: saved it, or only wrote or discarded its draft. */
  onConflict: (by: ForeignWrite) => void;
  /** The server said 401. */
  onSessionEnded: () => void;
};

export class Autosave {
  private readonly options: AutosaveOptions;
  private content: TacticContent;
  /** The saved content as the server holds it, as far as the editor knows. */
  private serverSaved!: TacticContent;
  /** When the server saved [serverSaved]. */
  private serverSavedAt!: string;
  /** The server's draft, or, without one, the draft the saved content would be. */
  private target: unknown;
  private targetAt: string | null = null;
  /** Whether the server holds a draft, as far as the editor knows. */
  private serverHasDraft = false;

  /** What the last check after a 409 that found someone else's write found. */
  private foreign: ForeignWrite = 'save';

  private phase: 'open' | 'resuming' | 'unmatched' | 'foreign' | 'stopped' = 'open';
  private running = false;
  private dragging = false;
  /** The draft offer is unanswered: nothing is sent. */
  private held: boolean;
  private discardFlow: Promise<DiscardOutcome> | null = null;
  /** The timer of the next draft, and when the first change it will carry came. */
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstChangeAt: number | null = null;
  private retry: {
    timer: ReturnType<typeof setTimeout>;
    seconds: number;
    limited: boolean;
  } | null = null;
  private failures = 0;
  private gaveUp = false;
  private rejected: { draft: unknown; tooLarge: boolean } | null = null;
  /** The newest draft queued or on its way. */
  private pending: unknown = null;

  private saveFlow: Promise<SaveOutcome> | null = null;
  private resumption: Promise<Verdict> | null = null;
  /** Whether the check after a 409 has failed to read the tactic at least once. */
  private readFailed = false;
  /** Ends the wait before the check reads again; null while it is not waiting. */
  private wake: (() => void) | null = null;

  private snapshot: AutosaveSnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(options: AutosaveOptions) {
    this.options = options;
    this.content = options.content;
    this.held = options.held ?? false;
    this.adopt(options.response);
    this.snapshot = this.look();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): AutosaveSnapshot => this.snapshot;

  /** Whose write the last conflict met: read when a save or a draft ends in `conflict`. */
  get foreignWrite(): ForeignWrite {
    return this.foreign;
  }

  start(): void {
    this.running = true;
    if (this.firstChangeAt !== null) this.schedule();
  }

  /** The editor is gone: nothing more is sent by itself. A write already queued still goes. */
  stop(): void {
    this.running = false;
    this.clearTimers();
    this.wake?.();
  }

  /** The content after a change. */
  changed(content: TacticContent): void {
    if (content === this.content) return;
    this.content = content;
    if (this.gaveUp) {
      this.gaveUp = false;
      this.failures = 0;
    }
    if (!this.running) this.firstChangeAt ??= Date.now();
    this.schedule();
  }

  /** While a card or a block is dragged nothing is sent (plan step 9, 4.3). */
  setDragging(dragging: boolean): void {
    this.dragging = dragging;
    this.schedule();
  }

  /** Sends the content now, if the server does not hold it: leaving the editor. */
  flush(): void {
    this.wake?.();
    // Over the write limits: the wait the server asked for stands.
    if (this.retry?.limited) return;
    if (this.retry) this.clearRetry();
    this.send();
  }

  /**
   * The page goes away (pagehide). With a write on its way, a draft queued behind it would never
   * start: the newest draft goes at once, past it ([WriteQueue.sendAhead]).
   */
  leave(): void {
    const { queue } = this.options;
    if (!queue.sending) {
      this.flush();
      return;
    }
    this.clearTimer();
    const draft = draftOf(this.content);
    // Not [nothingToSend]: a draft that only waits in the line (flushed on beforeunload) counts.
    if (this.retry?.limited || !this.maySend() || this.serverHolds(draft)) return;
    queue.sendAhead(draftJob(this.options.publicId, draft));
  }

  /**
   * "저장": the whole content, after the drafts on their way. A draft not sent yet is dropped.
   * Pressed again while one is out, it is the same save; while that one waits to read the tactic
   * again after a 409, the read is tried at once. A save that landed is told to `onSaved` before
   * the snapshot stops saying "saving".
   */
  save(): Promise<SaveOutcome> {
    this.wake?.();
    if (this.saveFlow) return this.saveFlow;
    const flow = this.runSave()
      .then((outcome) => {
        if (outcome.kind === 'saved') this.options.onSaved?.(outcome);
        return outcome;
      })
      .finally(() => {
        this.saveFlow = null;
        this.schedule();
      });
    this.saveFlow = flow;
    this.update();
    return flow;
  }

  /**
   * "이어서 편집", or a draft opened directly: [draft], the server's draft as the editor read it,
   * is the content now. Nothing is sent until it changes: the server holds it already.
   */
  continueWith(draft: TacticContent): void {
    this.held = false;
    this.content = draft;
    this.target = draftOf(draft);
    this.firstChangeAt = null;
    this.schedule();
  }

  /** "저장된 내용 보기": back to the offer, before any edit. Nothing is sent from now on. */
  hold(): void {
    this.held = true;
    this.clearTimers();
    this.firstChangeAt = null;
    this.update();
  }

  /**
   * "버리기": empties the server's draft (spec 8 `DELETE /tactics/{publicId}/draft`). Nothing else
   * is sent or flushed until it ends; a draft not sent yet is dropped. It counts as done only when
   * the server holds no draft: after a 409 that proves to be this editor's own write it looks at
   * the tactic read again and, if the draft is still there, sends again with the new revision.
   */
  discard(): Promise<DiscardOutcome> {
    this.wake?.();
    if (this.discardFlow) return this.discardFlow;
    this.clearTimers();
    this.firstChangeAt = null;
    const flow = this.runDiscard().finally(() => {
      this.discardFlow = null;
      this.schedule();
    });
    this.discardFlow = flow;
    this.update();
    return flow;
  }

  /** The editor read the tactic again ("다시 불러오기") and now holds [content]. */
  reloaded(response: TacticEditResponse, content: TacticContent, held = false): void {
    this.options.queue.reset(response.revision);
    this.adopt(response);
    this.content = content;
    this.held = held;
    this.phase = 'open';
    this.rejected = null;
    this.gaveUp = false;
    this.failures = 0;
    this.firstChangeAt = null;
    this.clearTimers();
    this.update();
  }

  private adopt(response: TacticEditResponse): void {
    this.serverSaved = response.tactic;
    this.serverSavedAt = response.updatedAt;
    const draft = response.draft ?? null;
    this.target = draft ?? draftOf(startingContent(response.tactic));
    this.targetAt = draft === null ? null : (response.draftSavedAt ?? null);
    this.serverHasDraft = draft !== null;
  }

  /** Whether there is nothing a draft would add. */
  private nothingToSend(): boolean {
    const draft = draftOf(this.content);
    if (this.rejected && sameContent(draft, this.rejected.draft)) return true;
    if (this.pending !== null) return sameContent(draft, this.pending);
    return this.serverHolds(draft);
  }

  /**
   * Whether the server surely holds [draft]. Not while a write is unanswered for: it may have
   * landed, so going back to the content of before it has to be sent too.
   */
  private serverHolds(draft: unknown): boolean {
    return this.options.queue.unacknowledged.length === 0 && sameContent(draft, this.target);
  }

  private maySend(): boolean {
    return (
      this.running &&
      this.phase === 'open' &&
      this.saveFlow === null &&
      this.discardFlow === null &&
      !this.held &&
      !this.dragging
    );
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  private clearRetry(): void {
    if (this.retry) clearTimeout(this.retry.timer);
    this.retry = null;
  }

  private clearTimers(): void {
    this.clearTimer();
    this.clearRetry();
  }

  private schedule(): void {
    this.clearTimer();
    // A retry that waits carries whatever the content is by then.
    if (this.maySend() && !this.retry && !this.gaveUp) {
      if (this.nothingToSend()) {
        this.firstChangeAt = null;
      } else {
        const now = Date.now();
        this.firstChangeAt ??= now;
        const wait = Math.max(0, Math.min(IDLE_MS, this.firstChangeAt + MAX_WAIT_MS - now));
        this.timer = setTimeout(() => this.send(), wait);
      }
    }
    this.update();
  }

  private send(): void {
    this.clearTimer();
    if (!this.maySend()) return;
    this.firstChangeAt = null;
    if (this.nothingToSend()) {
      this.update();
      return;
    }
    const draft = draftOf(this.content);
    this.pending = draft;
    this.update();
    this.options.queue.enqueue(draftJob(this.options.publicId, draft)).then(
      (answer) => {
        if (this.pending === draft) this.pending = null;
        this.target = draft;
        this.targetAt = answer.draftSavedAt;
        this.serverHasDraft = true;
        this.failures = 0;
        this.gaveUp = false;
        this.rejected = null;
        // A draft before this one may have failed and set a wait: the server has the newer one.
        this.clearRetry();
        this.schedule();
      },
      (error: unknown) => this.failed(draft, error),
    );
  }

  private failed(draft: unknown, error: unknown): void {
    if (this.pending === draft) this.pending = null;
    // Not sent at all: whatever took its place sends what there is. Not a failure.
    if (error instanceof DroppedDraftError || error instanceof StaleRevisionError) {
      this.update();
      return;
    }
    const status = error instanceof ApiError ? error.status : null;
    if (status === 409) {
      void this.resume();
    } else if (status === 401) {
      this.phase = 'stopped';
      this.options.onSessionEnded();
    } else if (error instanceof ApiError && status === 400) {
      const tooLarge = error.errors.some((each) => each.reason === 'tooLarge');
      this.rejected = { draft, tooLarge };
      this.schedule();
      return;
    } else if (status === 404 || (error instanceof ApiError && error.code === 'notAuthor')) {
      // The screen stays, with the edits on it: "저장" says what became of the tactic.
      this.phase = 'stopped';
    } else if (
      status === 429 &&
      this.running &&
      this.saveFlow === null &&
      this.discardFlow === null
    ) {
      // Over the write limits: wait as the server says, not counted as a failure.
      this.clearTimers();
      // At most an hour: a wrong header cannot stop the drafts for longer.
      const seconds = Math.min((error as ApiError).retryAfter ?? 60, MAX_LIMITED_SECONDS);
      const timer = setTimeout(() => {
        this.retry = null;
        this.send();
      }, seconds * 1000);
      this.retry = { timer, seconds, limited: true };
    } else if (this.running && this.saveFlow === null && this.discardFlow === null) {
      // Also the wait an earlier draft's failure set: there is only ever one.
      this.clearTimers();
      if (this.failures < RETRY_MS.length) {
        const wait = RETRY_MS[this.failures];
        this.failures += 1;
        const timer = setTimeout(() => {
          this.retry = null;
          this.send();
        }, wait);
        this.retry = { timer, seconds: wait / 1000, limited: false };
      } else {
        this.failures = 0;
        this.gaveUp = true;
      }
    }
    this.update();
  }

  private async runSave(): Promise<SaveOutcome> {
    this.clearTimers();
    this.failures = 0;
    this.gaveUp = false;
    this.firstChangeAt = null;
    // Let save() keep this flow before anything below looks for it.
    await Promise.resolve();
    // A save that met a 409 goes again once the write in the way proved to be our own. Bounded, so
    // that a server that keeps answering 409 cannot hold the screen in a circle.
    for (let turn = 0; turn < 3; turn += 1) {
      if (this.phase === 'resuming' || this.phase === 'unmatched') {
        const verdict = await this.resume();
        if (verdict !== 'mine') return outcomeOf(verdict);
      }
      const content = this.content;
      try {
        const answer = await this.options.queue.enqueue(saveJob(this.options.publicId, content));
        const titled =
          answer.title === content.title ? content : { ...content, title: answer.title };
        const dropped = answer.droppedPictureIds;
        const stored =
          dropped.length === 0
            ? titled
            : dropGonePictures(titled, (id) => !dropped.includes(id)).content;
        this.serverSaved = stored;
        this.serverSavedAt = answer.updatedAt;
        this.target = draftOf(stored);
        this.targetAt = null;
        this.serverHasDraft = false;
        this.rejected = null;
        return {
          kind: 'saved',
          content: stored,
          sent: content,
          updatedAt: answer.updatedAt,
          dropped,
        };
      } catch (error: unknown) {
        const stale = error instanceof StaleRevisionError;
        if (stale || (error instanceof ApiError && error.status === 409)) {
          if (this.phase === 'foreign') return { kind: 'conflict' };
          // Queued before the check set the line again: send it once more.
          if (stale && this.phase === 'open' && this.options.queue.revision !== null) continue;
          const verdict = await this.resume();
          if (verdict !== 'mine') return outcomeOf(verdict);
        } else if (error instanceof ApiError && error.code === 'unauthenticated') {
          return { kind: 'ended' };
        } else if (error instanceof ApiError && error.code === 'tacticRejected') {
          return { kind: 'rejected', content, errors: error.errors };
        } else if (error instanceof ApiError && error.code === 'notAuthor') {
          return { kind: 'gone', why: 'notAuthor' };
        } else if (error instanceof ApiError && error.status === 404) {
          return { kind: 'gone', why: 'notFound' };
        } else {
          return failedOutcome(error);
        }
      }
    }
    return { kind: 'failed' };
  }

  private async runDiscard(): Promise<DiscardOutcome> {
    // Let discard() keep this flow before anything below looks for it.
    await Promise.resolve();
    const savedBefore = this.serverSaved;
    const settled = (): DiscardOutcome | null => {
      if (this.serverHasDraft) return null;
      return this.discarded(!sameContent(this.serverSaved, savedBefore));
    };
    // Bounded as the save is: a server that keeps answering 409 cannot hold the screen in a circle.
    for (let turn = 0; turn < 3; turn += 1) {
      if (this.phase === 'resuming' || this.phase === 'unmatched') {
        const verdict = await this.resume();
        if (verdict !== 'mine') return discardOutcomeOf(verdict);
        const done = settled();
        if (done) return done;
      }
      const closed = this.closedOutcome();
      if (closed) return closed;
      try {
        await this.options.queue.enqueue(discardJob(this.options.publicId));
        this.serverHasDraft = false;
        return this.discarded(!sameContent(this.serverSaved, savedBefore));
      } catch (error: unknown) {
        const stale = error instanceof StaleRevisionError;
        if (stale || (error instanceof ApiError && error.status === 409)) {
          if (this.phase === 'foreign') return { kind: 'conflict' };
          // Queued before the check set the line again: send it once more.
          if (stale && this.phase === 'open' && this.options.queue.revision !== null) continue;
          const verdict = await this.resume();
          if (verdict !== 'mine') return discardOutcomeOf(verdict);
          const done = settled();
          if (done) return done;
        } else if (error instanceof ApiError && error.status === 401) {
          return { kind: 'ended' };
        } else if (error instanceof ApiError && error.code === 'notAuthor') {
          return { kind: 'gone', why: 'notAuthor' };
        } else if (error instanceof ApiError && error.status === 404) {
          return { kind: 'gone', why: 'notFound' };
        } else {
          // No answer, a server error, a refusal, or a write dropped: nothing changed on screen.
          return failedOutcome(error);
        }
      }
    }
    return { kind: 'failed' };
  }

  /** Why nothing can be written now, or null when the line is open. */
  private closedOutcome(): DiscardOutcome | null {
    if (this.phase === 'open') return null;
    return { kind: this.phase === 'foreign' ? 'conflict' : 'failed' };
  }

  /** The server holds no draft: the saved content is the content, and nothing is held. */
  private discarded(earlierSave: boolean): DiscardOutcome {
    const saved = startingContent(this.serverSaved);
    this.held = false;
    this.content = saved;
    this.target = draftOf(saved);
    this.targetAt = null;
    this.serverHasDraft = false;
    this.rejected = null;
    this.failures = 0;
    this.gaveUp = false;
    this.clearRetry();
    return { kind: 'discarded', saved, savedAt: this.serverSavedAt, earlierSave };
  }

  /** "이어 가기": one at a time, shared by whoever met the 409. */
  private resume(): Promise<Verdict> {
    if (this.resumption) return this.resumption;
    this.phase = 'resuming';
    this.readFailed = false;
    this.clearTimers();
    this.firstChangeAt = null;
    const resumption = this.readAndJudge().finally(() => {
      this.resumption = null;
      this.schedule();
    });
    this.resumption = resumption;
    this.update();
    return resumption;
  }

  private async readAndJudge(): Promise<Verdict> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return this.judge(await fetchTacticForEdit(this.options.publicId));
      } catch (error: unknown) {
        if (error instanceof ApiError && error.status === 401) {
          this.phase = 'stopped';
          this.options.onSessionEnded();
          return 'ended';
        }
        if (error instanceof ApiError && (error.code === 'notAuthor' || error.status === 404)) {
          this.phase = 'stopped';
          return error.status === 404 ? 'notFound' : 'notAuthor';
        }
        this.readFailed = true;
        if (attempt < RETRY_MS.length && this.running) await this.wait(RETRY_MS[attempt]);
        if (attempt >= RETRY_MS.length || !this.running) {
          // The list of sent writes and the line stay as they are: "저장" starts the check again.
          this.phase = 'unmatched';
          return 'unmatched';
        }
      }
    }
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.wake = null;
        this.update();
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.wake = done;
      this.update();
    });
  }

  /**
   * Whether the tactic as it is now can be what our unanswered writes left: then the line goes on
   * from its revision. Else someone else wrote it.
   */
  private judge(fresh: TacticEditResponse): Verdict {
    const sent = this.options.queue.unacknowledged;
    const drafts = sent.flatMap((each) => (each.kind === 'draft' ? [each.draft] : []));
    const saves = sent.flatMap((each) => (each.kind === 'save' ? [each.content] : []));
    const draft = fresh.draft ?? null;
    // sameContent takes a null item and a missing one as the same: the server writes no nulls. A
    // save sent with an empty title landed with the name the server gave it (spec 8).
    const isSentSave = saves.some((each) =>
      sameContent(
        fresh.tactic,
        each.title.trim() === '' ? { ...each, title: fresh.tactic.title } : each,
      ),
    );
    // A discard of ours that landed leaves no draft (from 2026-12-06).
    const sentDiscard = sent.some((each) => each.kind === 'discard');
    const draftIsOurs =
      draft === null ? isSentSave || sentDiscard : drafts.some((each) => sameContent(draft, each));
    const savedIsOurs = isSentSave || sameContent(fresh.tactic, this.serverSaved);
    if (!draftIsOurs || !savedIsOurs) {
      this.options.queue.forget();
      this.phase = 'foreign';
      // A draft write or discard keeps the saved content and updatedAt; a save sets updatedAt.
      const savedByOther =
        !savedIsOurs ||
        (!isSentSave && Date.parse(fresh.updatedAt) !== Date.parse(this.serverSavedAt));
      this.foreign = savedByOther ? 'save' : 'draft';
      this.options.onConflict(this.foreign);
      return 'foreign';
    }
    const savedChanged = !sameContent(fresh.tactic, this.serverSaved);
    this.adopt(fresh);
    this.options.queue.reset(fresh.revision);
    this.phase = 'open';
    this.failures = 0;
    if (savedChanged) this.options.onSynced(startingContent(fresh.tactic), fresh.updatedAt);
    return 'mine';
  }

  private look(): AutosaveSnapshot {
    return {
      draft: this.state(),
      saving: this.saveFlow !== null && this.wake === null,
      discarding: this.discardFlow !== null,
      keptAt: this.targetAt,
    };
  }

  private state(): DraftState {
    if (this.phase === 'foreign' || this.phase === 'stopped') return { kind: 'stopped' };
    if (this.phase === 'unmatched') return { kind: 'unmatched' };
    if (this.phase === 'resuming') return { kind: this.readFailed ? 'unmatched' : 'sending' };
    if (this.retry) {
      return { kind: this.retry.limited ? 'limited' : 'retrying', seconds: this.retry.seconds };
    }
    if (this.pending !== null) return { kind: 'sending' };
    const draft = draftOf(this.content);
    if (this.rejected && sameContent(draft, this.rejected.draft)) {
      return { kind: 'rejected', tooLarge: this.rejected.tooLarge };
    }
    if (this.gaveUp) return { kind: 'gaveUp' };
    return { kind: this.serverHolds(draft) ? 'kept' : 'waiting' };
  }

  private update(): void {
    const next = this.look();
    const now = this.snapshot;
    if (
      next.saving === now.saving &&
      next.discarding === now.discarding &&
      next.keptAt === now.keptAt &&
      sameContent(next.draft, now.draft)
    ) {
      return;
    }
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}

/** A pressed write's failure: over the write limits (429), with the server's wait. */
function failedOutcome(error: unknown): { kind: 'failed'; retryAfter?: number } {
  return error instanceof ApiError && error.status === 429 && error.retryAfter !== null
    ? { kind: 'failed', retryAfter: error.retryAfter }
    : { kind: 'failed' };
}

function discardOutcomeOf(verdict: Exclude<Verdict, 'mine'>): DiscardOutcome {
  const outcome = outcomeOf(verdict);
  return outcome.kind === 'conflict' || outcome.kind === 'ended' || outcome.kind === 'gone'
    ? outcome
    : { kind: 'failed' };
}

function outcomeOf(verdict: Exclude<Verdict, 'mine'>): SaveOutcome {
  switch (verdict) {
    case 'foreign':
      return { kind: 'conflict' };
    case 'unmatched':
      return { kind: 'failed' };
    case 'ended':
      return { kind: 'ended' };
    case 'notAuthor':
    case 'notFound':
      return { kind: 'gone', why: verdict };
  }
}
