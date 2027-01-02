// Types come from src/generated/api.d.ts, which is generated from the server's OpenAPI document.
// Nothing here writes the shape of a response by hand.
import type { components, operations } from './generated/api';

export type StudentList = components['schemas']['StudentListResponse'];
export type Student = components['schemas']['StudentResponse'];
/** One student with the detail blocks (spec 8 `GET /students/{id}`; Step 12 plan A6.2). */
export type StudentDetail = components['schemas']['StudentDetailResponse'];
export type StudentSkill = components['schemas']['StudentSkillResponse'];
export type StudentWeapon = components['schemas']['StudentWeaponResponse'];
export type EquipmentSlot = components['schemas']['EquipmentSlotResponse'];
export type StudentGear = components['schemas']['StudentGearResponse'];
export type FavoriteGift = components['schemas']['FavoriteGiftResponse'];
export type StudentExTag = components['schemas']['StudentExTag'];
export type BossList = components['schemas']['BossListResponse'];
export type Boss = components['schemas']['BossResponse'];
export type SeasonList = components['schemas']['SeasonListResponse'];
export type Season = components['schemas']['SeasonResponse'];
/** The UI pictures (step 11d, spec 7 `GET /icons`): an address, or none to show the name alone. */
export type Icons = components['schemas']['IconsResponse'];
export type SeasonFilter = NonNullable<operations['seasons']['parameters']['query']>;

export type TacticResponse = components['schemas']['TacticResponse'];
export type TacticContent = components['schemas']['TacticContent'];
export type TacticDocument = components['schemas']['TacticDocument'];
export type TacticBoss = components['schemas']['TacticBoss'];
export type TacticSeason = components['schemas']['TacticSeason'];
export type TacticStudent = components['schemas']['TacticStudent'];
export type TacticGimmick = components['schemas']['TacticGimmick'];
export type Party = components['schemas']['Party'];
export type Member = components['schemas']['Member'];
export type MemberSpec = components['schemas']['MemberSpec'];
export type StartHp = components['schemas']['StartHp'];
export type Step = components['schemas']['Step'];
export type CardStep = components['schemas']['CardStep'];
export type DividerStep = components['schemas']['DividerStep'];
export type Timing = components['schemas']['Timing'];
export type Block = components['schemas']['Block'];
export type Target = components['schemas']['Target'];
export type ArmorType = TacticContent['armorType'];
/** A stage enemy's armour: the [ArmorType]s and `normal` (일반). */
export type EventStageArmor = components['schemas']['EventStageResponse']['armorTypes'][number];
export type Content = TacticContent['content'];
export type Terrain = TacticContent['terrain'];
export type Difficulty = TacticContent['difficulty'];
/** A boss's attack type (spec 5 "공격 타입 (boss)"); `normal` is 일반. */
export type BossAttackType = NonNullable<Boss['attackType']>;
export type Slot = Member['slot'];
export type Visibility = TacticResponse['visibility'];
export type TacticForkedFrom = components['schemas']['TacticForkedFrom'];
export type VisibilityResponse = components['schemas']['VisibilityResponse'];
export type LikeResponse = components['schemas']['LikeResponse'];

// The editor's API (plan step 8, sections 3.2, 3.3 and 4.3 to 4.5).
export type CreateTacticRequest = components['schemas']['CreateTacticRequest'];
export type CreateTacticResponse = components['schemas']['CreateTacticResponse'];
export type TacticEditResponse = components['schemas']['TacticEditResponse'];
/** An admin's removal of card pictures, told to the author (spec 11.4). */
export type PictureRemoval = components['schemas']['PictureRemoval'];
/** A card picture as the edit and read answers list it, by its ID (plan 2026-12-08-card-pictures). */
export type TacticPicture = components['schemas']['TacticPicture'];
/** 그림 지우기's find (spec 8 `find-by-address`): the thumbnail, the tactic's ID, the family's size. */
export type FoundCardPicture = components['schemas']['FoundCardPictureResponse'];
/** The upload's answer: the picture's ID with its addresses and size. */
export type CardPicture = components['schemas']['CardPictureResponse'];
export type AdminSettings = components['schemas']['AdminSettingsResponse'];
/** A row of 설정's suspended members (spec 11.3). */
export type SuspendedMember = components['schemas']['SuspendedMemberResponse'];
export type SaveTacticRequest = components['schemas']['SaveTacticRequest'];
export type SaveTacticResponse = components['schemas']['SaveTacticResponse'];
export type SaveDraftRequest = components['schemas']['SaveDraftRequest'];
export type SaveDraftResponse = components['schemas']['SaveDraftResponse'];
export type DiscardDraftResponse = components['schemas']['DiscardDraftResponse'];
export type TacticProblem = components['schemas']['TacticProblem'];
export type TacticError = components['schemas']['TacticError'];
/** Why the server refused a field of a tactic (spec 6.5), the `reason` of [TacticError]. */
export type TacticReason = TacticError['reason'];
export type TacticList = components['schemas']['TacticListResponse'];
export type TacticListItem = components['schemas']['TacticListItem'];
export type MyTacticList = components['schemas']['MyTacticListResponse'];
export type MyTacticItem = components['schemas']['MyTacticItem'];
export type MyTacticPreview = components['schemas']['MyTacticPreview'];
/** One owned student of 내 학생 with its values (spec 8 "내 학생"). */
export type MyStudent = components['schemas']['MyStudent'];
export type MyStudentInput = components['schemas']['MyStudentInput'];
export type MyStudents = components['schemas']['MyStudentsResponse'];
export type GimmickList = components['schemas']['GimmickListResponse'];
/** A palette entry: a gimmick of the list, switched-off ones too (spec 8). */
export type Gimmick = components['schemas']['GimmickResponse'];
/** A boss skill of the boss page's 보스 스킬 (spec 11.1 "Exception: boss skill text"). */
export type BossSkill = components['schemas']['BossSkillResponse'];
export type RaidGrade = components['schemas']['TrophyResponse']['grade'];

// The 미래시 (spec 7, 8 `GET /forecast`; plan section 5).
export type Forecast = components['schemas']['ForecastResponse'];
export type ForecastItem = components['schemas']['ForecastItemResponse'];
export type ForecastPickup = components['schemas']['ForecastPickupResponse'];
export type ForecastStudent = components['schemas']['ForecastStudentResponse'];
export type ScheduleKind = ForecastItem['kind'];
export type Home = components['schemas']['HomeResponse'];
export type HomeBirthday = components['schemas']['HomeBirthday'];
export type HomeCampaign = components['schemas']['HomeCampaign'];
export type HomeOffer = components['schemas']['HomeOffer'];
export type DungeonType = components['schemas']['ForecastTimeAttackResponse']['dungeonType'];
export type CampaignArea = components['schemas']['CampaignEntry']['areas'][number];
export type RecollectMode = components['schemas']['RecollectEntry']['mode'];

// 이벤트 스토리 (spec 8 `GET /events`, `GET /events/{eventId}`; direction.md 90).
export type EventItem = components['schemas']['EventItemResponse'];
export type EventRun = components['schemas']['EventRunResponse'];
export type EventPeriod = components['schemas']['EventPeriodResponse'];
export type EventDetail = components['schemas']['EventDetailResponse'];
export type EventCurrency = components['schemas']['EventCurrencyResponse'];
export type EventStageDetail = components['schemas']['EventStageDetailResponse'];
export type StageRun = components['schemas']['StageRunResponse'];
export type StageReward = components['schemas']['StageRewardResponse'];
export type StageEnemy = components['schemas']['StageEnemyResponse'];

export type Me = components['schemas']['MeResponse'];
/** Since when and why the admin suspended the member's writing (spec 11.3). */
export type WriteSuspension = components['schemas']['WriteSuspensionResponse'];
/** The new name after the admin's 닉네임 초기화. */
export type DisplayNameResetDone = components['schemas']['DisplayNameResetDoneResponse'];
export type Provider = components['schemas']['IdentityResponse']['provider'];
export type SignupStatus = components['schemas']['SignupStatusResponse'];
export type PendingIdentity = components['schemas']['PendingIdentityResponse'];
export type SignUpRequest = components['schemas']['SignUpRequest'];
export type UpdateMeRequest = components['schemas']['UpdateMeRequest'];
export type GameProfile = components['schemas']['GameProfileResponse'];
export type GameProfileRequest = components['schemas']['GameProfileRequest'];
export type GameServer = GameProfile['server'];
/** The fields a DELETE empties; auto-accept, once said, is only changed. */
export type GameProfileField = 'friendCode' | 'ingameNickname';
export type Passkey = components['schemas']['PasskeyResponse'];
export type LinkStart = components['schemas']['LinkStartResponse'];
export type PasskeyList = Passkey[];

// The confirmed schedule admin screen (plan 2026-11-29-future-schedule, section 5).
export type ScheduleNotice = components['schemas']['ScheduleNotice'];
export type ScheduleEntry = components['schemas']['ScheduleEntryInput'];
export type ScheduleNames = components['schemas']['ScheduleNames'];
export type SchedulePreview = components['schemas']['SchedulePreviewResponse'];
export type ScheduleSaved = components['schemas']['ScheduleSaveResponse'];
export type ScheduleList = components['schemas']['ScheduleListResponse'];
export type MainStoryPicture = components['schemas']['MainStoryPictureResponse'];
// 메인 스토리 (spec 8 `GET /stories/main`; direction.md 91, 91.1).
export type MainStory = components['schemas']['MainStoryResponse'];
export type MainStoryVolume = components['schemas']['MainStoryVolumeResponse'];
export type MainStoryChapter = components['schemas']['MainStoryChapterResponse'];
export type Coupon = components['schemas']['CouponItem'];
export type CouponReward = components['schemas']['CouponReward'];
export type CouponNotice = components['schemas']['CouponNotice'];
export type CouponSaved = components['schemas']['CouponSaveResponse'];
export type CouponList = components['schemas']['CouponListResponse'];
export type LoginGift = components['schemas']['LoginGiftItem'];
// 공식 그림 받기 (official picture fetch plan, section 3).
export type OfficialPictureRequestBody = components['schemas']['OfficialPictureRequestBody'];
export type OfficialPictureRequest = components['schemas']['OfficialPictureRequestView'];
export type OfficialPictureKind = 'coupon' | 'key_art' | 'main_chapter';
export type OfficialPictureList = components['schemas']['OfficialPictureListResponse'];
export type ScheduleError = components['schemas']['ScheduleError'];
export type ScheduleReason = ScheduleError['reason'];
export type Baselines = components['schemas']['BaselinesResponse'];
export type Baseline = components['schemas']['BaselineView'];
export type BaselinesRequest = components['schemas']['BaselinesRequest'];
// The home's 업데이트 소식 (plan 2026-12-22-home-update-news, 3.2).
export type UpdateNotice = components['schemas']['UpdateNoticeView'];
export type UpdateNoticeRequest = components['schemas']['UpdateNoticeRequest'];

/**
 * problem+json as the server writes it: MVC's members, the `code` the screen switches on, and a
 * tactic write's `errors` and `currentRevision` (TacticProblem). Read loosely: nothing is trusted.
 */
type Problem = components['schemas']['ProblemDetail'] & {
  code?: unknown;
  errors?: unknown;
  currentRevision?: unknown;
  existing?: unknown;
};

/**
 * The `code` values the server sends in problem+json (plan step 5, section 6): the security
 * filters' three (`SecurityProblems`), the account API's (`AccountError`), the tactic read's
 * `tacticNotFound` (plan step 7, section 3.3), and the tactic writes' and the tactic list's
 * (`TacticErrors`, plan step 8, section 4.5), with step 11's `invalidFilter` of the public list and
 * `tacticHidden` of the fork (plan step 11, sections 4 and 6.1), the passkeys' three (spec 8), the account settings' five (spec 8, step 13), and the confirmed schedule admin API's six (three of them the update notices').
 */
export type ErrorCode =
  | 'unauthenticated'
  | 'forbidden'
  | 'csrf'
  // 429 from the write request limits (spec 11.4), with `Retry-After`.
  | 'tooManyRequests'
  | 'noPendingIdentity'
  | 'noPendingReconsent'
  | 'termsVersionChanged'
  | 'ageNotConfirmed'
  | 'invalidDisplayName'
  | 'signupClosed'
  | 'alreadyRegistered'
  | 'tacticNotFound'
  | 'tacticRejected'
  | 'draftRejected'
  | 'revisionConflict'
  | 'notAuthor'
  | 'invalidPage'
  | 'invalidFilter'
  | 'tacticHidden'
  | 'passkeyNotAccepted'
  | 'passkeyNotFound'
  | 'invalidPasskeyLabel'
  | 'invalidFriendCode'
  | 'invalidMemberCode'
  | 'invalidNamecardLine'
  | 'studentNotFound'
  // The game profiles (plan 2026-12-22 5.1): the nickname's rule, a server or field that is not one.
  | 'invalidIngameNickname'
  | 'gameProfileNotFound'
  // 내 학생 (spec 8): a value out of its range, a student twice or over 500, a student not owned.
  | 'invalidStudentSpec'
  | 'invalidStudents'
  | 'myStudentNotFound'
  | 'lastSocialAccount'
  | 'identityNotFound'
  | 'providerAlreadyLinked'
  | 'providerOff'
  | 'adminCannotWithdraw'
  | 'adminIdentity'
  | 'scheduleRejected'
  | 'baselinesRejected'
  | 'scheduleNoticeNotFound'
  | 'updateNoticeRejected'
  | 'updateNoticeDuplicate'
  | 'updateNoticeNotFound'
  // 쿠폰's mark: no coupon open now has that code.
  | 'couponNotFound'
  | 'couponRejected'
  | 'officialPictureRejected'
  // 403 from a write of a member whose writing is suspended (spec 11.3).
  | 'writeSuspended';

/** What a tactic write's refusal carries beside its code (TacticProblem). */
export type TacticRefusal = {
  /** The refused fields of `tacticRejected`, with JSON Pointers from the request body. */
  errors?: readonly TacticError[];
  /** The tactic's revision now, which a `revisionConflict` carries when the server knows it. */
  currentRevision?: number | null;
  /** The stored notice an `updateNoticeDuplicate` names. */
  existing?: UpdateNotice | null;
};

/**
 * A response that is not 2xx. `code` is the problem+json `code`, null when there is none. The
 * message is "HTTP n" alone, as before there was a code: screens show it as it is. A tactic
 * write's refusal also has its [errors] (empty for any other answer) and [currentRevision].
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly errors: readonly TacticError[];
  readonly currentRevision: number | null;
  /** The stored update notice of a 409 `updateNoticeDuplicate`, or null. */
  readonly existing: UpdateNotice | null;
  /** The seconds a 429 says to wait (`Retry-After`), or null. */
  readonly retryAfter: number | null;

  constructor(
    status: number,
    code: string | null,
    refusal: TacticRefusal = {},
    retryAfter: number | null = null,
  ) {
    super(`HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.errors = refusal.errors ?? [];
    this.currentRevision = refusal.currentRevision ?? null;
    this.existing = refusal.existing ?? null;
    this.retryAfter = retryAfter;
  }
}

/** The entries of a problem's `errors` that have the shape of [TacticError]; the rest are dropped. */
function tacticErrors(value: unknown): TacticError[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry): entry is TacticError =>
      typeof entry === 'object' &&
      entry !== null &&
      typeof (entry as TacticError).reason === 'string' &&
      typeof (entry as TacticError).path === 'string',
  );
}

/** A problem's `existing` when it has the shape of an [UpdateNotice], else null. */
function updateNoticeOf(value: unknown): UpdateNotice | null {
  if (typeof value !== 'object' || value === null) return null;
  const notice = value as Record<string, unknown>;
  return typeof notice.title === 'string' &&
    typeof notice.noticeDate === 'string' &&
    typeof notice.sourceUrl === 'string'
    ? (value as UpdateNotice)
    : null;
}

async function toApiError(response: Response): Promise<ApiError> {
  let code: string | null = null;
  const refusal: TacticRefusal = {};
  if (response.headers.get('Content-Type')?.includes('json')) {
    try {
      const problem = (await response.json()) as Problem;
      if (typeof problem.code === 'string') code = problem.code;
      refusal.errors = tacticErrors(problem.errors);
      if (Number.isSafeInteger(problem.currentRevision)) {
        refusal.currentRevision = problem.currentRevision as number;
      }
      refusal.existing = updateNoticeOf(problem.existing);
    } catch {
      // Not readable: the status alone.
    }
  }
  // The write limits send the wait in whole seconds (spec 11.4).
  const wait = Number(response.headers.get('Retry-After') ?? Number.NaN);
  return new ApiError(
    response.status,
    code,
    refusal,
    Number.isSafeInteger(wait) && wait > 0 ? wait : null,
  );
}

const ACCEPT = { Accept: 'application/json, application/problem+json' };

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { headers: ACCEPT, signal });
  if (!response.ok) {
    throw await toApiError(response);
  }
  return (await response.json()) as T;
}

/** Every student, in id order. The screen sorts by name itself. */
export function fetchStudents(signal?: AbortSignal): Promise<StudentList> {
  return getJson<StudentList>('/api/v1/students', signal);
}

/** @throws ApiError 404 `studentNotFound` for a student the list does not return. */
export function fetchStudent(id: number, signal?: AbortSignal): Promise<StudentDetail> {
  return getJson<StudentDetail>(`/api/v1/students/${id}`, signal);
}

export function fetchBosses(signal?: AbortSignal): Promise<BossList> {
  return getJson<BossList>('/api/v1/bosses', signal);
}

/** A boss's skills in order; null while they are taken down. @throws ApiError 404 for no such boss. */
export function fetchBossSkills(
  bossKey: string,
  signal?: AbortSignal,
): Promise<BossSkill[] | null> {
  return getJson<components['schemas']['BossSkillListResponse']>(
    `/api/v1/bosses/${encodeURIComponent(bossKey)}/skills`,
    signal,
  ).then((list) => list.skills ?? null);
}

// The 제약해제결전 and 종합전술시험 boss pages (direction.md 88.15).
export type MultiFloorRaidBoss = components['schemas']['MultiFloorRaidSummaryResponse'];
export type MultiFloorRaid = components['schemas']['MultiFloorRaidResponse'];
export type MultiFloorRaidSeason = components['schemas']['MultiFloorRaidSeasonResponse'];
export type Drill = components['schemas']['DrillResponse'];
export type DrillSummary = components['schemas']['DrillSummaryResponse'];
export type DrillSeason = components['schemas']['DrillSeasonResponse'];
export type FloorDrillRun = components['schemas']['FloorDrillRunResponse'];

export function fetchMultiFloorRaids(signal?: AbortSignal): Promise<MultiFloorRaidBoss[]> {
  return getJson<components['schemas']['MultiFloorRaidListResponse']>(
    '/api/v1/multi-floor-raids',
    signal,
  ).then((list) => list.bosses);
}

/** @throws ApiError 404 for no such boss. */
export function fetchMultiFloorRaid(
  bossKey: string,
  signal?: AbortSignal,
): Promise<MultiFloorRaid> {
  return getJson<MultiFloorRaid>(
    `/api/v1/multi-floor-raids/${encodeURIComponent(bossKey)}`,
    signal,
  );
}

export function fetchDrills(signal?: AbortSignal): Promise<DrillSummary[]> {
  return getJson<components['schemas']['DrillListResponse']>('/api/v1/drills', signal).then(
    (list) => list.drills,
  );
}

/** @throws ApiError 404 for no such drill kind. */
export function fetchDrill(dungeonType: string, signal?: AbortSignal): Promise<Drill> {
  return getJson<Drill>(`/api/v1/drills/${encodeURIComponent(dungeonType)}`, signal);
}

export type RankingSeasonList = components['schemas']['RankingSeasonListResponse'];
export type RankingSeason = components['schemas']['RankingSeason'];
export type RankingDifficulty = components['schemas']['RankingDifficulty'];
export type RankingSeasonDetail = components['schemas']['RankingSeasonDetailResponse'];

/** `GET /ranking-stats/seasons`: every season with Japan ranking data, newest Japanese start first. */
export function fetchRankingSeasons(signal?: AbortSignal): Promise<RankingSeasonList> {
  return getJson<RankingSeasonList>('/api/v1/ranking-stats/seasons', signal);
}

/** One season with its whole curve (plan 8). @throws ApiError 404 `rankingSeasonNotFound`. */
export function fetchRankingSeason(
  seasonId: number,
  signal?: AbortSignal,
): Promise<RankingSeasonDetail> {
  return getJson<RankingSeasonDetail>(`/api/v1/ranking-stats/seasons/${seasonId}`, signal);
}

export type BossRewards = components['schemas']['BossRewardsResponse'];
export type RewardItem = components['schemas']['RewardItemResponse'];

/** A boss's 순위 보상 and 점수 보상 (spec 4.1). @throws ApiError 404 for no such boss. */
export function fetchBossRewards(bossKey: string, signal?: AbortSignal): Promise<BossRewards> {
  return getJson<BossRewards>(`/api/v1/bosses/${encodeURIComponent(bossKey)}/rewards`, signal);
}

export function fetchIcons(signal?: AbortSignal): Promise<Icons> {
  return getJson<Icons>('/api/v1/icons', signal);
}

/** What is open in Korea now and what comes next, in three groups (spec 8 `GET /forecast`). */
export function fetchForecast(signal?: AbortSignal): Promise<Forecast> {
  return getJson<Forecast>('/api/v1/forecast', signal);
}

/** Every event opened on some server, not-yet-in-Korea first, then the newest Korean start. */
export function fetchEvents(signal?: AbortSignal): Promise<{ events: EventItem[] }> {
  return getJson<{ events: EventItem[] }>('/api/v1/events', signal);
}

/** @throws ApiError 404 `eventNotFound` for an event the list does not have. */
export function fetchEvent(id: number, signal?: AbortSignal): Promise<EventDetail> {
  return getJson<EventDetail>(`/api/v1/events/${id}`, signal);
}

/** One stage's details per run (spec 7 "Stage details"), read when the stage is chosen. */
export function fetchEventStage(
  eventId: number,
  stageId: number,
  signal?: AbortSignal,
): Promise<EventStageDetail> {
  return getJson<EventStageDetail>(`/api/v1/events/${eventId}/stages/${stageId}`, signal);
}

/** 메인 스토리: every entered chapter in story order (spec 8 `GET /stories/main`). */
export function fetchMainStory(signal?: AbortSignal): Promise<MainStory> {
  return getJson<MainStory>('/api/v1/stories/main', signal);
}

/** This Korean month's birthdays and the latest three Korean notices (spec 8 `GET /home`). */
export function fetchHome(signal?: AbortSignal): Promise<Home> {
  return getJson<Home>('/api/v1/home', signal);
}

/** Seasons, newest first. Filters that are left out are not sent. */
export function fetchSeasons(filter: SeasonFilter = {}, signal?: AbortSignal): Promise<SeasonList> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined) query.set(key, value);
  }
  const search = query.toString();
  return getJson<SeasonList>(`/api/v1/seasons${search ? `?${search}` : ''}`, signal);
}

// Writes and CSRF (plan step 5, sections 4 and 7). The server keeps the CSRF token in the cookie
// XSRF-TOKEN, which this script reads, and wants it back in the header X-XSRF-TOKEN. The cookie
// is not tied to the session: the server only checks that the header equals the cookie.

const CSRF_COOKIE = 'XSRF-TOKEN';
const CSRF_HEADER = 'X-XSRF-TOKEN';

/**
 * Any answer of the server carries the cookie when the request had none. This GET is open to
 * anyone and makes no session (the sign-up state).
 */
const CSRF_SOURCE = '/api/v1/signup';

/**
 * The cookie value as it is. The server does not decode it either: it compares the header with
 * the raw cookie, so a decoded value could differ, and a malformed one would throw.
 */
function csrfToken(): string | null {
  for (const part of document.cookie.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === CSRF_COOKIE) return value.join('=');
  }
  return null;
}

/** A GET whose answer sets the cookie (the server writes one when the request has none). */
async function fetchCsrfToken(): Promise<string | null> {
  await fetch(CSRF_SOURCE, { headers: ACCEPT });
  return csrfToken();
}

/** Forgets the token, so that the next GET gets a new one. The server sets it on path "/". */
function dropCsrfToken(): void {
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is not in every browser yet
  document.cookie = `${CSRF_COOKIE}=; Max-Age=0; Path=/`;
}

/** A body sent as the text it is: a draft pasted on the admin screen, which the server reads. */
export class RawJson {
  readonly text: string;

  constructor(text: string) {
    this.text = text;
  }
}

/**
 * The most a request kept alive past the page may carry: browsers allow 64 KiB for all such
 * requests out at once. A bigger one goes as usual and may be lost with the page.
 */
const KEEPALIVE_BYTES = 60_000;

function write(
  method: string,
  url: string,
  body: unknown,
  token: string | null,
  signal?: AbortSignal,
  keepalive = false,
): Promise<Response> {
  const headers: Record<string, string> = { ...ACCEPT };
  if (token !== null) headers[CSRF_HEADER] = token;
  // A form sets its own multipart type, with the boundary.
  const form = body instanceof FormData;
  if (body !== undefined && !form) headers['Content-Type'] = 'application/json';
  const text =
    body === undefined
      ? undefined
      : form
        ? body
        : body instanceof RawJson
          ? body.text
          : JSON.stringify(body);
  return fetch(url, {
    method,
    headers,
    body: text,
    signal,
    keepalive:
      keepalive &&
      typeof text === 'string' &&
      new TextEncoder().encode(text).length <= KEEPALIVE_BYTES,
  });
}

/**
 * A write with the CSRF token. Without the cookie it gets one first. When the server still says
 * 403 `csrf` (the cookie was dropped meanwhile, by a sign-up or a logout in another tab), it gets
 * a new token and sends once more, never twice.
 *
 * @throws ApiError when the answer is not 2xx.
 */
async function send(
  method: string,
  url: string,
  body?: unknown,
  signal?: AbortSignal,
  keepalive = false,
): Promise<Response> {
  const first = await write(
    method,
    url,
    body,
    csrfToken() ?? (await fetchCsrfToken()),
    signal,
    keepalive,
  );
  if (first.ok) return first;
  const error = await toApiError(first);
  if (error.status !== 403 || error.code !== 'csrf') throw error;

  dropCsrfToken();
  const second = await write(method, url, body, await fetchCsrfToken(), signal, keepalive);
  if (second.ok) return second;
  throw await toApiError(second);
}

/** A write whose answer is JSON. */
export async function sendJson<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await send(method, url, body);
  return (await response.json()) as T;
}

/**
 * One tactic as anyone may read it (spec 3.3), with the names of what its document points at.
 * The screen does not check the id first: the server answers a malformed one 404 without a query.
 *
 * @throws ApiError 404 `tacticNotFound` for no such tactic and for one the viewer may not read.
 */
export function fetchTactic(publicId: string, signal?: AbortSignal): Promise<TacticResponse> {
  return getJson<TacticResponse>(`/api/v1/tactics/${encodeURIComponent(publicId)}`, signal);
}

// The editor's reads and writes (plan step 8, sections 3.2, 3.3, 4.2 to 4.5). The editor sends a
// tactic write through its write queue (tactic/editor/writeQueue.ts), one at a time.

/** The palette's gimmicks of one boss, switched-off ones too, in display order (spec 8). */
export function fetchBossGimmicks(bossKey: string, signal?: AbortSignal): Promise<GimmickList> {
  return getJson<GimmickList>(`/api/v1/bosses/${encodeURIComponent(bossKey)}/gimmicks`, signal);
}

/** The palette's common blocks, the gimmicks of no boss, switched-off ones too (spec 8). */
export function fetchCommonGimmicks(signal?: AbortSignal): Promise<GimmickList> {
  return getJson<GimmickList>('/api/v1/gimmicks/common', signal);
}

/**
 * A new private tactic with the five boss conditions and an empty document, at revision 0.
 *
 * @throws ApiError 400 `tacticRejected` with the refused conditions in `errors`.
 */
export function createTactic(request: CreateTacticRequest): Promise<CreateTacticResponse> {
  return sendJson<CreateTacticResponse>('POST', '/api/v1/tactics', request);
}

/**
 * The author's tactic to edit: its revision, saved content and draft, from one row.
 *
 * @throws ApiError 403 `notAuthor`, 404 `tacticNotFound`.
 */
export function fetchTacticForEdit(
  publicId: string,
  signal?: AbortSignal,
): Promise<TacticEditResponse> {
  return getJson<TacticEditResponse>(
    `/api/v1/tactics/${encodeURIComponent(publicId)}/edit`,
    signal,
  );
}

/**
 * Uploads one card picture, already scaled down by the screen (plan 2026-12-08-card-pictures, 4).
 * It is pending until a save puts its ID on a card. The second send of [send] after a `csrf` 403
 * sends the same form again.
 *
 * @throws ApiError 413 `pictureTooLarge`, 400 `picturePixels`/`pictureFormat`, 429
 *   `pictureQuota`/`pictureHourly`, 503 `pictureBusy`, 403 `notAuthor`, 404 `tacticNotFound`.
 */
export async function uploadCardPicture(
  publicId: string,
  file: Blob,
  name: string,
  signal?: AbortSignal,
): Promise<CardPicture> {
  const form = new FormData();
  form.append('file', file, name);
  const url = `/api/v1/tactics/${encodeURIComponent(publicId)}/pictures`;
  const response = await send('POST', url, form, signal);
  // A cancel that came after the answer began must not count as a success.
  signal?.throwIfAborted();
  return (await response.json()) as CardPicture;
}

/**
 * Saves the whole content over [request]'s revision; the answer has the new revision. The draft
 * is emptied.
 *
 * @throws ApiError 400 `tacticRejected` with `errors`, 409 `revisionConflict` with
 *   `currentRevision` when it is known, 403 `notAuthor`, 404 `tacticNotFound`.
 */
export function saveTactic(
  publicId: string,
  request: SaveTacticRequest,
): Promise<SaveTacticResponse> {
  return sendJson<SaveTacticResponse>(
    'PUT',
    `/api/v1/tactics/${encodeURIComponent(publicId)}`,
    request,
  );
}

/**
 * Keeps [request]'s draft over its revision; the answer has the new revision and the time. The
 * saved content does not change (spec 6.1).
 *
 * @throws ApiError 400 `draftRejected` with `errors`, 409 `revisionConflict`, 403 `notAuthor`,
 *   404 `tacticNotFound`.
 */
export async function saveTacticDraft(
  publicId: string,
  request: SaveDraftRequest,
): Promise<SaveDraftResponse> {
  // Kept alive: the draft sent as the page goes away (LeaveGuard) still lands.
  const url = `/api/v1/tactics/${encodeURIComponent(publicId)}/draft`;
  const response = await send('PUT', url, request, undefined, true);
  return (await response.json()) as SaveDraftResponse;
}

/**
 * Empties the draft and its time over [revision] (the editor's "버리기", spec 8); the answer has
 * the new revision. With no draft it changes nothing and answers the revision as it is. The saved
 * content does not change. [signal] ends the request unanswered.
 *
 * @throws ApiError 409 `revisionConflict` (also when the draft is already empty), 403 `notAuthor`,
 *   404 `tacticNotFound`.
 */
export async function discardTacticDraft(
  publicId: string,
  revision: number,
  signal?: AbortSignal,
): Promise<DiscardDraftResponse> {
  const response = await send(
    'DELETE',
    `/api/v1/tactics/${encodeURIComponent(publicId)}/draft?revision=${revision}`,
    undefined,
    signal,
  );
  return (await response.json()) as DiscardDraftResponse;
}

/**
 * Deletes the tactic (204).
 *
 * @throws ApiError 403 `notAuthor`, 404 `tacticNotFound`.
 */
export async function deleteTactic(publicId: string): Promise<void> {
  await send('DELETE', `/api/v1/tactics/${encodeURIComponent(publicId)}`);
}

// 내 학생 (spec 8 "내 학생", my students plan 4). Each write answers the whole list.

/** The member's owned students with their values, by student ID. */
export function fetchMyStudents(signal?: AbortSignal): Promise<MyStudents> {
  return getJson<MyStudents>('/api/v1/me/students', signal);
}

/**
 * Writes the listed students' values (the table's changed rows, the edit dialog). `recruitedOn`
 * left out is unchanged, null clears it.
 *
 * @throws ApiError 400 `invalidStudentSpec`, `studentNotFound` or `invalidStudents`.
 */
export function saveMyStudents(students: readonly MyStudentInput[]): Promise<MyStudents> {
  return sendJson<MyStudents>('PUT', '/api/v1/me/students', { students });
}

/**
 * Adds students not owned yet: by default at their initial grade, 모집한 날 today (a grey card's
 * press); the record's New students at ★3 on the banner's start (old-rule plan 7.3).
 */
export function addMyStudents(
  studentIds: readonly number[],
  values: { star?: number; recruitedOn?: string } = {},
): Promise<MyStudents> {
  return sendJson<MyStudents>('POST', '/api/v1/me/students/add', { studentIds, ...values });
}

/**
 * Takes one student out of 내 학생.
 *
 * @throws ApiError 404 `myStudentNotFound`.
 */
export async function removeMyStudent(studentId: number): Promise<void> {
  await send('DELETE', `/api/v1/me/students/${studentId}`);
}

/**
 * Takes the listed students out of 내 학생 at once (the selection mode, the popup's 빼기); one not
 * owned is skipped.
 *
 * @throws ApiError 400 `studentNotFound` or `invalidStudents`.
 */
export function removeMyStudents(studentIds: readonly number[]): Promise<MyStudents> {
  return sendJson<MyStudents>('POST', '/api/v1/me/students/remove', { studentIds });
}

/**
 * One page of 10 of the member's tactics. [query] is the screen's query string without "?": the
 * tactic list's conditions, `visibility` and `sort` (`created` or `likes`), page among them
 * (direction.md 41). A page past the end has no items.
 *
 * @throws ApiError 400 `invalidPage` or `invalidFilter`, 401 `unauthenticated`.
 */
export function fetchMyTactics(query: string, signal?: AbortSignal): Promise<MyTacticList> {
  return getJson<MyTacticList>(`/api/v1/me/tactics${query ? `?${query}` : ''}`, signal);
}

/**
 * One page of 10 public tactics. [query] is the list's query string without "?", in the names of
 * the API, which the screen's address uses too (plan step 11, section 4): page among them. With
 * `liked=true` (a member's only, spec 8) it is the tactics the member liked and may read now.
 *
 * @throws ApiError 400 `invalidPage` or `invalidFilter`, 401 for `liked` without a login.
 */
export function fetchPublicTactics(query: string, signal?: AbortSignal): Promise<TacticList> {
  return getJson<TacticList>(`/api/v1/tactics${query ? `?${query}` : ''}`, signal);
}

// Sharing, forks and likes (plan step 11, sections 3 and 6). None of them changes the
// revision, so the editor sends its share outside the write queue.

/**
 * Changes who may read the tactic. The revision and `updatedAt` stay; `publishedAt` is the first
 * time it was public.
 *
 * @throws ApiError 400 `tacticRejected` with `publishConditionUnmet` at `/tactic/title` or
 *   `/tactic/document/parties` (the saved content), 401, 403 `notAuthor`, 404 `tacticNotFound`.
 */
export function changeVisibility(
  publicId: string,
  visibility: Visibility,
): Promise<VisibilityResponse> {
  return sendJson<VisibilityResponse>(
    'PATCH',
    `/api/v1/tactics/${encodeURIComponent(publicId)}/visibility`,
    { visibility },
  );
}

/**
 * A private copy for the member, at revision 0 (201).
 *
 * @throws ApiError 401, 403 `tacticHidden` (a hidden tactic its author or an admin reads), 404.
 */
export function forkTactic(publicId: string): Promise<CreateTacticResponse> {
  return sendJson<CreateTacticResponse>(
    'POST',
    `/api/v1/tactics/${encodeURIComponent(publicId)}/fork`,
  );
}

/** Why a member reports a tactic (spec 11.3), in the window's order. */
export type ReportReason = components['schemas']['AdminReport']['reason'];

// 제안/문의 (spec 8, Step 11k; direction.md 66).

export type InquiryKind = components['schemas']['MyInquiry']['kind'];
export type InquiryRequest = components['schemas']['InquiryRequest'];
export type MyInquiry = components['schemas']['MyInquiry'];
export type MyInquiries = components['schemas']['MyInquiriesResponse'];
export type AdminInquiry = components['schemas']['AdminInquiry'];
export type InquiryStatus = AdminInquiry['status'];

/**
 * Sends an inquiry (201); answers the stored item.
 *
 * @throws ApiError 400 `invalidInquiry` (with `errors`), 401, 409 `alreadyReported`, 429.
 */
export function sendInquiry(body: InquiryRequest): Promise<MyInquiry> {
  return sendJson<MyInquiry>('POST', '/api/v1/inquiries', body);
}

/** The member's inquiries, newest first, 20 a page from [page] 0. */
export function fetchMyInquiries(page: number, signal?: AbortSignal): Promise<MyInquiries> {
  return getJson<MyInquiries>(`/api/v1/me/inquiries?page=${page}`, signal);
}

/** The admin's inquiries of [status], newest first. Admins only. */
export function fetchAdminInquiries(
  status: InquiryStatus,
  signal?: AbortSignal,
): Promise<components['schemas']['AdminInquiriesResponse']> {
  return getJson(`/api/v1/admin/inquiries?${new URLSearchParams({ status })}`, signal);
}

/** The count of 접수 inquiries, for the menu's badge. Admins only. */
export async function fetchInquiryCount(signal?: AbortSignal): Promise<number> {
  const summary = await getJson<components['schemas']['InquirySummary']>(
    '/api/v1/admin/inquiries/summary',
    signal,
  );
  return summary.received;
}

/** Marks an inquiry 처리 완료 (204). @throws ApiError 404 `inquiryNotFound`. */
export async function handleInquiry(id: number): Promise<void> {
  await send('POST', `/api/v1/admin/inquiries/${id}/handle`);
}

/**
 * Likes the tactic ([liked]) or takes the like back; either holds also when it did already. The
 * answer has the count after it. A like also keeps the tactic in the member's liked list (spec 8).
 *
 * @throws ApiError 401, 404 for a tactic the member may not read.
 */
export function setLike(publicId: string, liked: boolean): Promise<LikeResponse> {
  return sendJson<LikeResponse>(
    liked ? 'PUT' : 'DELETE',
    `/api/v1/tactics/${encodeURIComponent(publicId)}/like`,
  );
}

/** The coupons open now, soonest end first; `redeemed` only for a member (spec 8 `GET /coupons`). */
export function fetchCoupons(signal?: AbortSignal): Promise<Coupon[]> {
  return getJson<Coupon[]>('/api/v1/coupons', signal);
}

/** The 접속 선물 open now, soonest end first (spec 8 `GET /login-gifts`). */
export function fetchLoginGifts(signal?: AbortSignal): Promise<LoginGift[]> {
  return getJson<LoginGift[]>('/api/v1/login-gifts', signal);
}

/**
 * Marks the coupon redeemed ([redeemed]) or takes the mark off; either holds also when it did
 * already (204).
 *
 * @throws ApiError 404 `couponNotFound` on a mark for a code no coupon open now has.
 */
export async function setCouponRedeemed(code: string, redeemed: boolean): Promise<void> {
  await send(redeemed ? 'PUT' : 'DELETE', `/api/v1/me/coupons/${encodeURIComponent(code)}`);
}

/** The logged-in member, or null when nobody is (401). */
export async function fetchMe(signal?: AbortSignal): Promise<Me | null> {
  const response = await fetch('/api/v1/me', { headers: ACCEPT, signal });
  if (response.status === 401) {
    // Read to its end: an unread body keeps the request open in Chromium.
    await response.text();
    return null;
  }
  if (!response.ok) throw await toApiError(response);
  return (await response.json()) as Me;
}

/** Whether sign-up is open, the terms version, and the login waiting in this session. */
export function fetchSignupStatus(signal?: AbortSignal): Promise<SignupStatus> {
  return getJson<SignupStatus>('/api/v1/signup', signal);
}

/** Sign-up, or agreeing to new terms. Logs the member in and drops the CSRF cookie. */
export function signUp(request: SignUpRequest): Promise<Me> {
  return sendJson<Me>('POST', '/api/v1/signup', request);
}

/**
 * The social sign-ins the login popup offers, in button order: the ones the server has set up
 * (`GET /signup` `providers`). Before the answer comes, and for an answer without the list
 * (a server older than the list), Google alone, the one every server has in production (AI
 * proposal: no button flashes in that a dev server without keys then drops).
 */
export function offeredProviders(status: SignupStatus | null): Provider[] {
  const offered: readonly string[] = status?.providers ?? ['google'];
  return (['google', 'discord'] as const).filter((each) => offered.includes(each));
}

/**
 * Drops the login waiting for sign-up or new terms (the popup's "취소", direction.md 5.10a): the
 * person stays a guest on the page.
 */
export async function cancelSignup(): Promise<void> {
  await send('DELETE', '/api/v1/signup');
}

/** The member's passkeys (spec 8). */
export function fetchMyPasskeys(signal?: AbortSignal): Promise<PasskeyList> {
  return getJson<PasskeyList>('/api/v1/me/passkeys', signal);
}

/** Renames one of the member's passkeys (204), under the registration's name rule (spec 8). */
export async function renamePasskey(id: string, label: string): Promise<void> {
  await send('PATCH', `/api/v1/me/passkeys/${encodeURIComponent(id)}`, { label });
}

/** Deletes one of the member's passkeys (204). */
export async function deletePasskey(id: string): Promise<void> {
  await send('DELETE', `/api/v1/me/passkeys/${encodeURIComponent(id)}`);
}

export function updateMe(request: UpdateMeRequest): Promise<Me> {
  return sendJson<Me>('PATCH', '/api/v1/me', request);
}

/**
 * Saves fields of one server's game profile (plan 2026-12-22 5.1); a field left out stays.
 *
 * @throws ApiError 400 `invalidFriendCode` / `invalidIngameNickname`, 403 `writeSuspended`, 401.
 */
export function putGameProfile(server: GameServer, request: GameProfileRequest): Promise<Me> {
  return sendJson<Me>('PUT', `/api/v1/me/game-profiles/${server}`, request);
}

/** Empties one text field of a game profile; open under 쓰기 정지. */
export function clearGameProfileField(server: GameServer, field: GameProfileField): Promise<Me> {
  return sendJson<Me>('DELETE', `/api/v1/me/game-profiles/${server}/${field}`);
}

/** Turns 프로필 공개 on (PUT; 403 `writeSuspended` under 쓰기 정지) or off (DELETE, always open). */
export function setProfilePublic(on: boolean): Promise<Me> {
  return sendJson<Me>(on ? 'PUT' : 'DELETE', '/api/v1/me/profile-public');
}

/**
 * Starts linking a social account (spec 8): the server records the link intent and answers the
 * start address, which the screen opens in the same tab. A POST with the CSRF header, never a GET.
 *
 * @throws ApiError 409 `providerAlreadyLinked`, 400 `providerOff`, 401.
 */
export function startLink(provider: Provider): Promise<LinkStart> {
  return sendJson<LinkStart>('POST', `/api/v1/me/identities/${provider}/link`);
}

/**
 * Unlinks a social account (204). The session stays.
 *
 * @throws ApiError 409 `lastSocialAccount`, 404 `identityNotFound`, 401.
 */
export async function unlinkProvider(provider: Provider): Promise<void> {
  await send('DELETE', `/api/v1/me/identities/${provider}`);
}

/**
 * Leaves the service (spec 6.6; 204): the member's data and every session of the member go, and
 * the CSRF cookie with them.
 *
 * @throws ApiError 403 `adminCannotWithdraw`, 401.
 */
export async function withdraw(): Promise<void> {
  await send('DELETE', '/api/v1/me');
}

/** Closes the 닉네임 초기화 notice (spec 8; 204), also under 쓰기 정지. */
export async function closeDisplayNameReset(): Promise<void> {
  await send('DELETE', '/api/v1/me/display-name-reset');
}

/** 탈퇴 at the login popup's re-consent step (204; spec 8, 2026-12-15): the waiting member leaves. */
export async function withdrawAtReconsent(): Promise<void> {
  await send('DELETE', '/api/v1/signup/member');
}

/** The framework's logout (204). It deletes the session and the CSRF cookie. */
export async function logout(): Promise<void> {
  await send('POST', '/logout');
}

// The confirmed schedule admin API (plan 2026-11-29-future-schedule, section 5). Admins only.

const SCHEDULE = '/api/v1/admin/schedule';

/**
 * Checks a pasted draft and answers it as it would be stored, with the names it points at. The
 * text goes as it is: the server reads it strictly and stores nothing.
 *
 * @throws ApiError 400 `scheduleRejected` with its `errors`, 403.
 */
export function previewSchedule(draft: string): Promise<SchedulePreview> {
  return sendJson<SchedulePreview>('POST', `${SCHEDULE}/preview`, new RawJson(draft));
}

/**
 * Saves a draft: every saved entry of its notice address is replaced.
 *
 * @throws ApiError 400 `scheduleRejected` with its `errors`, 403.
 */
export function saveSchedule(draft: string): Promise<ScheduleSaved> {
  return sendJson<ScheduleSaved>('PUT', SCHEDULE, new RawJson(draft));
}

/** Every saved entry, by notice. */
export function fetchSchedule(signal?: AbortSignal): Promise<ScheduleList> {
  return getJson<ScheduleList>(SCHEDULE, signal);
}

/**
 * Deletes the saved entries of one notice (204).
 *
 * @throws ApiError 404 `scheduleNoticeNotFound`.
 */
export async function deleteScheduleNotice(sourceUrl: string): Promise<void> {
  await send('DELETE', `${SCHEDULE}?${new URLSearchParams({ sourceUrl })}`);
}

const OFFICIAL_PICTURES = '/api/v1/admin/official-pictures';

/**
 * Asks the server to fetch an official picture (official picture fetch plan, section 3): saved as
 * waiting; the fetch runs outside the web app.
 *
 * @throws ApiError 400 `officialPictureRejected` with its one error.
 */
export function requestOfficialPicture(
  body: OfficialPictureRequestBody,
): Promise<OfficialPictureRequest> {
  return sendJson<OfficialPictureRequest>('POST', OFFICIAL_PICTURES, body);
}

/** The newest official picture requests and the stopped hosts. */
export function fetchOfficialPictures(signal?: AbortSignal): Promise<OfficialPictureList> {
  return getJson<OfficialPictureList>(OFFICIAL_PICTURES, signal);
}

/** Lets a host stopped after a 403 or 429 be fetched again. */
export async function clearOfficialPictureHostStop(host: string): Promise<void> {
  await send('DELETE', `${OFFICIAL_PICTURES}/host-stops?${new URLSearchParams({ host })}`);
}

const ADMIN_COUPONS = '/api/v1/admin/coupons';

/**
 * Checks a pasted coupon draft and answers it as it would be stored (spec 8 `/admin/coupons`).
 *
 * @throws ApiError 400 `couponRejected` with its `errors`, 403.
 */
export function previewCoupons(draft: string): Promise<CouponNotice> {
  return sendJson<CouponNotice>('POST', `${ADMIN_COUPONS}/preview`, new RawJson(draft));
}

/**
 * Saves a coupon draft: every saved coupon of its notice address is replaced.
 *
 * @throws ApiError 400 `couponRejected` with its `errors`, 403.
 */
export function saveCoupons(draft: string): Promise<CouponSaved> {
  return sendJson<CouponSaved>('PUT', ADMIN_COUPONS, new RawJson(draft));
}

/** Every saved coupon, by notice. */
export function fetchAdminCoupons(signal?: AbortSignal): Promise<CouponList> {
  return getJson<CouponList>(ADMIN_COUPONS, signal);
}

/** The uploaded main story chapter key art a main story entry's `pictureKey` may name (spec 8, 11.1). */
export function fetchMainStoryPictures(signal?: AbortSignal): Promise<MainStoryPicture[]> {
  return getJson<MainStoryPicture[]>(`${SCHEDULE}/main-story-pictures`, signal);
}

export function fetchBaselines(signal?: AbortSignal): Promise<Baselines> {
  return getJson<Baselines>(`${SCHEDULE}/baselines`, signal);
}

/**
 * Sets the three Japan base dates at once; null clears one.
 *
 * @throws ApiError 400 `baselinesRejected` with its `errors`.
 */
export function saveBaselines(request: BaselinesRequest): Promise<Baselines> {
  return sendJson<Baselines>('PUT', `${SCHEDULE}/baselines`, request);
}

/** The update notices, the newest notice date first. */
export function fetchUpdateNotices(signal?: AbortSignal): Promise<UpdateNotice[]> {
  return getJson<UpdateNotice[]>(`${SCHEDULE}/notices`, signal);
}

/**
 * Adds an update notice.
 *
 * @throws ApiError 400 `updateNoticeRejected` with its `errors`, 409 `updateNoticeDuplicate`.
 */
export function addUpdateNotice(request: UpdateNoticeRequest): Promise<UpdateNotice> {
  return sendJson<UpdateNotice>('POST', `${SCHEDULE}/notices`, request);
}

/**
 * Replaces an update notice's fields.
 *
 * @throws ApiError 400 `updateNoticeRejected`, 409 `updateNoticeDuplicate`, 404 `updateNoticeNotFound`.
 */
export function editUpdateNotice(id: number, request: UpdateNoticeRequest): Promise<UpdateNotice> {
  return sendJson<UpdateNotice>('PUT', `${SCHEDULE}/notices/${id}`, request);
}

/** @throws ApiError 404 `updateNoticeNotFound`. */
export async function deleteUpdateNotice(id: number): Promise<void> {
  await send('DELETE', `${SCHEDULE}/notices/${id}`);
}

// 그림 지우기 (spec 8; card pictures plan 8, PR 7). Admins only.

const CARD_PICTURES_ADMIN = '/api/v1/admin/card-pictures';

/**
 * Finds a live card picture by its address, whatever its tactic's visibility. Changes nothing.
 *
 * @throws ApiError 400 `notPictureAddress`, 404 `pictureNotFound`.
 */
export function findCardPictureByAddress(url: string): Promise<FoundCardPicture> {
  return sendJson<FoundCardPicture>('POST', `${CARD_PICTURES_ADMIN}/find-by-address`, { url });
}

/**
 * Removes a card picture and its family; answers how many rows went.
 *
 * @throws ApiError 404 `pictureNotFound`.
 */
export function removeCardPicture(
  pictureId: string,
): Promise<components['schemas']['RemoveCardPictureResponse']> {
  return sendJson('POST', `${CARD_PICTURES_ADMIN}/remove`, { pictureId });
}

// 지난 신고 (spec 11.3; direction.md 59.2, 66.6): read-only from Step 11k, and hiding. Admins only.

export type AdminReports = components['schemas']['AdminReportsResponse'];
export type AdminReportedTactic = components['schemas']['AdminReportedTactic'];
export type AdminReport = components['schemas']['AdminReport'];
/** The admin's report tabs: waiting, hidden tactics, and dismissed reports. */
export type ReportStatus = 'pending' | 'hidden' | 'rejected';

/** Per tactic, its reports of [status], newest tactic first, and the count of tactics waiting. */
export function fetchAdminReports(
  status: ReportStatus,
  signal?: AbortSignal,
): Promise<AdminReports> {
  return getJson<AdminReports>(`/api/v1/admin/reports?${new URLSearchParams({ status })}`, signal);
}

/**
 * Hides a tactic from everyone but its author (204); its pending reports become `hidden`. The
 * author reads [reason] verbatim.
 *
 * @throws ApiError 400 `invalidReason`, 404 `tacticNotFound` (none, or a private one).
 */
export async function hideTactic(publicId: string, reason: string): Promise<void> {
  await send('POST', `/api/v1/admin/tactics/${encodeURIComponent(publicId)}/hide`, { reason });
}

/** Shows a hidden tactic again and clears its reason (204). @throws ApiError 404. */
export async function unhideTactic(publicId: string): Promise<void> {
  await send('POST', `/api/v1/admin/tactics/${encodeURIComponent(publicId)}/unhide`, {});
}

/**
 * Stops a member's writing (spec 11.3); the member reads [reason] verbatim.
 *
 * @throws ApiError 400 `invalidReason` or `adminNotSuspendable`.
 */
export async function suspendMember(id: number, reason: string): Promise<void> {
  await send('POST', `/api/v1/admin/users/${id}/suspend`, { reason });
}

/**
 * 닉네임 초기화 (spec 11.4): the member's name becomes 블평 and four digits, which this answers; the
 * member reads [reason] verbatim.
 *
 * @throws ApiError 400 `invalidReason` or `adminNotSuspendable`, 404 `memberNotFound`.
 */
export function resetDisplayName(id: number, reason: string): Promise<DisplayNameResetDone> {
  return sendJson<DisplayNameResetDone>('POST', `/api/v1/admin/users/${id}/reset-display-name`, {
    reason,
  });
}

// 설정 (spec 11.3; design standard 59.4). Admins only.

const ADMIN = '/api/v1/admin';

export function fetchAdminSettings(signal?: AbortSignal): Promise<AdminSettings> {
  return getJson<AdminSettings>(`${ADMIN}/settings`, signal);
}

/** Changes the settings; answers them as they are now. */
export function changeAdminSettings(
  request: components['schemas']['AdminSettingsRequest'],
): Promise<AdminSettings> {
  return sendJson<AdminSettings>('PUT', `${ADMIN}/settings`, request);
}

/** The members whose writing is suspended, the latest suspension first. */
export function fetchSuspendedMembers(signal?: AbortSignal): Promise<SuspendedMember[]> {
  return getJson<SuspendedMember[]>(`${ADMIN}/users/suspended`, signal);
}

/**
 * Lets the member write again (204). The server logs a reason with it, 1 to 500 characters: the
 * screen sends a fixed one, as 정지 풀기 asks for none.
 */
export async function unsuspendMember(id: number): Promise<void> {
  await send('POST', `${ADMIN}/users/${id}/unsuspend`, { reason: '정지 풀기' });
}

// 내 모집 기록 (recruitment record plan 7; direction.md 63). Owner-only; a suspended member still writes.
export type RecruitmentList = components['schemas']['RecruitmentResponse'];
export type RecruitmentPeriodRecords = components['schemas']['RecruitmentPeriodRecords'];
export type RecruitmentRecord = components['schemas']['RecruitmentRecord'];
export type RecruitmentPeriodExchanges = components['schemas']['RecruitmentPeriodExchanges'];
export type RecruitmentExchangeRequest = components['schemas']['RecruitmentExchangeRequest'];
export type RecruitmentBanner = components['schemas']['RecruitmentBanner'];
export type RecruitmentBanners = components['schemas']['RecruitmentBannersResponse'];
export type RecruitmentRecordPage = components['schemas']['RecruitmentRecordPage'];
export type RecruitmentRecordRequest = components['schemas']['RecruitmentRecordRequest'];
export type RecruitmentSettings = components['schemas']['RecruitmentSettings'];
export type AddNewStudents = RecruitmentList['addNewStudents'];
export type RecruitmentWarning = components['schemas']['RecruitmentWarning'];
export type StackPrefill = components['schemas']['StackPrefill'];

/** The member's records by period, newest first, with the stacks now and the stats. */
export function fetchRecruitment(signal?: AbortSignal): Promise<RecruitmentList> {
  return getJson<RecruitmentList>('/api/v1/me/recruitment', signal);
}

/** One page of 10 periods of the started banners for the picker; [q] and [type] left out when empty. */
export function fetchRecruitmentBanners(
  filter: { q?: string; type?: RecruitmentBanner['type'] | null; page?: number },
  signal?: AbortSignal,
): Promise<RecruitmentBanners> {
  const query = new URLSearchParams();
  if (filter.q) query.set('q', filter.q);
  if (filter.type) query.set('type', filter.type);
  if (filter.page) query.set('page', String(filter.page));
  const search = query.toString();
  return getJson<RecruitmentBanners>(
    `/api/v1/me/recruitment/banners${search ? `?${search}` : ''}`,
    signal,
  );
}

/** A record's address; with [movedFrom], of the record saved there moving to [bannerId] (plan 4.4). */
const recordPath = (bannerId: number, movedFrom?: number | null) =>
  `/api/v1/me/recruitment/records/${bannerId}${movedFrom == null ? '' : `?movedFrom=${movedFrom}`}`;

/**
 * One banner with the member's record of it, or none, and the start stack prefill; with
 * [movedFrom], the prefill without the record saved there.
 *
 * @throws ApiError 404 `bannerNotFound`, `recordNotFound`; 409 `bannerRecorded`.
 */
export function fetchRecruitmentRecord(
  bannerId: number,
  signal?: AbortSignal,
  movedFrom?: number | null,
): Promise<RecruitmentRecordPage> {
  return getJson<RecruitmentRecordPage>(recordPath(bannerId, movedFrom), signal);
}

/**
 * Creates or replaces the record of [bannerId]; answers it with its derived values and warnings.
 * With [movedFrom] the record saved there moves to [bannerId] (plan 4.4).
 */
export function saveRecruitmentRecord(
  bannerId: number,
  request: RecruitmentRecordRequest,
  movedFrom?: number | null,
): Promise<RecruitmentRecordPage> {
  return sendJson<RecruitmentRecordPage>('PUT', recordPath(bannerId, movedFrom), request);
}

/**
 * 천장 결과 자동 계산 (63.7; every record recalculated) and New 학생을 내 학생에 (72.6): only the
 * values given change.
 */
export function saveRecruitmentSettings(
  settings: RecruitmentSettings,
): Promise<Required<RecruitmentSettings>> {
  return sendJson<Required<RecruitmentSettings>>(
    'PUT',
    '/api/v1/me/recruitment/settings',
    settings,
  );
}

/**
 * The old rule's exchanges of a period before 2026-11-10, the whole list in order (empty clears it);
 * answers the period's block again.
 *
 * New per student as `isNew` (left out: as stored, or the automatic rule); the answer has the New
 * students offered for 내 학생 (old-rule plan 12.1).
 *
 * @throws ApiError 400 `invalidExchange` (a student who is no pickup of the period), `tooManyExchanges`
 * (more than one per 200 recorded pulls, or than are stored), `noExchange`.
 */
export function saveRecruitmentExchanges(
  periodId: number,
  students: RecruitmentExchangeRequest[],
): Promise<RecruitmentPeriodExchanges> {
  return sendJson<RecruitmentPeriodExchanges>(
    'PUT',
    `/api/v1/me/recruitment/periods/${periodId}/exchanges`,
    { students },
  );
}

export type RecruitmentPeriodSplit = components['schemas']['RecruitmentPeriodSplit'];
export type RecruitmentPeriodGems = components['schemas']['RecruitmentPeriodGems'];

/**
 * `PUT /api/v1/me/recruitment/periods/{periodId}/split` (직접 고치기, direction.md 78.2): the
 * member's own split of a period from 2026-11-10; one that does not add up only warns. Answers the
 * whole list, as the later periods and 통계 follow.
 *
 * @throws ApiError 400 `invalidSplit` (a count outside 0–99999), `noSplit`; 404 `periodNotFound`.
 */
export function saveRecruitmentSplit(
  periodId: number,
  split: RecruitmentPeriodSplit,
): Promise<RecruitmentList> {
  return sendJson<RecruitmentList>(
    'PUT',
    `/api/v1/me/recruitment/periods/${periodId}/split`,
    split,
  );
}

/** `DELETE …/periods/{periodId}/split` (계산값으로 되돌리기): the computed split comes back. */
export function clearRecruitmentSplit(periodId: number): Promise<RecruitmentList> {
  return sendJson<RecruitmentList>('DELETE', `/api/v1/me/recruitment/periods/${periodId}/split`);
}

export async function deleteRecruitmentRecord(bannerId: number): Promise<void> {
  await send('DELETE', `/api/v1/me/recruitment/records/${bannerId}`);
}

// Japan ranking statistics (spec 8 "Statistics"; plan 2026-12-28-japan-ranking-stats 8).

export type RankingCompositions = components['schemas']['RankingCompositionsResponse'];
export type RankingComposition = components['schemas']['RankingComposition'];
export type RankingParty = components['schemas']['RankingParty'];
export type RankingStudents = components['schemas']['RankingStudentsResponse'];
export type RankingStudentUsage = components['schemas']['RankingStudentUsage'];
export type RankingFewestWeapons = components['schemas']['RankingFewestWeapons'];
export type RankingMember = components['schemas']['RankingMember'];
export type RankingStudentSeasons = components['schemas']['RankingStudentSeasonsResponse'];
export type RankingStudentSeason = components['schemas']['RankingStudentSeason'];
export type RankingQuery = NonNullable<operations['rankingCompositions']['parameters']['query']>;

/** One stored group's filter as the address of `…/compositions` and `…/students` wants it. */
function rankingSearch(query: RankingQuery): string {
  const search = new URLSearchParams();
  if (query.armorType) search.set('armorType', query.armorType);
  if (query.difficulty) search.set('difficulty', query.difficulty);
  if (query.within) search.set('within', query.within);
  for (const id of query.include ?? []) search.append('include', String(id));
  for (const id of query.exclude ?? []) search.append('exclude', String(id));
  if (query.page !== undefined) search.set('page', String(query.page));
  const text = search.toString();
  return text ? `?${text}` : '';
}

/** One page of 20 sets of parties that cleared. @throws ApiError 400 `invalidFilter`, 404. */
export function fetchRankingCompositions(
  seasonId: number,
  query: RankingQuery,
  signal?: AbortSignal,
): Promise<RankingCompositions> {
  return getJson<RankingCompositions>(
    `/api/v1/ranking-stats/seasons/${seasonId}/compositions${rankingSearch(query)}`,
    signal,
  );
}

/** Student usage in the clears that match (no `page`). @throws ApiError 400 `invalidFilter`, 404. */
export function fetchRankingStudents(
  seasonId: number,
  query: Omit<RankingQuery, 'page'>,
  signal?: AbortSignal,
): Promise<RankingStudents> {
  return getJson<RankingStudents>(
    `/api/v1/ranking-stats/seasons/${seasonId}/students${rankingSearch(query)}`,
    signal,
  );
}

export type RankingArmor = components['schemas']['RankingArmorDetailResponse'];
export type RankingClears = components['schemas']['RankingClearsResponse'];
export type RankingClear = components['schemas']['RankingClear'];

/**
 * One armour type of a 대결전 season by its own scores: its cut, curve and bars (spec 8, 보스 통계).
 * @throws ApiError 404 `rankingArmorNotFound`, `rankingSeasonNotFound`.
 */
export function fetchRankingArmor(
  seasonId: number,
  armorType: ArmorType,
  signal?: AbortSignal,
): Promise<RankingArmor> {
  return getJson<RankingArmor>(
    `/api/v1/ranking-stats/seasons/${seasonId}/armors/${armorType}`,
    signal,
  );
}

/** The clears by rank, 50 a page, by [page] or the page of [rank] (spec 8, 보스 통계). */
export function fetchRankingClears(
  seasonId: number,
  query: { armorType?: ArmorType; page?: number; rank?: number },
  signal?: AbortSignal,
): Promise<RankingClears> {
  const search = new URLSearchParams();
  if (query.armorType) search.set('armorType', query.armorType);
  if (query.page !== undefined) search.set('page', String(query.page));
  if (query.rank !== undefined) search.set('rank', String(query.rank));
  const text = search.toString();
  return getJson<RankingClears>(
    `/api/v1/ranking-stats/seasons/${seasonId}/clears${text ? `?${text}` : ''}`,
    signal,
  );
}

/** The seasons where one student was used, newest first. @throws ApiError 404 `studentNotFound`. */
export function fetchRankingStudent(
  id: number,
  signal?: AbortSignal,
): Promise<RankingStudentSeasons> {
  return getJson<RankingStudentSeasons>(`/api/v1/ranking-stats/students/${id}`, signal);
}
