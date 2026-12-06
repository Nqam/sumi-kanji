import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import './styles/app.css';
import { App } from './App';

import { isAndroidApp } from './lib/androidBridge';

// If a stale Service Worker ever serves index.html for oauth-bridge.html, unregister & reload directly
if (
  typeof window !== 'undefined' &&
  window.location.pathname.endsWith('oauth-bridge.html') &&
  'serviceWorker' in navigator
) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .finally(() => {
      window.location.replace(window.location.href);
    });
}

if ('serviceWorker' in navigator && import.meta.env.PROD && !isAndroidApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: 'none' })
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  });
}

// Lock portrait orientation on phone-sized screens when supported (e.g. installed Android PWA)
try {
  const minScreenSide = Math.min(window.screen.width, window.screen.height);
  const orientationApi = screen.orientation as ScreenOrientation & {
    lock?: (orientation: string) => Promise<void>;
  };
  if (minScreenSide > 0 && minScreenSide < 600 && typeof orientationApi?.lock === 'function') {
    orientationApi.lock('portrait-primary').catch(() => {});
  }
} catch {
  // Ignore on browsers that only allow orientation.lock in fullscreen
}

// Prevent accidental pinch-zoom on iOS Safari & multi-touch webviews
document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) e.preventDefault();
  },
  { passive: false }
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
