import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type pg from 'pg';
import { fakeOidcUrl } from './fake-oidc';
import {
  READ_AUTHOR_NAME,
  READ_BOSS,
  READ_GIMMICKS,
  READ_STUDENTS,
  READ_TACTICS,
  SEEDED_AT,
} from './tactics';
import {
  connectTestDatabase,
  E2E_ASSETS_ROOT,
  E2E_SCHEMA_PREFIX,
  e2eAssetsFolder,
  e2eSchema,
  isStaleE2eSchema,
  quoted,
} from './test-database';

/**
 * A 1×1 lossless WebP made by hand for this test (one blue pixel, 32 bytes, no game image). The
 * browser must really draw it, so unlike the server tests' made-up files it has picture data.
 */
const TEST_ICON = Buffer.from('UklGRhgAAABXRUJQVlA4TAwAAAAvAAAAAChklZrd/wA=', 'base64');

/** The copy command's key rule: `students/icon/{id}-{first 12 hex digits of SHA-256}.webp`. */
function studentIconKey(id: number, bytes: Buffer): string {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  return `students/icon/${id}-${hash}.webp`;
}

/**
 * A 1×1 gray PNG made by hand (no game image), standing in for every UI icon of step 11d: the
 * terrain and type icons and the class lettering. The browser uses it as a CSS mask.
 */
const TEST_UI_ICON = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/** The UI icon rows of migration V12 (kind, code), all given the test icon. */
const UI_ICON_ROWS = [
  ['terrain', 'street'],
  ['terrain', 'outdoor'],
  ['terrain', 'indoor'],
  ['type', 'attack'],
  ['type', 'defense'],
  ['class', 'striker'],
  ['class', 'special'],
] as const;

/** The copy command's key rule for a UI icon: `ui/{kind}/{code}-{first 12 hex digits}.png`. */
export function uiIconKey(kind: string, code: string): string {
  const hash = createHash('sha256').update(TEST_UI_ICON).digest('hex').slice(0, 12);
  return `ui/${kind}/${code}-${hash}.png`;
}

/**
 * A boss banner key as the fill recorded it before the banners became WebP (step 11e):
 * `bosses/banner/{key}-{first 12 hex digits}.png`. Such rows are still served; the test PNG stands
 * in for the banner. New uploads are `.webp` (server tests cover those).
 */
export function bossBannerKey(bossKey: string): string {
  const hash = createHash('sha256').update(TEST_UI_ICON).digest('hex').slice(0, 12);
  return `bosses/banner/${bossKey}-${hash}.png`;
}

/** A student entered by hand, with a made-up name and the test icon; student-icons.spec.ts asks for it. */
export const E2E_STUDENT = {
  id: 90001,
  name: '시험학생',
  imageKey: studentIconKey(90001, TEST_ICON),
};

/** A student row of the run: `role` and `tacticRole` are the column codes. */
export type E2eStudent = {
  id: number;
  name: string;
  role: 'striker' | 'special';
  tacticRole: string | null;
  imageKey: string | null;
  /** The form number of a student with two forms (plan step 8, 4.12-8), else null. */
  formNo: number | null;
};

/**
 * Every student the run's schema has: [E2E_STUDENT] and the read tactics' (e2e/tactics.ts).
 */
export const E2E_STUDENTS: E2eStudent[] = [
  { ...E2E_STUDENT, role: 'striker', tacticRole: null, formNo: null },
  ...READ_STUDENTS.map((student) => ({
    id: student.id,
    name: student.name,
    role: student.role,
    tacticRole: student.tacticRole,
    formNo: student.formNo,
    imageKey: student.icon ? studentIconKey(student.id, TEST_ICON) : null,
  })),
];

/** Every boss the run's schema has. */
export const E2E_BOSSES = [READ_BOSS];

/** A table of this run's schema. */
function table(name: string): string {
  return `${quoted(e2eSchema())}.${quoted(name)}`;
}

/**
 * The students, with an image key whose file is in this run's asset folder, as the copy command
 * would leave it (the JAR serves that folder under /images/), so the home page renders the
 * student list from the real API. Every one has a unique item, so that a full spec saves.
 */
async function seedBaseData(client: pg.Client): Promise<void> {
  for (const student of E2E_STUDENTS) {
    if (student.imageKey !== null) {
      const file = join(e2eAssetsFolder(), 'objects', ...student.imageKey.split('/'));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, TEST_ICON);
    }
    await client.query(
      `insert into ${table('students')}
         (id, origin, name, role, tactic_role, attack_type, defense_type, released_jp,
          released_global, image_key, form_no, has_unique_item, created_at, updated_at)
       values ($1, 'manual', $2, $3, $4, 'explosion', 'light', true, true, $5, $6, true, now(), now())`,
      [
        student.id,
        student.name,
        student.role,
        student.tacticRole,
        student.imageKey,
        student.formNo,
      ],
    );
  }
  // The UI icons as the copy and fill commands would leave them (step 11d).
  for (const [kind, code] of UI_ICON_ROWS) {
    const key = uiIconKey(kind, code);
    const file = join(e2eAssetsFolder(), 'objects', ...key.split('/'));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, TEST_UI_ICON);
    await client.query(
      `update ${table('ui_icons')} set storage_key = $1, copied_from = source_url
        where kind = $2 and code = $3`,
      [key, kind, code],
    );
  }
}

/**
 * The read screen's data (plan step 7, section 8): the boss and the gimmicks of the test
 * documents, an author made in SQL with no login (resetAccounts leaves it, as it has no identity
 * of a test subject) and the author's four link-shared tactics with the documents the server
 * tests save. No party summary: the read screen does not use one (a statistics test of step 12
 * must leave these rows out).
 */
async function seedReadData(client: pg.Client): Promise<void> {
  await client.query(
    `insert into ${table('bosses')}
       (key, origin, name, supports_total_assault, supports_grand_assault, armor_type,
        sub_armor_type, max_difficulty_jp, max_difficulty_global, attack_type, attack_type_insane,
        created_at, updated_at)
     values ($1, 'manual', $2, true, false, $3, $4, $5, $5, $6, $7, now(), now())`,
    [
      READ_BOSS.key,
      READ_BOSS.name,
      READ_BOSS.armorType,
      READ_BOSS.subArmorType,
      READ_BOSS.maxDifficulty,
      READ_BOSS.attackType,
      READ_BOSS.attackTypeInsane,
    ],
  );
  // A boss banner row as the upload and fill commands left it before the WebP change (step 11e).
  const banner = bossBannerKey(READ_BOSS.key);
  const bannerFile = join(e2eAssetsFolder(), 'objects', ...banner.split('/'));
  mkdirSync(dirname(bannerFile), { recursive: true });
  writeFileSync(bannerFile, TEST_UI_ICON);
  await client.query(
    `update ${table('bosses')} set banner_key = $1, banner_source_url = 'upload',
       banner_copied_from = 'upload' where key = $2`,
    [banner, READ_BOSS.key],
  );
  await client.query(`insert into ${table('boss_terrains')} (boss_key, terrain) values ($1, $2)`, [
    READ_BOSS.key,
    READ_BOSS.terrain,
  ]);
  for (const gimmick of READ_GIMMICKS) {
    await client.query(
      `insert into ${table('gimmicks')}
         (id, boss_key, name, category, player_action, arrow_before, display_order, active,
          created_at, updated_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, now(), now())`,
      [
        gimmick.id,
        gimmick.bossKey,
        gimmick.name,
        gimmick.bossKey === null ? null : 'field_object',
        gimmick.playerAction,
        gimmick.arrowBefore,
        gimmick.id,
        gimmick.active,
      ],
    );
  }

  const author = await client.query<{ id: string }>(
    `insert into ${table('users')} (display_name, role, created_at, terms_version, terms_agreed_at)
     values ($1, 'member', $2, 1, $2) returning id`,
    [READ_AUTHOR_NAME, SEEDED_AT],
  );
  for (const tactic of READ_TACTICS) {
    await client.query(
      `insert into ${table('tactics')}
         (public_id, author_id, title, description, boss_key, content, terrain, armor_type,
          difficulty, visibility, is_fork, video_url, score,
          document, document_schema_version, revision, created_at, updated_at, published_at)
       values ($1, $2, $3, $4, $5, 'total_assault', $6, $7, 'insane', 'link', false, $8,
         $9, $10::jsonb, 2, 0, $11, $11, $11)`,
      [
        tactic.publicId,
        author.rows[0].id,
        tactic.title,
        tactic.description,
        READ_BOSS.key,
        READ_BOSS.terrain,
        READ_BOSS.armorType,
        tactic.videoUrl,
        tactic.score,
        withLastPartyTime(tactic.document, tactic.clearTime),
        SEEDED_AT,
      ],
    );
  }
}

/** [document] with [clearTime] in its last party, where a clear time lives (spec 6.3). */
function withLastPartyTime(document: string, clearTime: string | null): string {
  const parsed = JSON.parse(document) as { parties: Record<string, unknown>[] };
  const last = parsed.parties.at(-1);
  if (clearTime !== null && last) last.clearTime = clearTime;
  return JSON.stringify(parsed);
}

/** This run's asset folder, and old ones that a killed run left behind (same rule as schemas). */
function removeAssetFolders(mine: string, now: number): void {
  let names: string[];
  try {
    names = readdirSync(E2E_ASSETS_ROOT);
  } catch {
    return; // No folder yet.
  }
  for (const name of names) {
    if (name !== mine && !isStaleE2eSchema(name, now)) continue;
    try {
      rmSync(join(E2E_ASSETS_ROOT, name), { recursive: true, force: true, maxRetries: 3 });
    } catch (error) {
      // A temp folder: the next run removes it once it is stale.
      console.warn(`Could not remove the e2e asset folder ${name}: ${String(error)}`);
    }
  }
}

async function dropE2eSchemas(): Promise<void> {
  const mine = e2eSchema();
  const now = Date.now();
  removeAssetFolders(mine, now);
  const client = await connectTestDatabase();
  try {
    const found = await client.query<{ nspname: string }>(
      'select nspname from pg_namespace where starts_with(nspname, $1)',
      [E2E_SCHEMA_PREFIX],
    );
    for (const { nspname } of found.rows) {
      // A young schema that is not ours may belong to a run that is still going.
      if (nspname !== mine && !isStaleE2eSchema(nspname, now)) continue;
      await client.query(`drop schema if exists ${quoted(nspname)} cascade`);
    }
  } finally {
    await client.end();
  }
}

/**
 * Gives the fake provider the one callback it accepts: the one the JAR builds from its own address
 * ({baseUrl}/login/oauth2/code/google). Only now are both ports known (playwright.config.ts).
 */
async function registerCallback(): Promise<void> {
  const jarPort = process.env.MOLLU_E2E_JAR_PORT;
  if (!jarPort) throw new Error('MOLLU_E2E_JAR_PORT is not set: the JAR has not started.');
  const response = await fetch(`${fakeOidcUrl()}/control/redirect-uri`, {
    method: 'POST',
    body: `http://localhost:${jarPort}/login/oauth2/code/google`,
  });
  if (response.status !== 204) {
    throw new Error(`The fake provider refused the callback: ${await response.text()}`);
  }
}

/**
 * Runs after the JAR has started (it created this run's schema through Flyway). Gives the fake
 * provider the JAR's callback, and puts the base data and the read screen's tactics the tests
 * need into that schema, and the test icon into this run's asset folder. The function it returns
 * runs when the tests end and drops this run's schema and asset folder, and old ones that a
 * killed run left behind (e2e/reaper.ts cleans up after a run stopped before its end).
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  try {
    await registerCallback();
    const client = await connectTestDatabase();
    try {
      await seedBaseData(client);
      await seedReadData(client);
    } finally {
      await client.end();
    }
  } catch (error) {
    // Playwright does not run the teardown when the setup fails.
    await dropE2eSchemas();
    throw error;
  }
  return dropE2eSchemas;
}
