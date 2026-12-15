// Test support for the automatic draft's unit tests. Not part of the app.
import type { TacticContent, TacticEditResponse } from '../api';
import { fakeServer, type Sent } from './fakeServer';

/** The name of the fixtures' boss, which an empty title is saved after (spec 8). */
export const STORE_BOSS_NAME = '시험 보스';

/** The time the fake server stamps its writes with. */
export const STORED_AT = '2026-11-29T05:05:00Z';

/**
 * What happens to the next write: it lands but its answer is lost, it never lands and nothing
 * answers, or the server answers with this status (and nothing lands).
 */
export type Trouble =
  | 'lost'
  | 'offline'
  | number
  | { status: number; code: string; errors?: object[]; retryAfter?: number };

/**
 * A server that keeps one tactic as the real one does (spec 6.5): a draft or a save goes over the
 * revision it names and raises it by one, a save empties the draft and stores an empty title as
 * "{boss name} 택틱", and another revision is 409. A discard (spec 8, from 2026-12-06) empties the
 * draft and raises the revision, or, with no draft, changes nothing; another revision is 409 too.
 */
export function tacticStore(tactic: TacticContent, path = '/api/v1/tactics/T1') {
  const row = {
    revision: 3,
    tactic: structuredClone(tactic),
    draft: null as unknown,
    draftSavedAt: null as string | null,
    updatedAt: '2026-11-27T05:07:00Z',
    deleted: false,
  };
  /** What the next writes meet, first first. */
  const troubles: Trouble[] = [];
  /** Answers held back: [release] lets them go. */
  const held: (() => void)[] = [];
  let holding = false;
  /** What the next reads of the tactic to edit answer instead of the row ('ok': the row). */
  const readTroubles: (number | 'offline' | 'ok')[] = [];

  const problem = (status: number, code: string, errors?: object[], retryAfter?: number) =>
    new Response(JSON.stringify({ status, code, errors }), {
      status,
      headers: {
        'Content-Type': 'application/problem+json',
        ...(retryAfter === undefined ? {} : { 'Retry-After': String(retryAfter) }),
      },
    });

  async function write(revision: number | null, apply: () => Response): Promise<Response> {
    if (holding) await new Promise<void>((resolve) => held.push(resolve));
    const trouble = troubles.shift();
    if (trouble === 'offline') throw new TypeError('Failed to fetch');
    if (typeof trouble === 'number') return new Response('', { status: trouble });
    if (typeof trouble === 'object') {
      return problem(trouble.status, trouble.code, trouble.errors, trouble.retryAfter);
    }
    if (revision !== null && revision !== row.revision) return problem(409, 'revisionConflict');
    const answer = apply();
    if (trouble === 'lost') throw new TypeError('Failed to fetch');
    return answer;
  }

  /** The tactic to edit as it is now. */
  const edit = (): TacticEditResponse => ({
    publicId: 'T1',
    pictures: {},
    revision: row.revision,
    visibility: 'private',
    hidden: false,
    draft: row.draft as TacticEditResponse['draft'],
    draftSavedAt: row.draftSavedAt,
    updatedAt: row.updatedAt,
    exTags: [],
    tactic: structuredClone(row.tactic),
  });

  const server = fakeServer({
    [`GET ${path}/edit`]: () => {
      const trouble = readTroubles.shift();
      if (trouble === 'offline') throw new TypeError('Failed to fetch');
      if (trouble !== undefined && trouble !== 'ok') return new Response('', { status: trouble });
      return Response.json(edit());
    },
    [`PUT ${path}/draft`]: (request: Sent) => {
      const body = request.body as { revision: number; draft: unknown };
      return write(body.revision, () => {
        row.draft = body.draft;
        row.draftSavedAt = STORED_AT;
        row.revision += 1;
        return Response.json({ revision: row.revision, draftSavedAt: STORED_AT });
      });
    },
    [`PUT ${path}`]: (request: Sent) => {
      const body = request.body as { revision: number; tactic: TacticContent };
      return write(body.revision, () => {
        const title =
          body.tactic.title.trim() === '' ? `${STORE_BOSS_NAME} 택틱` : body.tactic.title;
        row.tactic = { ...body.tactic, title };
        row.draft = null;
        row.draftSavedAt = null;
        row.updatedAt = STORED_AT;
        row.revision += 1;
        return Response.json({
          revision: row.revision,
          updatedAt: STORED_AT,
          title,
          droppedPictureIds: [],
        });
      });
    },
    [`DELETE ${path}/draft?*`]: (request: Sent) => {
      const revision = Number(new URL(request.url, 'http://test').searchParams.get('revision'));
      return write(revision, () => {
        if (row.draft !== null) {
          row.draft = null;
          row.draftSavedAt = null;
          row.revision += 1;
        }
        return Response.json({ revision: row.revision });
      });
    },
    [`DELETE ${path}`]: () =>
      write(null, () => {
        row.deleted = true;
        return new Response(null, { status: 204 });
      }),
  });

  return {
    row,
    edit,
    troubles,
    readTroubles,
    sent: server.sent,
    /**
     * The writes sent so far: "draft" or "save" with the title and the revision, "discard" with the
     * revision, or "delete".
     */
    writes: () =>
      server.sent
        .filter((each) => each.method !== 'GET')
        .map((each) => {
          if (each.method === 'DELETE') {
            const discard = /\/draft\?revision=(\d+)$/.exec(each.url);
            return discard ? `discard @${discard[1]}` : 'delete';
          }
          const body = each.body as {
            revision: number;
            draft?: { tactic: TacticContent };
            tactic?: TacticContent;
          };
          return body.draft
            ? `draft ${body.draft.tactic.title} @${body.revision}`
            : `save ${body.tactic?.title} @${body.revision}`;
        }),
    reads: () => server.sent.filter((each) => each.url.endsWith('/edit')).length,
    hold: () => {
      holding = true;
    },
    release: () => {
      holding = false;
      for (const resolve of held.splice(0)) resolve();
    },
  };
}
