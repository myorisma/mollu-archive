import { describe, expect, it } from 'vitest';
import {
  type ChallengeGuide,
  challengeGuides,
  eventVideoHalves,
  GUIDE_VIDEOS,
  type GuideStudent,
  type GuideVideo,
  guideListProblems,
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

describe('guideListProblems', () => {
  const member = (studentId: number, role?: string) => ({ studentId, ...(role && { role }) });
  const written = (more: Partial<ChallengeGuide>): ChallengeGuide => ({
    eventId: 801,
    number: 1,
    run: 'first',
    gimmick: ['가짜 기믹 한 줄', '가짜 기믹 두 줄'],
    parties: [
      {
        slots: [member(1, '가짜 역할'), member(2), member(3), null, member(11), member(12)],
        videoId: 'ggggggggggg',
      },
    ],
    videos: [
      {
        videoId: 'ggggggggggg',
        channel: '가짜 채널',
        language: 'ko',
        server: 'kr',
        title: '가짜 제목',
      },
    ],
    checkedOn: '2027-01-03',
    ...more,
  });
  const students: GuideStudent[] = [
    { id: 1, role: 'striker' },
    { id: 2, role: 'striker', linkedStudentId: 5 },
    { id: 3, role: 'striker' },
    { id: 4, role: 'striker' },
    { id: 5, role: 'striker', linkedStudentId: 2 },
    { id: 11, role: 'special' },
    { id: 12, role: 'special' },
  ];

  it('passes a guide with no 편성 (gimmick from the video alone, 90.8), still with 1 or 2 videos', () => {
    expect(guideListProblems([written({ parties: [] })], students)).toEqual([]);
    expect(guideListProblems([written({ parties: [], videos: [] })])).toEqual([
      'guide 0 (801 1): not 1 or 2 videos',
    ]);
  });

  it('names a guide that leaves out parties: the page maps over them (an empty list passes)', () => {
    const { parties: _, ...without } = written({});
    expect(guideListProblems([without as ChallengeGuide])).toEqual([
      'guide 0 (801 1): parties is not a list',
    ]);
  });

  it('passes well-formed guides, with or without the students', () => {
    const guides = [
      written({}),
      written({
        number: 'ex',
        run: 'rerun',
        moments: ['가짜 순간'],
        parties: [
          {
            slots: [member(1), null, null, null, member(11), null],
            videoId: 'ggggggggggg',
            note: '가짜 육성 한 줄',
          },
        ],
        substitutes: [{ party: 0, slot: 3, studentIds: [4] }],
        videos: [
          {
            videoId: 'ggggggggggg',
            channel: '가짜 채널',
            language: 'ja',
            server: 'jp',
            title: '가짜 제목',
            start: 0,
          },
          {
            videoId: 'h_h-hhhhhhh',
            channel: '다른 가짜 채널',
            language: 'other',
            server: 'global',
            title: '다른 가짜 제목',
            start: 120,
          },
        ],
      }),
    ];
    expect(guideListProblems(guides)).toEqual([]);
    expect(guideListProblems(guides, students)).toEqual([]);
  });

  it('names each wrong field of a guide', () => {
    const bad = [
      { ...written({ eventId: 10801 }), title: 'no' } as ChallengeGuide,
      written({ number: 4 as never, run: 'third' as never }),
      written({ gimmick: ['한 줄'], moments: ['1', '2', '3', '4'], checkedOn: '2027-02-30' }),
      written({ videos: [] }),
      written({
        number: 2,
        videos: [
          {
            videoId: 'short',
            channel: ' ',
            language: 'en' as never,
            server: 'cn' as never,
            title: ' ',
            start: -1,
          },
          {
            videoId: 'short',
            channel: '가짜 채널',
            language: 'ko',
            server: 'kr',
            title: '가짜 제목',
          },
          {
            videoId: 'iiiiiiiiiii',
            channel: '가짜 채널',
            language: 'ko',
            server: 'kr',
            title: '가짜 제목',
          },
        ],
      }),
      written({}),
      written({ number: 3, checkedOn: '2027-13-01' }),
    ];
    expect(guideListProblems(bad)).toEqual([
      'guide 0 (10801 1): unknown field title',
      'guide 0 (10801 1): not an event ID',
      'guide 1 (801 4): not a challenge number',
      'guide 1 (801 4): unknown run',
      'guide 2 (801 1): gimmick is not 2 to 4 lines',
      'guide 2 (801 1): moments are not up to 3 lines',
      'guide 2 (801 1): checkedOn is not a day',
      'guide 3 (801 1): entered twice',
      'guide 3 (801 1): not 1 or 2 videos',
      "guide 3 (801 1) 편성 0: not one of the guide's videos",
      'guide 4 (801 2): not 1 or 2 videos',
      'guide 4 (801 2) video 0: not a video ID',
      'guide 4 (801 2) video 0: no channel',
      'guide 4 (801 2) video 0: unknown language',
      'guide 4 (801 2) video 0: unknown server',
      'guide 4 (801 2) video 0: no title',
      'guide 4 (801 2) video 0: start is not a second',
      'guide 4 (801 2) video 1: not a video ID',
      'guide 4 (801 2): a video twice',
      "guide 4 (801 2) 편성 0: not one of the guide's videos",
      'guide 5 (801 1): entered twice',
      'guide 6 (801 3): checkedOn is not a day',
    ]);
  });

  it('names a wrong 편성 and substitute, and the class and 폼 checks with the students', () => {
    const bad = written({
      parties: [
        {
          slots: [member(11), member(2), member(5), member(9), member(1, ' '), member(0)],
          videoId: 'ggggggggggg',
          note: ' ',
        },
        { slots: [null, null, null, null, null], videoId: 'ggggggggggg' },
      ],
      substitutes: [
        { party: 2, slot: 6, studentIds: [1] },
        { party: 0, slot: 4, studentIds: [] },
        { party: 0, slot: 5, studentIds: [3] },
      ],
    });
    expect(guideListProblems([bad])).toEqual([
      'guide 0 (801 1) 편성 0: empty note',
      'guide 0 (801 1) 편성 0 slot 4: empty role',
      'guide 0 (801 1) 편성 0 slot 5: not a student ID',
      'guide 0 (801 1) 편성 1: not 6 slots',
      'guide 0 (801 1) 편성 1: no student',
      'guide 0 (801 1) substitute 0: no such 편성',
      'guide 0 (801 1) substitute 0: no such slot',
      'guide 0 (801 1) substitute 1: no student',
    ]);
    expect(guideListProblems([bad], students)).toEqual([
      'guide 0 (801 1) 편성 0: empty note',
      'guide 0 (801 1) 편성 0 slot 0: 11 is not a striker',
      'guide 0 (801 1) 편성 0 slot 2: a student twice',
      'guide 0 (801 1) 편성 0 slot 3: unknown student 9',
      'guide 0 (801 1) 편성 0 slot 4: 1 is not a special',
      'guide 0 (801 1) 편성 0 slot 4: empty role',
      'guide 0 (801 1) 편성 0 slot 5: not a student ID',
      'guide 0 (801 1) 편성 1: not 6 slots',
      'guide 0 (801 1) 편성 1: no student',
      'guide 0 (801 1) substitute 0: no such 편성',
      'guide 0 (801 1) substitute 0: no such slot',
      'guide 0 (801 1) substitute 1: no student',
      'guide 0 (801 1) substitute 2: 3 is not a special',
    ]);
  });

  it('counts two 폼 as one when only the lower ID names the link', () => {
    const oneSided: GuideStudent[] = [
      { id: 7, role: 'striker', linkedStudentId: 8 },
      { id: 8, role: 'striker' },
      { id: 11, role: 'special' },
    ];
    const party = written({
      parties: [
        { slots: [member(8), member(7), null, null, member(11), null], videoId: 'ggggggggggg' },
      ],
    });
    expect(guideListProblems([party], oneSided)).toEqual([
      'guide 0 (801 1) 편성 0 slot 1: a student twice',
    ]);
  });

  it('names a stranger field in a video, a 편성, a slot and a substitute', () => {
    const typo = written({
      parties: [
        {
          slots: [
            { studentId: 1, roles: '가짜 역할' } as never,
            member(2),
            member(3),
            null,
            member(11),
            null,
          ],
          videoId: 'ggggggggggg',
          video: 'no',
        } as never,
      ],
      substitutes: [{ party: 0, slot: 3, studentIds: [4], student: 4 } as never],
      videos: [
        {
          videoId: 'ggggggggggg',
          channel: '가짜 채널',
          language: 'ko',
          server: 'kr',
          title: '가짜 제목',
          link: 'x',
        },
      ] as never,
    });
    expect(guideListProblems([typo])).toEqual([
      'guide 0 (801 1) video 0: unknown field link',
      'guide 0 (801 1) 편성 0: unknown field video',
      'guide 0 (801 1) 편성 0 slot 0: unknown field roles',
      'guide 0 (801 1) substitute 0: unknown field student',
    ]);
  });
});
