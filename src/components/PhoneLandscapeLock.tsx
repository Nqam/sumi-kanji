import { Smartphone } from 'lucide-react';

/**
 * Fullscreen overlay shown only on smartphones rotated to landscape.
 * Tablets (min-height >= 541px) and desktop windows are unaffected.
 */
export function PhoneLandscapeLock() {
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
