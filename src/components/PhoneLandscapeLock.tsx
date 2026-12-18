import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';

function checkPhoneLandscape(): boolean {
  if (typeof window === 'undefined') return false;
  const activeTag = document.activeElement?.tagName;
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
    return false;
  }
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w <= h || h > 540 || w > 980) return false;
  const orientType = window.screen?.orientation?.type;
  if (orientType && orientType.startsWith('portrait')) {
    return false;
  }
  const minScreenSide = Math.min(window.screen?.width || w, window.screen?.height || h);
  return minScreenSide <= 600;
}

/**
 * Fullscreen overlay shown only on smartphones physically rotated to landscape.
 * Soft-keyboard viewport shrinkage on portrait phones and tablets are unaffected.
 */
export function PhoneLandscapeLock() {
  const [locked, setLocked] = useState(checkPhoneLandscape);

  useEffect(() => {
    const update = () => setLocked(checkPhoneLandscape());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, []);

  if (!locked) return null;

  return (
    <div className="phone-landscape-lock" role="alert" aria-live="polite">
      <div className="brand-seal" style={{ width: 42, height: 42, fontSize: 22 }}>
        墨
      </div>
      <div className="phone-rotate-icon">
        <Smartphone size={36} color="var(--accent)" />
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, textAlign: 'center' }}>
        Поверните телефон вертикально
      </div>
      <div className="small muted" style={{ textAlign: 'center', maxWidth: 300 }}>
        На смартфонах приложение работает в портретном режиме для удобного рисования иероглифов.
      </div>
    </div>
  );
}
