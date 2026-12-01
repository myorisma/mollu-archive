import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectTestDatabase, e2eAssetsFolder, e2eSchema, quoted } from './test-database.ts';

// Cleans up after a browser test run that was stopped before its end. Playwright stops its web
// servers, and the global teardown drops the run's schema and asset folder, only when the
// Playwright process gets to its own end: the tests passed or failed, or Ctrl+C reached it. Two
// ways of stopping a run do not let it:
//
// - Playwright's process is killed (taskkill /F, a closed terminal). Nothing runs in it then.
// - What started Playwright goes away and Playwright is left running. Ctrl+C on `mollu e2e`
//   reaches Gradle's client only: Gradle's daemon, which runs Playwright, is not in that
//   terminal. The daemon cancels the task by ending the one process it started (cmd.exe), and
//   on Windows that process's children (npm, Playwright, the servers) live on.
//
// playwright.config.ts starts this file once per run, from Playwright's main process, and this
// watches that process once a second. When it has ended, however it ended, this kills what is
// left of the run (the processes whose command line has the run's name: both web servers and the
// shells around them), drops the run's schema and removes its asset folder. For the second case
// it also watches the processes that Playwright was started from (Windows only, where the case
// happens): when one of them ends, it kills Playwright with all its children, and then cleans up
// as above. After a normal run there is nothing left, and this ends after one look.
//
// Two stages, because a tree kill of Playwright (taskkill /T) would also kill a child of it. The
// first stage starts the second and ends at once; the second has no living parent, so no tree kill
// reaches it. (A pipe from Playwright that ends with it would tell sooner than a look a second,
// but on Windows the second stage's inherited end of it closed when the first stage ended.)
//
// Plain Node runs this file (not Playwright's loader), so imports name the .ts file.

/** Lines about runs this had to clean up, and its own failures. Normal runs write nothing. */
const LOG = join(tmpdir(), 'mollu-e2e-reaper.log');
const WATCH_EVERY_MS = 1000;
/** Looks between two checks of the start times (Windows): a PowerShell each time, not each look. */
const IDENTITY_EVERY = 15;

function log(line: string): void {
  try {
    appendFileSync(LOG, `${new Date().toISOString()} ${e2eSchema()} ${line}\n`);
  } catch {
    // Nowhere to say it.
  }
}

function powershell(script: string): string {
  return spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
  }).stdout;
}

/**
 * The processes whose command line has the run's name, but not the one asking. playwright.config.ts
 * puts the name into the commands of both web servers (and Playwright's shell around each).
 */
function processesOfRun(run: string): number[] {
  if (process.platform === 'win32') {
    const found = powershell(
      'Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and ' +
        `$_.CommandLine -like '*${run}*' } | ForEach-Object { $_.ProcessId }`,
    );
    return found.split(/\s+/).filter(Boolean).map(Number);
  }
  const found = spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8' }).stdout;
  return found
    .split('\n')
    .filter((line) => line.includes(run))
    .map((line) => Number(line.trim().split(/\s+/)[0]))
    .filter((pid) => pid !== process.pid);
}

/**
 * A process as Windows knows it: its number and when it started. A number alone is not enough, as
 * Windows gives the number of an ended process to a new one, sometimes within a second.
 */
interface Known {
  pid: number;
  started: number;
}

/** Number → parent and start time of the processes [filter] picks (Windows, WQL). */
function processTable(filter?: string): Map<number, { parent: number; started: number }> {
  const table = powershell(
    `Get-CimInstance Win32_Process${filter ? ` -Filter "${filter}"` : ''} | ForEach-Object { ` +
      '"$($_.ProcessId) $($_.ParentProcessId) $($_.CreationDate.ToFileTimeUtc())" }',
  );
  const processes = new Map<number, { parent: number; started: number }>();
  for (const line of table.split(/\r?\n/)) {
    const [id, parent, started] = line.trim().split(' ').map(Number);
    if (id) processes.set(id, { parent, started });
  }
  return processes;
}

/**
 * The parent of [pid], its parent and so on (Windows). A parent counts only when it is older than
 * its child: a parent that has ended may have left its number to a newer, unrelated process.
 */
function ancestorsOf(
  pid: number,
  processes: Map<number, { parent: number; started: number }>,
): Known[] {
  const chain: Known[] = [];
  let current = processes.get(pid);
  while (current) {
    const parentPid = current.parent;
    const parent = processes.get(parentPid);
    if (!parent || parent.started > current.started || chain.some((p) => p.pid === parentPid)) {
      break;
    }
    chain.push({ pid: parentPid, started: parent.started });
    current = parent;
  }
  return chain;
}

/**
 * Which of [known] are still the same processes: the number is there and started then. Null when
 * the question got no answer at all (PowerShell failed): the caller has just seen one of the numbers
 * there, so an empty answer says nothing, and must not count as "all ended".
 */
function stillThere(known: Known[]): Set<number> | null {
  const now = processTable(known.map((p) => `ProcessId=${p.pid}`).join(' OR '));
  if (now.size === 0) return null;
  return new Set(known.filter((p) => now.get(p.pid)?.started === p.started).map((p) => p.pid));
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: there, but not ours to signal.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function kill(pid: number): void {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
  } else {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

/**
 * Looks at Playwright's process once a second. Once it has ended, cleans up and ends. Once a process
 * it was started from has ended first, kills it with its children (the next look cleans up).
 *
 * On Windows a number is checked together with its start time, because the number of an ended
 * process can go to a new one: Playwright's number to, say, another worktree's browser between two
 * looks, which must not be killed. A look a second only asks whether the number is there (cheap);
 * the start times are compared before every kill, and every IDENTITY_EVERY looks, so that a number
 * that went to a new process counts as ended.
 */
function watch(playwright: number): void {
  // Without Playwright's start time nothing can be checked, so then it only waits for the number to go.
  const table = process.platform === 'win32' ? processTable() : null;
  const started = table?.get(playwright)?.started;
  const self: Known | null = started === undefined ? null : { pid: playwright, started };
  const ancestors = table && self ? ancestorsOf(playwright, table) : [];
  let looks = 0;
  let killed = false;

  function finish(): void {
    clearInterval(timer);
    cleanUp()
      .catch((error: unknown) => log(`failed: ${String(error)}`))
      .finally(() => process.exit(0));
  }

  const timer = setInterval(() => {
    looks += 1;
    if (!isAlive(playwright)) {
      finish();
      return;
    }
    let gone = ancestors.find((p) => !isAlive(p.pid));
    if (self && (gone !== undefined || looks % IDENTITY_EVERY === 0)) {
      const same = stillThere([self, ...ancestors]);
      // No answer: nothing is killed on a guess. The next look asks again.
      if (!same) return;
      if (!same.has(playwright)) {
        log(`Playwright's number ${playwright} now belongs to another process`);
        finish();
        return;
      }
      gone ??= ancestors.find((p) => !same.has(p.pid));
    }
    if (gone === undefined || killed) return;
    killed = true;
    log(`process ${gone.pid}, which Playwright (${playwright}) was started from, ended`);
    kill(playwright);
  }, WATCH_EVERY_MS);
}

async function cleanUp(): Promise<void> {
  const run = e2eSchema();
  const left = processesOfRun(run);
  for (const pid of left) kill(pid);
  if (left.length) log(`killed ${left.join(', ')}`);

  const client = await connectTestDatabase();
  try {
    const found = await client.query('select 1 from pg_namespace where nspname = $1', [run]);
    if (found.rowCount) {
      await client.query(`drop schema if exists ${quoted(run)} cascade`);
      log('dropped the schema');
    }
  } finally {
    await client.end();
  }
  // The JAR may hold a file for a moment after it was killed.
  rmSync(e2eAssetsFolder(), { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

if (import.meta.main) {
  const second = process.argv.indexOf('--playwright');
  if (second >= 0) {
    watch(Number(process.argv[second + 1]));
  } else {
    // The first stage, a child of Playwright's main process.
    spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), '--playwright', String(process.ppid)],
      { stdio: 'ignore', detached: true, windowsHide: true },
    ).unref();
  }
}
