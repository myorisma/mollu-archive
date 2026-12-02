import type {
  Icons,
  StudentExTag,
  TacticBoss,
  TacticContent,
  TacticGimmick,
  TacticSeason,
  TacticStudent,
} from '../../api';

// What an editor and its preview window say to each other (plan step 8, section 4.12-9). They talk
// over a BroadcastChannel named by an id that each editor screen makes for itself, so nothing goes
// to the server and two editors, of one tactic too, do not hear each other's windows.

/** The unsaved tactic and the names the read screen's parts draw it with. */
export type PreviewData = {
  content: TacticContent;
  students: readonly TacticStudent[];
  gimmicks: readonly TacticGimmick[];
  /** The EX step tags the blocks point at (spec 6.2). Missing from a window of an older editor. */
  exTags?: readonly StudentExTag[];
  boss: TacticBoss;
  season: TacticSeason | null;
  authorName: string;
  /** The editor's game icon addresses (step 11d), so the window asks the server nothing. */
  icons?: Icons | null;
};

export type PreviewMessage =
  /** The window, when it opens: send what you have now. */
  | { type: 'request' }
  /** The editor: the answer to a request, and every change after it. */
  | { type: 'content'; data: PreviewData }
  /** The editor is leaving; the window keeps what it has. */
  | { type: 'closed' };

/** The preview window's address. */
export function previewPath(publicId: string, channel: string): string {
  return `/tactics/${encodeURIComponent(publicId)}/preview?channel=${encodeURIComponent(channel)}`;
}

/** The window's features: a narrow popup (plan 4.12-9). */
export const PREVIEW_WINDOW = 'popup,width=520,height=800';

/** The window's name, so that a second press goes to the same window. */
export const previewWindowName = (channel: string) => `preview-${channel}`;
