import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import pg from 'pg';

export const E2E_SCHEMA_PREFIX = 'mollu_e2e_';
/**
 * Past this, a schema counts as stale even when a process has its run's number: that number then
 * belongs to another process by now. Far longer than any run.
 */
export const E2E_STALE_AFTER_MS = 12 * 60 * 60 * 1000;

/** True while a process with this number exists (EPERM: there, but not ours to signal). */
function processExists(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * True when the run that made the schema is over: its Playwright process (the number in the name)
 * has ended, or the schema is older than E2E_STALE_AFTER_MS. A name without a readable time and
 * number was not made by a test run and counts as stale. The test database is on this machine, so
 * the number is a process of this machine.
 *
 * Not by age alone: with runs in several worktrees at once, a run that ended dropped the schema
 * of another run that had been going for longer than the old 30-minute limit.
 */
export function isStaleE2eSchema(name: string, now: number): boolean {
  // mollu_e2e_<epoch millis>_<pid>
  const match = /^mollu_e2e_(\d+)_(\d+)$/.exec(name);
  if (!match) return true;
  return now - Number(match[1]) > E2E_STALE_AFTER_MS || !processExists(Number(match[2]));
}

export interface TestDatabase {
  jdbcUrl: string;
  user: string;
  password: string;
}

/** TEST_DB_* from the environment, or else from `.env` in the repository root. */
export function testDatabase(): TestDatabase {
  let file: Record<string, string | undefined> = {};
  try {
    file = parseEnv(readFileSync(fileURLToPath(new URL('../../.env', import.meta.url)), 'utf8'));
  } catch {
    // No .env: the environment variables must be there.
  }
  const setting = (key: string): string => {
    const value = process.env[key] ?? file[key];
    if (value === undefined) {
      throw new Error(`${key} is not set. Put it in .env in the repository root.`);
    }
    return value;
  };
  return {
    jdbcUrl: setting('TEST_DB_URL'),
    user: setting('TEST_DB_USER'),
    password: setting('TEST_DB_PASSWORD'),
  };
}

/** A connection to the test database. The caller ends it. */
export async function connectTestDatabase(): Promise<pg.Client> {
  const db = testDatabase();
  // Not `connectionString`: pg lets the URL's (missing) user and password win over these.
  const url = new URL(db.jdbcUrl.replace(/^jdbc:/, ''));
  const client = new pg.Client({
    host: url.hostname,
    port: Number(url.port || 5432),
    database: url.pathname.slice(1),
    user: db.user,
    password: db.password,
  });
  await client.connect();
  return client;
}

/** A schema, table or column name for SQL. Only the plain names this schema uses get through. */
export function quoted(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) throw new Error(`Unexpected name: ${name}`);
  return `"${name}"`;
}

/**
 * The schema of this run. Playwright loads the config again in every worker process, so the name
 * is kept in an environment variable that the workers inherit.
 */
export function e2eSchema(): string {
  process.env.MOLLU_E2E_SCHEMA ??= `${E2E_SCHEMA_PREFIX}${Date.now()}_${process.pid}`;
  return process.env.MOLLU_E2E_SCHEMA;
}

/**
 * The runs' local asset stores live here, one folder per run named like its schema, so that both
 * go away together and an old folder is recognised by the same rule (isStaleE2eSchema).
 */
export const E2E_ASSETS_ROOT = join(tmpdir(), 'mollu-e2e-assets');

/** This run's local asset store: `<OS temp folder>/mollu-e2e-assets/<schema>`. */
export function e2eAssetsFolder(): string {
  return join(E2E_ASSETS_ROOT, e2eSchema());
}

/** `mollu.assets.store` for the JAR: this run's folder as a `file:` URL with the trailing slash. */
export function e2eAssetsStore(): string {
  return `${pathToFileURL(e2eAssetsFolder()).href}/`;
}
