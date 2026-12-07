import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { App, routes } from './App';
import { readPreviewOnLoad } from './siteFrame';
// Pretendard, self-hosted, draws what GyeonggiTitle lacks (docs/design/direction.md 3.1);
// GyeonggiTitle itself comes from the @font-face rules of styles.css. Vite copies the woff2 pieces
// this CSS names into dist/assets, and the browser fetches only the pieces whose unicode-range
// holds a letter the page draws in Pretendard, that is a letter GyeonggiTitle lacks. The text
// waiting for GyeonggiTitle (font-display: swap) is drawn in a fallback the browser picks: in
// Chromium on Windows that was measured to be the system font (Malgun Gothic), with no Pretendard
// piece fetched meanwhile. Other browsers and systems are not checked yet. Nothing goes to a font
// service. The license ships as public/licenses/fonts.txt: Vite does not copy the package's
// LICENSE.txt, and minifying drops the license comment at the CSS's top.
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css';
import './styles.css';

// This device's preview of the new site frame (siteFrame.ts), read before the router reads the
// address: `?preview=layout` and `?preview=off` leave the address here.
readPreviewOnLoad();

// The one router of the page, made outside React as react-router asks.
const router = createBrowserRouter(routes);

const root = document.getElementById('root');
if (!root) {
  throw new Error('index.html has no #root element');
}

createRoot(root).render(
  <StrictMode>
    <App router={router} />
  </StrictMode>,
);
