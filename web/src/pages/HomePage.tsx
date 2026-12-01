import { useEffect, useState } from 'react';
import { useAccount } from '../account';
import { type Boss, fetchBosses, fetchPublicTactics, type TacticListItem } from '../api';
import { SummaryCard } from '../components/tactic/SummaryCard';
import { errorMessage } from '../errorMessages';
import { EMPTY_FILTER, filterQuery } from '../tactic/listFilter';

/** The home's recent tactics (plan step 11, section 8: six). */
export const HOME_CARDS = 6;

type Loaded<T> =
  | { status: 'loading' }
  | { status: 'loaded'; value: T }
  | { status: 'failed'; error: unknown };

/** The list's address with one boss picked, the home's "보스별로 보기". */
export function bossListPath(key: string): string {
  return `/tactics?${filterQuery({ ...EMPTY_FILTER, boss: key })}`;
}

function useLoad<T>(load: (signal: AbortSignal) => Promise<T>): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ status: 'loading' });
  // biome-ignore lint/correctness/useExhaustiveDependencies: loaded once, at the screen's start
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setState({ status: 'loaded', value });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'failed', error });
      });
    return () => controller.abort();
  }, []);
  return state;
}

/**
 * `/` (plan step 11, section 8; direction.md 5.7 "홈"): the site's one line, "택틱 쓰기", the six
 * newest public tactics as summary cards and the bosses as ways into the list. Only a member is
 * offered "택틱 쓰기"; anyone else (a visitor, an account still loading, a failed GET /api/v1/me)
 * gets "택틱 목록 보기" in its place (direction.md 5.1a). The notices are in the footer of every
 * screen (SiteLayout); the data source is on the references page it links.
 */
export function HomePage() {
  const { account } = useAccount();
  const recent = useLoad<TacticListItem[]>((signal) =>
    fetchPublicTactics('', signal).then((list) => list.items.slice(0, HOME_CARDS)),
  );
  const bosses = useLoad<Boss[]>((signal) => fetchBosses(signal).then((list) => list.bosses));
  const member = account.status === 'member';

  return (
    <div className="home">
      <title>몰루 아카이브</title>
      <h1 className="home-title">몰루 아카이브</h1>
      <p className="home-lead">
        몰루 아카이브는 블루 아카이브 게임 정보를 모아 두는 비공식 팬 아카이브입니다. 지금은
        총력전·대결전 택틱을 쓰고 나눌 수 있습니다.
      </p>
      <p>
        {member ? (
          <a className="primary-button" href="/tactics/new">
            택틱 쓰기
          </a>
        ) : (
          <a className="primary-button" href="/tactics">
            택틱 목록 보기
          </a>
        )}
      </p>
      <section aria-labelledby="home-recent">
        <h2 id="home-recent">최근 공개 택틱</h2>
        {recent.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
        {recent.status === 'failed' && (
          <p role="alert" className="error">
            {errorMessage(recent.error, '최근 공개 택틱을 불러오지 못했습니다.')}
          </p>
        )}
        {recent.status === 'loaded' &&
          (recent.value.length === 0 ? (
            <p className="home-empty">아직 전체 공개한 택틱이 없습니다.</p>
          ) : (
            <>
              {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
              <ul className="summary-list" role="list">
                {recent.value.map((item) => (
                  <SummaryCard key={item.publicId} item={item} heading="h3" />
                ))}
              </ul>
              {member && (
                <p className="home-more">
                  <a className="standalone-link" href="/tactics">
                    택틱 목록 보기
                  </a>
                </p>
              )}
            </>
          ))}
      </section>
      <section aria-labelledby="home-bosses">
        <h2 id="home-bosses">보스별로 보기</h2>
        {bosses.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
        {bosses.status === 'failed' && (
          <p role="alert" className="error">
            {errorMessage(bosses.error, '보스 목록을 불러오지 못했습니다.')}
          </p>
        )}
        {bosses.status === 'loaded' && (
          // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
          <ul className="boss-links" role="list">
            {bosses.value.map((boss) => (
              <li key={boss.key}>
                <a className="boss-link" href={bossListPath(boss.key)}>
                  {boss.name}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
