import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HOST_REFUSED, OFFICIAL_PICTURE_REASONS } from './OfficialPictureBox';

// The box speaks in one style, 해요체, as the approved host-stop sentence does.
describe('official picture box wording', () => {
  it('says every reason in 해요체', () => {
    const formal = Object.entries(OFFICIAL_PICTURE_REASONS).filter(([, text]) =>
      /니다\.?$/.test(text),
    );
    expect(formal).toEqual([]);
    expect(OFFICIAL_PICTURE_REASONS.fileChanged).toBe('받은 파일이 바뀌어 올리지 않았어요.');
  });

  it('has a text for every reason the server can give', () => {
    const reasons = readFileSync(
      join(
        import.meta.dirname,
        '../../../server/src/main/kotlin/mollu/archive/officialpicture/OfficialPictureRequests.kt',
      ),
      'utf8',
    );
    const server = [...reasons.matchAll(/^\s+[A-Z_]+\("([a-zA-Z]+)"\),?$/gm)].map((m) => m[1]);
    const states = new Set([
      'waiting',
      'fetching',
      'fetched',
      'done',
      'failed',
      'coupon',
      'key_art',
      'main_chapter',
    ]);
    expect(server.length).toBeGreaterThan(20);
    expect(
      server.filter((reason) => !states.has(reason) && !(reason in OFFICIAL_PICTURE_REASONS)),
    ).toEqual([]);
    expect(OFFICIAL_PICTURE_REASONS.interrupted).toMatch(/다시 요청/);
  });

  it('keeps the approved host-stop sentence and has no 습니다 left in the box', () => {
    expect(HOST_REFUSED).toBe(
      '이미지 서버가 요청을 거절했어요. 주소가 틀려도 이렇게 나올 수 있으니 주소를 먼저 확인해 주세요.',
    );
    const source = readFileSync(join(import.meta.dirname, 'OfficialPictureBox.tsx'), 'utf8');
    expect(source.match(/[가-힣]+니다/g) ?? []).toEqual([]);
  });
});
