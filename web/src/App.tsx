import { useState } from 'react';
import {
  createBrowserRouter,
  type DataRouter,
  Navigate,
  Outlet,
  type RouteObject,
  useLocation,
  useParams,
} from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { AccountProvider } from './account';
import { IconsProvider } from './components/GameIcons';
import { AdminRoute, ComingSoonRoute, GoHome } from './components/Guards';
import { LoginPopupProvider } from './components/LoginPopup';
import { RECRUITMENT_GUIDE_PATH } from './components/recruitment/GuideLink';
import { SiteFrame } from './components/SiteFrame';
import { COUPONS_PATH } from './coupons';
import { treasurePath } from './events';
import { tidyPath } from './navigation';
import { NEWS_PATH } from './news';
import { AdminCardPicturesPage } from './pages/AdminCardPicturesPage';
import { AdminInquiriesPage } from './pages/AdminInquiriesPage';
import { AdminReportsPage } from './pages/AdminReportsPage';
import { AdminSchedulePage } from './pages/AdminSchedulePage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { BossesPage } from './pages/BossesPage';
import { BossStatsPage } from './pages/BossStatsPage';
import { CouponsPage } from './pages/CouponsPage';
import { EditorPage } from './pages/EditorPage';
import { EventPage } from './pages/EventPage';
import { EventsPage } from './pages/EventsPage';
import { DrillPage, MultiFloorRaidPage } from './pages/FloorDrillPages';
import { FuturePage } from './pages/FuturePage';
import { HomePage } from './pages/HomePage';
import { InquiryPage } from './pages/InquiryPage';
import { MainStoryPage } from './pages/MainStoryPage';
import { MePage } from './pages/MePage';
import { MyStudentsPage } from './pages/MyStudentsPage';
import { MyTacticsPage } from './pages/MyTacticsPage';
import { NewsPage } from './pages/NewsPage';
import { NewTacticPage } from './pages/NewTacticPage';
import { PickupsPage } from './pages/PickupsPage';
import { PreviewPage } from './pages/PreviewPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { RaidBossPage } from './pages/RaidBossPage';
import { RaidsPage } from './pages/RaidsPage';
import { RecruitmentFormPage } from './pages/RecruitmentFormPage';
import { RecruitmentGuidePage } from './pages/RecruitmentGuidePage';
import { RecruitmentPage } from './pages/RecruitmentPage';
import { ReferencesPage } from './pages/ReferencesPage';
import { StudentBookPage } from './pages/StudentBookPage';
import { StudentDetailPage } from './pages/StudentDetailPage';
import { TacticListPage } from './pages/TacticListPage';
import { TacticPage } from './pages/TacticPage';
import { TacticPopupPage } from './pages/TacticPopupPage';
import { TermsPage } from './pages/TermsPage';
import { TreasurePage } from './pages/TreasurePage';
import { REFERENCES_PATH } from './references';
import { comingSoonScreens } from './siteNav';
import { presetOf, TREASURE_PRESETS } from './treasurePresets';

/**
 * The frame of every screen but the preview window. The account is asked for here, and so not in
 * that window, which sends the server no request (plan step 8, section 4.12-9). The sidebar marks
 * its item by the router's path, tidied the way the screens are matched: "/me/" is "/me" (plan
 * step 7, section 6). The login popup opens over any of these screens (direction.md 5.10a), and the
 * toasts show at their top (65.4).
 */
function Layout() {
  const path = tidyPath(useLocation().pathname);
  return (
    <AccountProvider>
      <IconsProvider>
        <LoginPopupProvider>
          <SiteFrame path={path}>
            <Outlet />
          </SiteFrame>
        </LoginPopupProvider>
      </IconsProvider>
    </AccountProvider>
  );
}

/**
 * A tactic to read. A new id is a new screen (the key): its party and pressed cards start over.
 */
function TacticRoute() {
  const { publicId = '' } = useParams();
  return <TacticPage key={publicId} publicId={publicId} />;
}

/** One boss of 시즌·보스 정보 (direction.md 88.3); a new key is a new page. */
function RaidBossRoute() {
  const { bossKey = '' } = useParams();
  return <RaidBossPage key={bossKey} bossKey={bossKey} />;
}

function MultiFloorRaidRoute() {
  const { bossKey = '' } = useParams();
  return <MultiFloorRaidPage key={bossKey} bossKey={bossKey} />;
}

function DrillRoute() {
  const { dungeonType = '' } = useParams();
  return <DrillPage key={dungeonType} dungeonType={dungeonType} />;
}

/** One event of 이벤트 스토리 (direction.md 90.2); a new id is a new page. */
function EventRoute() {
  const { eventId = '' } = useParams();
  return <EventPage key={eventId} eventId={eventId} />;
}

/** The 보물찾기 시뮬레이터 of one event (direction.md 92.2); an event with no preset is not served. */
function TreasureRoute() {
  const { eventId = '' } = useParams();
  const preset = /^\d{1,9}$/.test(eventId) ? presetOf(Number(eventId)) : undefined;
  if (!preset) return <GoHome notice="missing" />;
  return <TreasurePage key={eventId} preset={preset} />;
}

/** The editor of a tactic; a new id is a new editor, with nothing of the one before. */
function EditorRoute() {
  const { publicId = '' } = useParams();
  return <EditorPage key={publicId} publicId={publicId} />;
}

/** The read screen's popup window: no header, no account (plan step 11, section 7.1). */
function PopupRoute() {
  const { publicId = '' } = useParams();
  return (
    <IconsProvider>
      <TacticPopupPage key={publicId} publicId={publicId} />
    </IconsProvider>
  );
}

/** The preview window of an editor; another channel is another editor, with nothing of the first. */
function PreviewRoute() {
  const channel = new URLSearchParams(useLocation().search).get('channel') ?? '';
  return <PreviewPage key={channel} channel={channel} />;
}

/**
 * The screens by address (spec 9.1: react-router in data mode, with no loaders; the screens load
 * their data themselves). Most moves are still the server's redirects or `goTo`, full page loads
 * that also bring the cookies the server set. `caseSensitive` keeps "/ME" an unknown address, as
 * it was before the router. Any other address goes home with "없는 주소라 홈으로 왔어요", in place
 * of its entry (spec 7, 2026-12-04): there is no /login, /signup or /bookmarks any more. The menu
 * items without a screen are the 준비 중 page at their own address (siteNav.ts).
 */
export const routes: RouteObject[] = [
  // The editor's preview window (plan step 8, section 4.12-9): no header, no account.
  { path: 'tactics/:publicId/preview', caseSensitive: true, element: <PreviewRoute /> },
  // The read screen's popup window (plan step 11, section 7.1): no header and no sidebar.
  { path: 'tactics/:publicId/popup', caseSensitive: true, element: <PopupRoute /> },
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'future', caseSensitive: true, element: <FuturePage /> },
      { path: 'pickups', caseSensitive: true, element: <PickupsPage /> },
      { path: 'me', caseSensitive: true, element: <MePage /> },
      { path: 'me/tactics', caseSensitive: true, element: <MyTacticsPage /> },
      { path: 'me/students', caseSensitive: true, element: <MyStudentsPage /> },
      { path: 'me/recruitment', caseSensitive: true, element: <RecruitmentPage /> },
      { path: 'me/recruitment/new', caseSensitive: true, element: <RecruitmentFormPage /> },
      { path: 'me/recruitment/:bannerId', caseSensitive: true, element: <RecruitmentFormPage /> },
      // Public and not in the sidebar: reached from 내 모집 기록 and /references (plan 2026-12-22 9).
      {
        path: RECRUITMENT_GUIDE_PATH.slice(1),
        caseSensitive: true,
        element: <RecruitmentGuidePage />,
      },
      { path: 'terms', caseSensitive: true, element: <TermsPage /> },
      { path: 'privacy', caseSensitive: true, element: <PrivacyPage /> },
      { path: 'inquiry', caseSensitive: true, element: <InquiryPage /> },
      { path: REFERENCES_PATH.slice(1), caseSensitive: true, element: <ReferencesPage /> },
      // Reached from the home only; no menu item (spec 7).
      { path: NEWS_PATH.slice(1), caseSensitive: true, element: <NewsPage /> },
      { path: 'raids', caseSensitive: true, element: <RaidsPage /> },
      { path: 'bosses', caseSensitive: true, element: <BossesPage /> },
      { path: 'raids/:bossKey', caseSensitive: true, element: <RaidBossRoute /> },
      { path: 'raids/floor/:bossKey', caseSensitive: true, element: <MultiFloorRaidRoute /> },
      { path: 'raids/drill/:dungeonType', caseSensitive: true, element: <DrillRoute /> },
      { path: 'stories/events', caseSensitive: true, element: <EventsPage /> },
      // The address before the presets went per event: on to the newest one, in place.
      {
        path: 'stories/events/treasure',
        caseSensitive: true,
        element: TREASURE_PRESETS[0] ? (
          <Navigate to={treasurePath(TREASURE_PRESETS[0].eventId)} replace />
        ) : (
          <GoHome notice="missing" />
        ),
      },
      { path: COUPONS_PATH.slice(1), caseSensitive: true, element: <CouponsPage /> },
      { path: 'stories/events/:eventId', caseSensitive: true, element: <EventRoute /> },
      { path: 'stories/events/:eventId/treasure', caseSensitive: true, element: <TreasureRoute /> },
      // 보스 통계 (direction.md 88.17): not under /raids, so it never reads as a boss page.
      { path: 'stats', caseSensitive: true, element: <BossStatsPage /> },
      { path: 'students', caseSensitive: true, element: <StudentBookPage /> },
      // No key: a 폼 swap keeps the page, which shows the previous 폼 until the new one arrives.
      { path: 'students/:studentId', caseSensitive: true, element: <StudentDetailPage /> },
      { path: 'tactics', caseSensitive: true, element: <TacticListPage /> },
      { path: 'tactics/new', caseSensitive: true, element: <NewTacticPage /> },
      { path: 'tactics/:publicId', caseSensitive: true, element: <TacticRoute /> },
      { path: 'tactics/:publicId/edit', caseSensitive: true, element: <EditorRoute /> },
      {
        path: 'admin/schedule',
        caseSensitive: true,
        element: (
          <AdminRoute>
            <AdminSchedulePage />
          </AdminRoute>
        ),
      },
      {
        path: 'admin/card-pictures',
        caseSensitive: true,
        element: (
          <AdminRoute>
            <AdminCardPicturesPage />
          </AdminRoute>
        ),
      },
      {
        path: 'admin/inquiries',
        caseSensitive: true,
        element: (
          <AdminRoute>
            <AdminInquiriesPage />
          </AdminRoute>
        ),
      },
      {
        path: 'admin/reports',
        caseSensitive: true,
        element: (
          <AdminRoute>
            <AdminReportsPage />
          </AdminRoute>
        ),
      },
      {
        path: 'admin/settings',
        caseSensitive: true,
        element: (
          <AdminRoute>
            <AdminSettingsPage />
          </AdminRoute>
        ),
      },
      { path: 'stories/main', caseSensitive: true, element: <MainStoryPage /> },
      ...comingSoonScreens().map((screen) => ({
        path: screen.item.href.slice(1),
        caseSensitive: true,
        element: <ComingSoonRoute screen={screen} />,
      })),
      { path: '*', element: <GoHome notice="missing" /> },
    ],
  },
];

/**
 * main.tsx makes the one router of the page and hands it in. Without it (the tests, which set the
 * address before each render) App makes its own from the address at mount.
 */
export function App({ router }: { router?: DataRouter }) {
  const [current] = useState(() => router ?? createBrowserRouter(routes));
  return <RouterProvider router={current} />;
}
