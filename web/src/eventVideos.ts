import type { EventStage } from './events';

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

/** Newest event first. */
export const OFFICIAL_VIDEOS: OfficialVideo[] = [
  { eventIds: [866], region: 'jp', kind: 'pv', videoId: 'BSm1gEMWJCM' },
  { eventIds: [865], region: 'jp', kind: 'pv', videoId: 'sUxcq6bt0Bc' },
  { eventIds: [864], region: 'jp', kind: 'pv', videoId: 'IRDZNjBZLCg' },
  { eventIds: [862], region: 'jp', kind: 'pv', videoId: 'xCn_2wQKrIM' },
  { eventIds: [861], region: 'jp', kind: 'pv', videoId: 'Nbmbi-Snuwo' },
  { eventIds: [861], region: 'kr', kind: 'pv', videoId: 'z_7B-NeDA98' },
  { eventIds: [860], region: 'jp', kind: 'pv', videoId: 'VinFDPmglU4' },
  { eventIds: [860], region: 'kr', kind: 'pv', videoId: 'fveLSXjtSmw' },
  { eventIds: [859], region: 'jp', kind: 'pv', videoId: 'kf2ZJEYwpec' },
  {
    eventIds: [859],
    region: 'jp',
    kind: 'pv',
    videoId: 'mPldRHiVUDM',
    title: '애니메이션 PV · 슈에링',
  },
  {
    eventIds: [859],
    region: 'jp',
    kind: 'pv',
    videoId: 'ssle28bs24E',
    title: '애니메이션 PV · 키사키와 슌',
  },
  { eventIds: [859], region: 'kr', kind: 'pv', videoId: 'jtQykqoftXw' },
  { eventIds: [848], region: 'jp', kind: 'pv', videoId: 'TaPDSxMs3lI' },
  { eventIds: [848], region: 'jp', kind: 'pv', videoId: 'zngPhQ_QDbg', title: '애니메이션 PV' },
  { eventIds: [848], region: 'kr', kind: 'pv', videoId: 'ljgm83Bwz2E', title: '애니메이션 PV' },
  { eventIds: [847], region: 'jp', kind: 'pv', videoId: '67tyJ2q5JXU' },
  { eventIds: [847], region: 'jp', kind: 'pv', videoId: 'sw9mbUAowco', title: '애니메이션 PV' },
  { eventIds: [847], region: 'kr', kind: 'pv', videoId: '_ziFNMOZoxU' },
  { eventIds: [846], region: 'jp', kind: 'pv', videoId: 'HnT8JCFWFzU' },
  { eventIds: [846], region: 'jp', kind: 'pv', videoId: 'DG4p_WxWB10', title: '애니메이션 PV' },
  { eventIds: [846], region: 'kr', kind: 'pv', videoId: 'VlvwbZsoN50' },
  { eventIds: [846], region: 'kr', kind: 'pv', videoId: '4FD3kOuOvF0', title: '스토리 PV' },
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

/** A label's parts, cut at " · " (it stays with the part before): it wraps only between them. */
export const labelParts = (label: string) =>
  label.split(' · ').map((part, index, all) => (index < all.length - 1 ? `${part} ·` : part));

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
 * and regions, well-formed video IDs, no video twice, and event IDs of events, not of reruns.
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
