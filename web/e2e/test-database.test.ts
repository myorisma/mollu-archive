// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { E2E_STALE_AFTER_MS, isStaleE2eSchema } from './test-database';

// The rule that decides which leftover schemas and asset folders of other runs are dropped. A unit
// test (Vitest), not a browser test: it sits next to the file it tests, and Playwright only takes
// *.spec.ts (playwright.config.ts).

const now = Date.now();
const nameOf = (started: number, pid: number) => `mollu_e2e_${started}_${pid}`;

/** The number of a process that has ended: a child that ran and is gone. */
function endedPid(): number {
  const child = spawnSync(process.execPath, ['-e', '']);
  if (child.pid === undefined) throw new Error('The child did not start');
  return child.pid;
}

describe('isStaleE2eSchema', () => {
  it('keeps the schema of a run whose Playwright is still there, however long it has gone', () => {
    // Longer than the old 30-minute rule, which dropped a running worktree's schema.
    expect(isStaleE2eSchema(nameOf(now - 45 * 60 * 1000, process.pid), now)).toBe(false);
  });

  it('drops the schema of a run whose Playwright has ended', () => {
    expect(isStaleE2eSchema(nameOf(now - 60 * 1000, endedPid()), now)).toBe(true);
  });

  it('drops a schema past the limit even when its number is taken, as it then is another process', () => {
    expect(isStaleE2eSchema(nameOf(now - E2E_STALE_AFTER_MS - 1, process.pid), now)).toBe(true);
  });

  it('drops a name it cannot read, which no run made', () => {
    expect(isStaleE2eSchema('mollu_e2e_', now)).toBe(true);
    expect(isStaleE2eSchema('mollu_e2e_old', now)).toBe(true);
    expect(isStaleE2eSchema(`mollu_e2e_${now}`, now)).toBe(true);
  });
});
