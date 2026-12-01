import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// GyeonggiTitle ships as Gyeonggi Province's official files, unmodified (docs/design/direction.md
// 3.1, plan 14.2): no subset, no new format, only an ASCII name. NOTICE.txt beside them records the
// SHA-256 of each file as it came out of the official bundle, and the license text the site serves
// ends with that notice (plan 14.5). A changed file, a line-ending conversion or a third weight
// added by mistake fails here. e2e/theme.spec.ts checks the same hashes on what the JAR serves.

// Paths, not URLs: under jsdom, URL is jsdom's, which node:fs does not take.
const FOLDER = join(import.meta.dirname, 'fonts', 'gyeonggi-title');
const NOTICE = readFileSync(join(FOLDER, 'NOTICE.txt'), 'utf8');
const LICENSES = readFileSync(
  join(import.meta.dirname, '..', 'public', 'licenses', 'fonts.txt'),
  'utf8',
);

/** The `<sha-256>  <file name>` lines of NOTICE.txt, as file name to hash. */
function recordedHashes(): Map<string, string> {
  return new Map(
    [...NOTICE.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(([, hash, name]) => [name, hash]),
  );
}

function sha256(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

describe('the GyeonggiTitle files', () => {
  it('are the two weights, Medium and Bold, in one format', () => {
    const fonts = readdirSync(FOLDER)
      .filter((name) => name !== 'NOTICE.txt')
      .sort();
    expect(fonts).toEqual(['GyeonggiTitle-Bold.woff', 'GyeonggiTitle-Medium.woff']);
  });

  it('are byte for byte the files NOTICE.txt records', () => {
    const recorded = recordedHashes();
    expect([...recorded.keys()].sort()).toEqual([
      'GyeonggiTitle-Bold.woff',
      'GyeonggiTitle-Medium.woff',
    ]);
    for (const [name, hash] of recorded) {
      expect(sha256(join(FOLDER, name)), name).toBe(hash);
    }
  });

  it('have their notice at the end of the license text the site serves', () => {
    expect(NOTICE).toContain('권리자: 경기도');
    expect(LICENSES.endsWith(NOTICE)).toBe(true);
    // The Pretendard license stays first and whole (e2e/theme.spec.ts compares it word for word).
    expect(LICENSES.startsWith('Copyright (c) 2021, Kil Hyung-jin')).toBe(true);
  });
});
