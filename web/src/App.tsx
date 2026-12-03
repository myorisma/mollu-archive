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
import { SiteLayout } from './components/SiteLayout';
import { tidyPath } from './navigation';
import { BookmarksPage } from './pages/BookmarksPage';
import { EditorPage } from './pages/EditorPage';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { MePage } from './pages/MePage';
import { MyTacticsPage } from './pages/MyTacticsPage';
import { NewTacticPage } from './pages/NewTacticPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { PreviewPage } from './pages/PreviewPage';
import { PrivacyPage } from './pages/PrivacyPage';
import { RaidsPage } from './pages/RaidsPage';
import { ReferencesPage } from './pages/ReferencesPage';
import { SignupPage } from './pages/SignupPage';
import { TacticListPage } from './pages/TacticListPage';
import { TacticPage } from './pages/TacticPage';
import { TacticPopupPage } from './pages/TacticPopupPage';
import { TermsPage } from './pages/TermsPage';
import { REFERENCES_PATH } from './references';

/**
 * The frame of every screen but the preview window. The account is asked for here, and so not in
 * that window, which sends the server no request (plan step 8, section 4.12-9). The account menu
 * marks its item by the router's path, tidied the way the screens are matched: "/me/" is "/me"
 * (plan step 7, section 6).
 */
function Layout() {
  const location = useLocation();
  const path = tidyPath(location.pathname);
  const flagged = loginFlagTarget(location.search);
  if (flagged !== null) return <Navigate to={flagged} replace />;
  return (
    <AccountProvider>
      <IconsProvider>
        <SiteLayout path={path}>
          <Outlet />
        </SiteLayout>
      </IconsProvider>
    </AccountProvider>
  );
}

/**
 * The server ends a sign-in on the screen's address with a one-time `login` flag. Until the login
 * popup reads it, the sign-up and login pages stand in: the sign-up and re-consent steps go to
 * /signup, a failed or cancelled sign-in to /login?error.
 */
function loginFlagTarget(search: string): string | null {
  const flag = new URLSearchParams(search).get('login');
  if (flag === 'signup' || flag === 'consent') return '/signup';
  if (flag === 'error' || flag === 'cancelled') return '/login?error';
  return null;
}

function LoginRoute() {
  // A failed sign-in comes here from its `login` flag (loginFlagTarget).
  return <LoginPage failed={new URLSearchParams(useLocation().search).has('error')} />;
}

/**
 * A tactic to read. A new id is a new screen (the key): its party and pressed cards start over.
 */
function TacticRoute() {
  const { publicId = '' } = useParams();
  return <TacticPage key={publicId} publicId={publicId} />;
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
 * it was before the router. Anything else, "/login/oauth2" too, is the not found screen.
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
      { path: 'login', caseSensitive: true, element: <LoginRoute /> },
      { path: 'signup', caseSensitive: true, element: <SignupPage /> },
      { path: 'me', caseSensitive: true, element: <MePage /> },
      { path: 'me/tactics', caseSensitive: true, element: <MyTacticsPage /> },
      { path: 'terms', caseSensitive: true, element: <TermsPage /> },
      { path: 'privacy', caseSensitive: true, element: <PrivacyPage /> },
      { path: REFERENCES_PATH.slice(1), caseSensitive: true, element: <ReferencesPage /> },
      { path: 'raids', caseSensitive: true, element: <RaidsPage /> },
      { path: 'tactics', caseSensitive: true, element: <TacticListPage /> },
      { path: 'bookmarks', caseSensitive: true, element: <BookmarksPage /> },
      { path: 'tactics/new', caseSensitive: true, element: <NewTacticPage /> },
      { path: 'tactics/:publicId', caseSensitive: true, element: <TacticRoute /> },
      { path: 'tactics/:publicId/edit', caseSensitive: true, element: <EditorRoute /> },
      { path: '*', element: <NotFoundPage /> },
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
