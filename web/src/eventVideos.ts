import type { EventStage } from './events';
import { sameStudentOf } from './tactic/editor/rules';

// The videos of an event page (rework plan 7.4; direction.md 90.8): checked by hand and entered
// here, so a new video ships with a release. No table, no API field, no script that collects them.
// Only our own words are kept: the video's ID, our label and, for a guide, its channel's name.

/** An official video, of the Korean or the Japan channel. */
export type OfficialVideo = {
  /** The events it belongs to (one video may name two); never a rerun's 10000 + ID. */
  eventIds: number[];
  region: 'kr' | 'jp';
  kind: 'pv' | 'character_song' | 'music';
  /** The YouTube video ID, 11 letters. */
  videoId: string;
  /** Our own words, only where the kind does not tell two apart; never the YouTube title. */
  title?: string;
};

/** A guide video of one challenge, picked by hand: it shows that challenge's clear. */
export type GuideVideo = {
  eventId: number;
  /** The challenge's number, or 'ex' for its Ex challenge. */
  number: number | 'ex';
  videoId: string;
  /** The uploader's channel name, shown beside 「공략 영상」 as credit. */
  channel: string;
};

/** A video a written guide was made from (rework plan 10.1). */
export type GuideSourceVideo = {
  videoId: string;
  /** The uploader's channel name: the credit for the guide and its 편성. */
  channel: string;
  language: 'ko' | 'ja' | 'other';
  /** The server the clear was played on. */
  server: 'kr' | 'jp' | 'global';
  /** The link text. */
  title: string;
  /** The second at which the challenge begins in the video, for the link. */
  start?: number;
};

/** One student of a guide's 편성, with an optional short role line in our own words. */
export type GuideMember = { studentId: number; role?: string };

/** A 편성 of a guide: 4 strikers then 2 specials in slot order, null for an empty slot. */
export type GuideParty = {
  slots: (GuideMember | null)[];
  /** The video, one of the guide's, the 편성 was read from. */
  videoId: string;
  /** One line in our own words: growth the video shows, or how the 편성 plays. */
  note?: string;
};

/** Students a video shows or names for one slot of one 편성 (indexes from 0); never our own pick. */
export type GuideSubstitute = { party: number; slot: number; studentIds: number[] };

/**
 * A written 챌린지 공략 (rework plan 10.1), read by hand from a video that shows the clear. Level,
 * terrain, armour and times come from the stage data and are never entered here.
 */
export type ChallengeGuide = {
  eventId: number;
  /** The challenge: 1, 2, 3 or 'ex'. */
  number: 1 | 2 | 3 | 'ex';
  /** The run the video shows. */
  run: 'first' | 'rerun';
  /** 2 to 4 short lines in our own words. */
  gimmick: string[];
  /** None when the gimmick alone was written from the video (direction.md 90.8). */
  parties: GuideParty[];
  substitutes?: GuideSubstitute[];
  /** Up to 3: when something must be done, in our own words. */
  moments?: string[];
  /** 1 or 2. */
  videos: GuideSourceVideo[];
  /** The day it was checked, YYYY-MM-DD. */
  checkedOn: string;
};

/** Newest event first. */
export const OFFICIAL_VIDEOS: OfficialVideo[] = [
  { eventIds: [866], region: 'jp', kind: 'pv', videoId: 'BSm1gEMWJCM' },
  { eventIds: [865], region: 'jp', kind: 'pv', videoId: 'sUxcq6bt0Bc' },
  { eventIds: [864], region: 'jp', kind: 'pv', videoId: 'IRDZNjBZLCg' },
  { eventIds: [862], region: 'jp', kind: 'pv', videoId: 'xCn_2wQKrIM' },
  { eventIds: [861], region: 'jp', kind: 'pv', videoId: 'Nbmbi-Snuwo' },
  { eventIds: [861], region: 'kr', kind: 'pv', videoId: 'z_7B-NeDA98' },
  { eventIds: [860], region: 'jp', kind: 'pv', videoId: 'VinFDPmglU4' },
  { eventIds: [860], region: 'jp', kind: 'pv', videoId: 'YVUCoEEWP1A', title: '애니 PV' },
  { eventIds: [860], region: 'kr', kind: 'pv', videoId: 'fveLSXjtSmw' },
  { eventIds: [859], region: 'jp', kind: 'pv', videoId: 'kf2ZJEYwpec' },
  { eventIds: [859], region: 'jp', kind: 'pv', videoId: 'mPldRHiVUDM', title: '애니 PV · 슈에링' },
  {
    eventIds: [859],
    region: 'jp',
    kind: 'pv',
    videoId: 'ssle28bs24E',
    title: '애니 PV · 키사키와 슌',
  },
  { eventIds: [859], region: 'kr', kind: 'pv', videoId: 'jtQykqoftXw' },
  { eventIds: [857], region: 'jp', kind: 'pv', videoId: 'L3xzSDOxl98' },
  { eventIds: [857], region: 'jp', kind: 'pv', videoId: 'dI1Z3jM9gq4', title: '애니 PV' },
  { eventIds: [857], region: 'kr', kind: 'pv', videoId: 'Jom-QZibQPE' },
  { eventIds: [857], region: 'kr', kind: 'pv', videoId: 'yxQqtcGtu1c', title: '애니 PV' },
  { eventIds: [857], region: 'kr', kind: 'music', videoId: 'pZ7pQyvlmts', title: '노래 MV' },
  { eventIds: [857], region: 'kr', kind: 'music', videoId: 'Ed_riv5lQ84', title: '노래 MV 전체판' },
  { eventIds: [856], region: 'jp', kind: 'pv', videoId: 'PKYB46sVmyU' },
  { eventIds: [856], region: 'kr', kind: 'pv', videoId: 'SsyjwRFiPwo' },
  { eventIds: [853], region: 'jp', kind: 'pv', videoId: 'bapFlgld7Og' },
  { eventIds: [853], region: 'kr', kind: 'pv', videoId: 'OpnJIPdAIrw' },
  { eventIds: [852], region: 'jp', kind: 'pv', videoId: '3BY5059w0q8' },
  { eventIds: [852], region: 'kr', kind: 'pv', videoId: 'a8dhAa_s-FM' },
  { eventIds: [851], region: 'jp', kind: 'pv', videoId: 'Piry5vv4m5M' },
  { eventIds: [851], region: 'jp', kind: 'pv', videoId: 'aBlCkPpB12Y', title: '애니 PV' },
  { eventIds: [851], region: 'kr', kind: 'pv', videoId: 'GRzdf8e3wIs' },
  { eventIds: [851], region: 'kr', kind: 'music', videoId: 'yoNZOqRUuVg', title: '노래 MV' },
  { eventIds: [851], region: 'kr', kind: 'music', videoId: 'V1DERJ_OkdI', title: '노래 MV 전체판' },
  { eventIds: [850], region: 'jp', kind: 'pv', videoId: 'Iuf3EK-qFs4' },
  { eventIds: [850], region: 'kr', kind: 'pv', videoId: '1ZDdNlQlqvg' },
  { eventIds: [849], region: 'jp', kind: 'pv', videoId: 'qYOAgtpsDOI' },
  { eventIds: [849], region: 'kr', kind: 'pv', videoId: 'k97K7Hblbi8' },
  { eventIds: [848], region: 'jp', kind: 'pv', videoId: 'TaPDSxMs3lI' },
  { eventIds: [848], region: 'jp', kind: 'pv', videoId: 'zngPhQ_QDbg', title: '애니 PV' },
  { eventIds: [848], region: 'kr', kind: 'pv', videoId: '_UKB3dTLWkY' },
  { eventIds: [848], region: 'kr', kind: 'pv', videoId: 'ljgm83Bwz2E', title: '애니 PV' },
  { eventIds: [847], region: 'jp', kind: 'pv', videoId: '67tyJ2q5JXU' },
  { eventIds: [847], region: 'jp', kind: 'pv', videoId: 'sw9mbUAowco', title: '애니 PV' },
  { eventIds: [847], region: 'kr', kind: 'pv', videoId: '_ziFNMOZoxU' },
  { eventIds: [846], region: 'jp', kind: 'pv', videoId: 'HnT8JCFWFzU' },
  { eventIds: [846], region: 'jp', kind: 'pv', videoId: 'DG4p_WxWB10', title: '애니 PV' },
  { eventIds: [846], region: 'kr', kind: 'pv', videoId: 'VlvwbZsoN50' },
  { eventIds: [846], region: 'kr', kind: 'pv', videoId: '4FD3kOuOvF0', title: '스토리 PV' },
  { eventIds: [845], region: 'jp', kind: 'pv', videoId: 'gvwngRvZG6s' },
  { eventIds: [845], region: 'kr', kind: 'pv', videoId: 'k21pKOfv6eQ' },
  { eventIds: [844], region: 'jp', kind: 'pv', videoId: 'x8w9PiyGKaE' },
  { eventIds: [844], region: 'kr', kind: 'pv', videoId: 'eTyFSdYdTH8' },
  { eventIds: [843], region: 'jp', kind: 'pv', videoId: '0KYs0LmUTVw' },
  { eventIds: [843], region: 'kr', kind: 'pv', videoId: '86i1yG9Me-c' },
  { eventIds: [843], region: 'kr', kind: 'pv', videoId: '_YijxBctGNQ', title: '스토리 PV' },
  { eventIds: [842], region: 'jp', kind: 'pv', videoId: '5XBDHzjDvMI' },
  { eventIds: [842], region: 'kr', kind: 'pv', videoId: 'DLxYmIYjkgk' },
  { eventIds: [841], region: 'jp', kind: 'pv', videoId: '27A5oINmnCg' },
  { eventIds: [841], region: 'jp', kind: 'pv', videoId: 'vt89hdCUn0A', title: '애니 PV' },
  { eventIds: [841], region: 'kr', kind: 'pv', videoId: 'S2yLVDHdV_s' },
  { eventIds: [841], region: 'kr', kind: 'character_song', videoId: 'L2xzjsNbfz0' },
  { eventIds: [840], region: 'jp', kind: 'pv', videoId: 'lAU3jQjJnp8' },
  { eventIds: [840], region: 'kr', kind: 'pv', videoId: 'EsYX8DBf7jY' },
  { eventIds: [840], region: 'kr', kind: 'pv', videoId: 'qITDfAeEylY', title: '애니 PV' },
  { eventIds: [839], region: 'jp', kind: 'pv', videoId: 'OqfPWSqeJsY' },
  { eventIds: [839], region: 'kr', kind: 'pv', videoId: 'T0dqb5fhWHU' },
  { eventIds: [838], region: 'jp', kind: 'pv', videoId: 'yXuc6tLUElw' },
  { eventIds: [838], region: 'jp', kind: 'pv', videoId: 'j1FiOA25DJc', title: '애니 PV' },
  { eventIds: [838], region: 'kr', kind: 'pv', videoId: '40XGMa80M2o' },
  { eventIds: [838], region: 'kr', kind: 'pv', videoId: '4ta6rda-odY', title: '스토리 PV' },
  { eventIds: [837], region: 'jp', kind: 'pv', videoId: 'fe3IYcRvmB4' },
  { eventIds: [837], region: 'jp', kind: 'pv', videoId: 'P32SUphOzpg', title: '애니 PV' },
  { eventIds: [837], region: 'kr', kind: 'pv', videoId: 'uvHBtN96Gng' },
  { eventIds: [836], region: 'jp', kind: 'pv', videoId: 'wTXC959oGuE' },
  { eventIds: [836], region: 'kr', kind: 'pv', videoId: 'd7MHv1uiaQ0' },
  { eventIds: [836], region: 'kr', kind: 'character_song', videoId: 'boKQWWRmSzY' },
  {
    eventIds: [836],
    region: 'kr',
    kind: 'character_song',
    videoId: 'LU_b324AzMU',
    title: '캐릭터 송 · 한국어',
  },
  { eventIds: [835], region: 'jp', kind: 'pv', videoId: 'w0M2hVmMmOs' },
  { eventIds: [835], region: 'kr', kind: 'pv', videoId: 'vV8UW9cQlu4' },
  { eventIds: [834], region: 'jp', kind: 'pv', videoId: 'IvlRxk5FRqc' },
  { eventIds: [834], region: 'kr', kind: 'pv', videoId: '7e4xC3kLlC4' },
  { eventIds: [833], region: 'jp', kind: 'pv', videoId: 'ZFQXOioDxsQ' },
  { eventIds: [833], region: 'jp', kind: 'pv', videoId: 'IU-mtjHSO7w', title: '애니 PV' },
  { eventIds: [833], region: 'kr', kind: 'pv', videoId: 'oimd6JSD1ok' },
  { eventIds: [833], region: 'kr', kind: 'music', videoId: 'OHwcpM_I59Q', title: '노래 MV' },
  { eventIds: [832], region: 'jp', kind: 'pv', videoId: 'Nes2XAiwMEA' },
  { eventIds: [832], region: 'kr', kind: 'pv', videoId: '9tis2mOCC1I' },
  { eventIds: [831], region: 'jp', kind: 'pv', videoId: 'p56rpDJl-Bw' },
  { eventIds: [831], region: 'kr', kind: 'pv', videoId: 'CvxfG1EprKE' },
  { eventIds: [831], region: 'kr', kind: 'pv', videoId: 'OcJCOECexg0', title: '짧은 PV' },
  { eventIds: [830], region: 'jp', kind: 'pv', videoId: 'Sc-tTTfQGRI' },
  { eventIds: [830], region: 'kr', kind: 'pv', videoId: 'eFym7SFdEYw' },
  { eventIds: [829], region: 'jp', kind: 'pv', videoId: 'OPEpmK3ryzw' },
  { eventIds: [829], region: 'kr', kind: 'pv', videoId: 'PY7TBL-9rJo' },
  { eventIds: [828], region: 'jp', kind: 'pv', videoId: '9fQiBK2hkh4' },
  { eventIds: [828], region: 'kr', kind: 'pv', videoId: 'vztG_ZW2Uyg' },
  { eventIds: [827], region: 'jp', kind: 'pv', videoId: 'JzpuX6BMojg' },
  { eventIds: [827], region: 'jp', kind: 'pv', videoId: 'dw5PaMTvkjg', title: '애니 PV' },
  { eventIds: [827], region: 'kr', kind: 'pv', videoId: 'tEsyIRG44GE' },
  { eventIds: [826], region: 'jp', kind: 'pv', videoId: '6dsWNOuMn5Q' },
  { eventIds: [826], region: 'kr', kind: 'pv', videoId: 'wnz86pj9oVg' },
  { eventIds: [825], region: 'jp', kind: 'pv', videoId: 'tzvwfQoE3ww' },
  { eventIds: [825], region: 'jp', kind: 'pv', videoId: '3YhMRcXyQzw', title: '애니 PV · 아리스' },
  { eventIds: [825], region: 'jp', kind: 'pv', videoId: 'x_lkI93ZOiE', title: '애니 PV · 토키' },
  { eventIds: [825], region: 'kr', kind: 'pv', videoId: 'tqy9_uRUERI' },
  { eventIds: [820], region: 'jp', kind: 'pv', videoId: 'z3nsJRkL6jU' },
  { eventIds: [820], region: 'kr', kind: 'pv', videoId: 'osv3lneSCSc' },
  { eventIds: [820], region: 'kr', kind: 'pv', videoId: 'BkPMAtdo5vA', title: '짧은 PV' },
  { eventIds: [819], region: 'jp', kind: 'pv', videoId: 'S6kz1jE0J10' },
  { eventIds: [819], region: 'kr', kind: 'pv', videoId: 'j-MsGonmdok' },
  { eventIds: [818], region: 'jp', kind: 'pv', videoId: '0uS0E9yMozs' },
  { eventIds: [818], region: 'kr', kind: 'pv', videoId: 'azCVcpGTYjc' },
  { eventIds: [817], region: 'jp', kind: 'pv', videoId: 'VCRQUbv4Wdg' },
  { eventIds: [817], region: 'kr', kind: 'pv', videoId: 'JKpc8C9OCVA' },
  { eventIds: [816], region: 'jp', kind: 'pv', videoId: '2SuIPy23ajY' },
  { eventIds: [816], region: 'kr', kind: 'pv', videoId: 'Z8BqTinnRmE' },
  { eventIds: [815], region: 'kr', kind: 'pv', videoId: '1K4y1Q9Jgfc' },
  { eventIds: [814], region: 'kr', kind: 'pv', videoId: 'WddaHehJky4' },
  { eventIds: [813], region: 'jp', kind: 'pv', videoId: 'arM3buI4Gwo' },
  { eventIds: [813], region: 'kr', kind: 'pv', videoId: 'k8FUxnpLhxA' },
  { eventIds: [813], region: 'kr', kind: 'pv', videoId: '30X5_uOaUpk', title: '짧은 PV' },
  { eventIds: [812], region: 'jp', kind: 'pv', videoId: '1ZwUEdBVN28' },
  { eventIds: [812], region: 'kr', kind: 'pv', videoId: 'aS3TPEV3raA' },
  { eventIds: [810, 811], region: 'jp', kind: 'pv', videoId: '5Z48QKVIIbA' },
  { eventIds: [810, 811], region: 'kr', kind: 'pv', videoId: '9VCYJ9If5u8' },
  { eventIds: [811], region: 'kr', kind: 'pv', videoId: 'leEs-f75Ma0', title: '짧은 PV' },
  { eventIds: [809], region: 'jp', kind: 'pv', videoId: 'PIseRw9qkLs', title: '애니 PV' },
  { eventIds: [809], region: 'kr', kind: 'pv', videoId: 'rPwRx7gAiX4' },
  { eventIds: [808], region: 'jp', kind: 'pv', videoId: 'aEx9HSbGg94' },
  { eventIds: [808], region: 'kr', kind: 'pv', videoId: 'KvoPGZ3RKLs' },
  { eventIds: [808], region: 'kr', kind: 'pv', videoId: 'iNU2TWMz0aQ', title: '짧은 PV' },
  { eventIds: [807], region: 'jp', kind: 'pv', videoId: 'JIAbr8TyQCI' },
  { eventIds: [807], region: 'kr', kind: 'pv', videoId: '91B83NYlRT4' },
  { eventIds: [806], region: 'jp', kind: 'pv', videoId: 'oOpfFC0OKXY' },
  { eventIds: [806], region: 'kr', kind: 'pv', videoId: 'QaW_lp7wQUI' },
  { eventIds: [806], region: 'kr', kind: 'pv', videoId: 'wH0KOcIi86Y', title: '짧은 PV' },
  { eventIds: [805], region: 'jp', kind: 'pv', videoId: 'bY_v98C_7LA' },
  { eventIds: [805], region: 'kr', kind: 'pv', videoId: 'q8jqJLbNhMQ' },
  { eventIds: [804], region: 'jp', kind: 'pv', videoId: 'IPZYUte-iIU', title: '애니 PV' },
  { eventIds: [804], region: 'jp', kind: 'pv', videoId: '2TH-Lwn5_3U', title: '애니 PV · 복각' },
  { eventIds: [804], region: 'kr', kind: 'pv', videoId: 'tRmeDBadHmk', title: 'PV · 30초' },
  { eventIds: [804], region: 'kr', kind: 'pv', videoId: 'cHHw4EbbjXE', title: 'PV · 15초' },
  { eventIds: [803], region: 'jp', kind: 'pv', videoId: 'TcHq_NQsmIA' },
  { eventIds: [803], region: 'kr', kind: 'pv', videoId: '-xWy1e59pxg' },
  { eventIds: [802], region: 'jp', kind: 'pv', videoId: 'ySwFC1VvxUQ' },
  { eventIds: [802], region: 'kr', kind: 'pv', videoId: 'JteEDYRe7Gc' },
  { eventIds: [801], region: 'jp', kind: 'pv', videoId: 'WKIhgKKu8Gg' },
  { eventIds: [801], region: 'kr', kind: 'pv', videoId: 'FtqmjnJhzGQ' },
];

/** Newest event first. */
export const GUIDE_VIDEOS: GuideVideo[] = [];

const KIND_WORD: Record<OfficialVideo['kind'], string> = {
  pv: 'PV',
  character_song: '캐릭터 송',
  music: '음악',
};

export const REGION_WORD: Record<OfficialVideo['region'], string> = { kr: '한국', jp: '일본' };

export type LabeledVideo = { videoId: string; label: string };

/**
 * An event's official videos by region, in list order, each with its label: the title, else the
 * kind, numbered when the kind comes more than once in that region (「PV 1」, 「PV 2」). Null when
 * the event has none: the page then shows no 영상 block.
 */
export function eventVideoHalves(
  eventId: number,
  list: readonly OfficialVideo[] = OFFICIAL_VIDEOS,
): Record<OfficialVideo['region'], LabeledVideo[]> | null {
  const own = list.filter((video) => video.eventIds.includes(eventId));
  if (own.length === 0) return null;
  const half = (region: OfficialVideo['region']) => {
    const videos = own.filter((video) => video.region === region);
    const untitled = (kind: OfficialVideo['kind']) =>
      videos.filter((video) => !video.title && video.kind === kind);
    return videos.map((video) => {
      if (video.title) return { videoId: video.videoId, label: video.title };
      const same = untitled(video.kind);
      const word = KIND_WORD[video.kind];
      return {
        videoId: video.videoId,
        label: same.length > 1 ? `${word} ${same.indexOf(video) + 1}` : word,
      };
    });
  };
  return { kr: half('kr'), jp: half('jp') };
}

/** The guide videos of a challenge: a numbered one by its number, the Ex one by 'ex'; none for 필드. */
export function challengeGuides(
  eventId: number,
  stage: Pick<EventStage, 'mark' | 'number'>,
  list: readonly GuideVideo[] = GUIDE_VIDEOS,
): GuideVideo[] {
  const number = stage.mark === 'ex' ? 'ex' : stage.mark ? null : stage.number;
  return list.filter((guide) => guide.eventId === eventId && guide.number === number);
}

/** The address 「YouTube에서 보기」 opens. */
export const watchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const KINDS = Object.keys(KIND_WORD);
const REGIONS = Object.keys(REGION_WORD);
/** An event's own ID: a rerun's is 10000 + ID, never entered. */
const eventIdOk = (id: unknown) =>
  Number.isInteger(id) && (id as number) > 0 && (id as number) < 10000;

/**
 * What is wrong with the lists, one line each (empty when nothing is): only our fields, known kinds
 * and regions, well-formed video IDs, no video twice, event IDs of events, not of reruns, and no two
 * labels alike in one region of an event.
 */
export function videoListProblems(
  official: readonly OfficialVideo[],
  guides: readonly GuideVideo[],
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  const once = (key: string, where: string) => {
    if (seen.has(key)) problems.push(`${where}: entered twice`);
    seen.add(key);
  };
  official.forEach((video, index) => {
    const where = `official ${index} (${video.videoId})`;
    const extra = Object.keys(video).filter(
      (key) => !['eventIds', 'region', 'kind', 'videoId', 'title'].includes(key),
    );
    if (extra.length > 0) problems.push(`${where}: unknown field ${extra.join(', ')}`);
    if (!Array.isArray(video.eventIds) || video.eventIds.length === 0)
      problems.push(`${where}: no event`);
    else if (!video.eventIds.every(eventIdOk)) problems.push(`${where}: not an event ID`);
    else if (new Set(video.eventIds).size !== video.eventIds.length)
      problems.push(`${where}: an event twice`);
    if (!REGIONS.includes(video.region)) problems.push(`${where}: unknown region`);
    if (!KINDS.includes(video.kind)) problems.push(`${where}: unknown kind`);
    if (!VIDEO_ID.test(video.videoId)) problems.push(`${where}: not a video ID`);
    if (video.title !== undefined && !video.title.trim()) problems.push(`${where}: empty title`);
    once(`official ${video.videoId}`, where);
  });
  for (const eventId of new Set(official.flatMap((video) => video.eventIds))) {
    const halves = eventVideoHalves(eventId, official);
    for (const region of ['kr', 'jp'] as const) {
      const labels = (halves?.[region] ?? []).map((video) => video.label);
      for (const label of new Set(labels.filter((each, index) => labels.indexOf(each) !== index)))
        problems.push(`event ${eventId} ${region}: label ${label} twice`);
    }
  }
  guides.forEach((guide, index) => {
    const where = `guide ${index} (${guide.videoId})`;
    const extra = Object.keys(guide).filter(
      (key) => !['eventId', 'number', 'videoId', 'channel'].includes(key),
    );
    if (extra.length > 0) problems.push(`${where}: unknown field ${extra.join(', ')}`);
    if (!eventIdOk(guide.eventId)) problems.push(`${where}: not an event ID`);
    if (guide.number !== 'ex' && !(Number.isInteger(guide.number) && guide.number > 0))
      problems.push(`${where}: not a challenge number`);
    if (!VIDEO_ID.test(guide.videoId)) problems.push(`${where}: not a video ID`);
    if (typeof guide.channel !== 'string' || !guide.channel.trim())
      problems.push(`${where}: no channel`);
    once(`guide ${guide.eventId} ${guide.number} ${guide.videoId}`, where);
  });
  return problems;
}

/** What the check needs of a student (as `GET /api/v1/students` gives it): its class and its other 폼. */
export type GuideStudent = {
  id: number;
  role: 'striker' | 'special';
  linkedStudentId?: number | null;
};

const GUIDE_FIELDS = [
  'eventId',
  'number',
  'run',
  'gimmick',
  'parties',
  'substitutes',
  'moments',
  'videos',
  'checkedOn',
];
/** The field names of each level; anything else is a typo, as the JSON files are not type-checked. */
const LEVEL_FIELDS = {
  party: ['slots', 'videoId', 'note'],
  member: ['studentId', 'role'],
  video: ['videoId', 'channel', 'language', 'server', 'title', 'start'],
  substitute: ['party', 'slot', 'studentIds'],
};
const LANGUAGES = ['ko', 'ja', 'other'];
const SERVERS = ['kr', 'jp', 'global'];
/** Slots 0 to 3 take strikers, 4 and 5 specials. */
const slotRole = (slot: number) => (slot < 4 ? 'striker' : 'special');
const words = (line: unknown) => typeof line === 'string' && line.trim() !== '';
const studentIdOk = (id: unknown) => Number.isInteger(id) && (id as number) > 0;
const dayOk = (day: unknown) =>
  typeof day === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  !Number.isNaN(Date.parse(day)) &&
  new Date(`${day}T00:00:00Z`).toISOString().startsWith(day);

/**
 * What is wrong with the written guides (rework plan 10.2), one line each: only our fields, one guide
 * per challenge and run, 2 to 4 gimmick lines, 편성 of 6 slots read from one of the guide's 1 or 2
 * videos, at most 3 moments, well-formed video IDs and days. With [students], also: known students,
 * the right class in each slot, and never two 폼 of one student in one 편성.
 */
export function guideListProblems(
  guides: readonly ChallengeGuide[],
  students?: readonly GuideStudent[],
): string[] {
  const problems: string[] = [];
  const byId = students && new Map(students.map((student) => [student.id, student]));
  const same = sameStudentOf(students ?? []);
  const strangers = (entry: object, fields: string[], at: string) => {
    const extra = Object.keys(entry).filter((key) => !fields.includes(key));
    if (extra.length > 0) problems.push(`${at}: unknown field ${extra.join(', ')}`);
  };
  const seen = new Set<string>();
  const studentProblem = (id: number, slot: number) => {
    if (!studentIdOk(id)) return 'not a student ID';
    if (!byId) return null;
    const student = byId.get(id);
    if (!student) return `unknown student ${id}`;
    if (student.role !== slotRole(slot)) return `${id} is not a ${slotRole(slot)}`;
    return null;
  };
  guides.forEach((guide, index) => {
    const where = `guide ${index} (${guide.eventId} ${guide.number})`;
    strangers(guide, GUIDE_FIELDS, where);
    if (!eventIdOk(guide.eventId)) problems.push(`${where}: not an event ID`);
    if (![1, 2, 3, 'ex'].includes(guide.number)) problems.push(`${where}: not a challenge number`);
    if (guide.run !== 'first' && guide.run !== 'rerun') problems.push(`${where}: unknown run`);
    const key = `${guide.eventId} ${guide.number} ${guide.run}`;
    if (seen.has(key)) problems.push(`${where}: entered twice`);
    seen.add(key);
    const gimmick = guide.gimmick ?? [];
    if (gimmick.length < 2 || gimmick.length > 4 || !gimmick.every(words))
      problems.push(`${where}: gimmick is not 2 to 4 lines`);
    if (guide.moments && (guide.moments.length > 3 || !guide.moments.every(words)))
      problems.push(`${where}: moments are not up to 3 lines`);
    if (!dayOk(guide.checkedOn)) problems.push(`${where}: checkedOn is not a day`);

    const videos = guide.videos ?? [];
    if (videos.length < 1 || videos.length > 2) problems.push(`${where}: not 1 or 2 videos`);
    videos.forEach((video, v) => {
      strangers(video, LEVEL_FIELDS.video, `${where} video ${v}`);
      if (!VIDEO_ID.test(video.videoId)) problems.push(`${where} video ${v}: not a video ID`);
      if (!words(video.channel)) problems.push(`${where} video ${v}: no channel`);
      if (!LANGUAGES.includes(video.language))
        problems.push(`${where} video ${v}: unknown language`);
      if (!SERVERS.includes(video.server)) problems.push(`${where} video ${v}: unknown server`);
      if (!words(video.title)) problems.push(`${where} video ${v}: no title`);
      if (video.start !== undefined && !(Number.isInteger(video.start) && video.start >= 0))
        problems.push(`${where} video ${v}: start is not a second`);
    });
    const videoIds = videos.map((video) => video.videoId);
    if (new Set(videoIds).size !== videoIds.length) problems.push(`${where}: a video twice`);

    // Always a list, empty for a guide with no 편성: the page maps over it.
    if (!Array.isArray(guide.parties)) problems.push(`${where}: parties is not a list`);
    const parties = Array.isArray(guide.parties) ? guide.parties : [];
    parties.forEach((party, p) => {
      const at = `${where} 편성 ${p}`;
      strangers(party, LEVEL_FIELDS.party, at);
      if (!videoIds.includes(party.videoId)) problems.push(`${at}: not one of the guide's videos`);
      if (party.note !== undefined && !words(party.note)) problems.push(`${at}: empty note`);
      if (party.slots.length !== 6) problems.push(`${at}: not 6 slots`);
      if (party.slots.every((member) => member === null)) problems.push(`${at}: no student`);
      const ones = new Set<number>();
      party.slots.forEach((member, slot) => {
        if (member === null) return;
        strangers(member, LEVEL_FIELDS.member, `${at} slot ${slot}`);
        const problem = studentProblem(member.studentId, slot);
        if (problem) problems.push(`${at} slot ${slot}: ${problem}`);
        if (member.role !== undefined && !words(member.role))
          problems.push(`${at} slot ${slot}: empty role`);
        const one = same(member.studentId);
        if (ones.has(one)) problems.push(`${at} slot ${slot}: a student twice`);
        ones.add(one);
      });
    });
    (guide.substitutes ?? []).forEach((substitute, s) => {
      const at = `${where} substitute ${s}`;
      strangers(substitute, LEVEL_FIELDS.substitute, at);
      if (!parties[substitute.party]) problems.push(`${at}: no such 편성`);
      if (!Number.isInteger(substitute.slot) || substitute.slot < 0 || substitute.slot > 5)
        problems.push(`${at}: no such slot`);
      else if (substitute.studentIds.length === 0) problems.push(`${at}: no student`);
      else
        for (const id of substitute.studentIds) {
          const problem = studentProblem(id, substitute.slot);
          if (problem) problems.push(`${at}: ${problem}`);
        }
    });
  });
  return problems;
}
