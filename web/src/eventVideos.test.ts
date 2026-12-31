import { describe, expect, it } from 'vitest';
import {
  challengeGuides,
  eventVideoHalves,
  GUIDE_VIDEOS,
  type GuideVideo,
  OFFICIAL_VIDEOS,
  type OfficialVideo,
  videoListProblems,
} from './eventVideos';

// The event page's video list (rework plan 7.4), with made-up IDs.

const official = (more: Partial<OfficialVideo>): OfficialVideo => ({
  eventIds: [801],
  region: 'kr',
  kind: 'pv',
  videoId: 'aaaaaaaaaaa',
  ...more,
});

const guide = (more: Partial<GuideVideo>): GuideVideo => ({
  eventId: 801,
  number: 1,
  videoId: 'ggggggggggg',
  channel: '가짜 채널',
  ...more,
});

describe('the lists in the code', () => {
  it('have no problem', () => {
    expect(videoListProblems(OFFICIAL_VIDEOS, GUIDE_VIDEOS)).toEqual([]);
  });
});

describe('videoListProblems', () => {
  it('passes well-formed entries', () => {
    expect(
      videoListProblems(
        [
          official({}),
          official({ eventIds: [810, 811], region: 'jp', kind: 'music', videoId: 'b_b-bbbbbbb' }),
          official({ kind: 'character_song', videoId: 'ccccccccccc', title: '캐릭터 송 · 가짜' }),
        ],
        [guide({}), guide({ number: 'ex', videoId: 'hhhhhhhhhhh' })],
      ),
    ).toEqual([]);
  });

  it('names each wrong official entry', () => {
    const bad = [
      official({ eventIds: [] }),
      official({ eventIds: [10801], videoId: 'bbbbbbbbbbb' }),
      official({ eventIds: [801, 801], videoId: 'ccccccccccc' }),
      official({ region: 'cn' as never, videoId: 'ddddddddddd' }),
      official({ kind: 'trailer' as never, videoId: 'eeeeeeeeeee' }),
      official({ videoId: 'short' }),
      official({ videoId: 'fffffffffff', title: ' ' }),
      { ...official({ videoId: 'iiiiiiiiiii' }), youtubeTitle: 'no' } as OfficialVideo,
      official({ eventIds: [802] }),
    ];
    expect(videoListProblems(bad, [])).toEqual([
      'official 0 (aaaaaaaaaaa): no event',
      'official 1 (bbbbbbbbbbb): not an event ID',
      'official 2 (ccccccccccc): an event twice',
      'official 3 (ddddddddddd): unknown region',
      'official 4 (eeeeeeeeeee): unknown kind',
      'official 5 (short): not a video ID',
      'official 6 (fffffffffff): empty title',
      'official 7 (iiiiiiiiiii): unknown field youtubeTitle',
      'official 8 (aaaaaaaaaaa): entered twice',
    ]);
  });

  it('names two videos of one event and region that would read the same', () => {
    const bad = [
      official({ title: '짧은 PV' }),
      official({ videoId: 'bbbbbbbbbbb', title: '짧은 PV' }),
      official({ videoId: 'ccccccccccc', region: 'jp', title: '짧은 PV' }),
      official({ videoId: 'ddddddddddd', eventIds: [802], title: 'PV' }),
      official({ videoId: 'eeeeeeeeeee', eventIds: [802] }),
    ];
    expect(videoListProblems(bad, [])).toEqual([
      'event 801 kr: label 짧은 PV twice',
      'event 802 kr: label PV twice',
    ]);
  });

  it('names each wrong guide entry', () => {
    const bad = [
      guide({ eventId: 10801 }),
      guide({ number: 0, videoId: 'jjjjjjjjjjj' }),
      guide({ videoId: 'not an id!!' }),
      guide({ channel: '', videoId: 'kkkkkkkkkkk' }),
      guide({ videoId: 'kkkkkkkkkkk' }),
    ];
    expect(videoListProblems([], bad)).toEqual([
      'guide 0 (ggggggggggg): not an event ID',
      'guide 1 (jjjjjjjjjjj): not a challenge number',
      'guide 2 (not an id!!): not a video ID',
      'guide 3 (kkkkkkkkkkk): no channel',
      'guide 4 (kkkkkkkkkkk): entered twice',
    ]);
  });
});

describe('eventVideoHalves', () => {
  it('is null for an event with no video', () => {
    expect(eventVideoHalves(801, [official({ eventIds: [802] })])).toBeNull();
    expect(eventVideoHalves(801, [])).toBeNull();
  });

  it('splits by region in list order, numbering a kind only when it repeats', () => {
    const list = [
      official({ videoId: 'aaaaaaaaaaa' }),
      official({ videoId: 'bbbbbbbbbbb', kind: 'music' }),
      official({ videoId: 'ccccccccccc' }),
      official({ videoId: 'ddddddddddd', kind: 'character_song', title: '캐릭터 송 · 가짜' }),
      official({ videoId: 'eeeeeeeeeee', eventIds: [800, 801], region: 'jp' }),
    ];
    expect(eventVideoHalves(801, list)).toEqual({
      kr: [
        { videoId: 'aaaaaaaaaaa', label: 'PV 1' },
        { videoId: 'bbbbbbbbbbb', label: '음악' },
        { videoId: 'ccccccccccc', label: 'PV 2' },
        { videoId: 'ddddddddddd', label: '캐릭터 송 · 가짜' },
      ],
      jp: [{ videoId: 'eeeeeeeeeee', label: 'PV' }],
    });
  });
});

describe('challengeGuides', () => {
  const list = [
    guide({ number: 1, videoId: 'aaaaaaaaaaa' }),
    guide({ number: 2, videoId: 'bbbbbbbbbbb' }),
    guide({ number: 'ex', videoId: 'ccccccccccc' }),
    guide({ eventId: 802, number: 1, videoId: 'ddddddddddd' }),
  ];
  const ids = (guides: GuideVideo[]) => guides.map((each) => each.videoId);

  it('finds a numbered challenge by its number and the Ex one by its mark', () => {
    expect(ids(challengeGuides(801, { mark: null, number: 1 }, list))).toEqual(['aaaaaaaaaaa']);
    expect(ids(challengeGuides(801, { mark: 'ex', number: 1 }, list))).toEqual(['ccccccccccc']);
  });

  it('gives a 필드 stage none', () => {
    expect(challengeGuides(801, { mark: 'field', number: 1 }, list)).toEqual([]);
  });
});
