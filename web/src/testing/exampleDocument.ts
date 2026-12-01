// Test support: the example document of spec 6.3, as TypeScript. Not part of the app.
//
// The same document is server/src/test/resources/tactic/spec-6.3-example.json, which the server
// tests save. A JSON import would widen `kind` to string (TS1360 with `satisfies`), so the content
// is written again here and exampleDocument.test.ts checks that the two are equal.
import type { TacticDocument } from '../api';

export const EXAMPLE_DOCUMENT = {
  schemaVersion: 1,
  parties: [
    {
      name: '1파티',
      members: [
        {
          slot: 'striker1',
          studentId: 10001,
          assist: false,
          spec: { star: 5, weaponStar: 3, skills: { ex: 5, basic: 10 } },
        },
        { slot: 'special1', studentId: 20001, assist: true },
      ],
      startSkills: [10001, 20001],
      startHp: { value: 6000, unit: 'man' },
      steps: [
        {
          kind: 'card',
          id: 's1',
          timing: { type: 'cost', value: 6.5 },
          blocks: [
            {
              type: 'ex',
              id: 'b1',
              studentId: 20001,
              target: { kind: 'student', studentId: 10001 },
            },
            { type: 'ex', id: 'b2', studentId: 10001, target: { kind: 'boss' } },
          ],
          memo: '치명타가 안 뜨면 다시 시작',
        },
        {
          kind: 'card',
          id: 's2',
          timing: { type: 'timeRemaining', value: '03:30.000' },
          blocks: [
            { type: 'gimmick', id: 'b3', gimmickId: 31 },
            { type: 'ex', id: 'b4', studentId: 10001, target: { kind: 'gimmick', gimmickId: 32 } },
          ],
        },
        { kind: 'divider', id: 's3', label: '2페이즈' },
        {
          kind: 'card',
          id: 's4',
          timing: { type: 'none' },
          blocks: [
            { type: 'custom', id: 'b5', label: '목록에 없는 기믹' },
            {
              type: 'ex',
              id: 'b6',
              studentId: 10001,
              variant: '변형 이름',
              target: { kind: 'custom', label: '좌 컨트롤러' },
            },
          ],
        },
      ],
    },
  ],
} as const satisfies TacticDocument;
