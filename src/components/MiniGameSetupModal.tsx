import { useEffect, useMemo, useState } from 'react';
import { Play, X } from 'lucide-react';
import type { MiniGameType } from '../types/kanji';

interface MiniGameSetupModalProps {
  gameType: MiniGameType;
  poolSize: number;
  scopeTitle: string;
  onStart: (questionCount: number) => void;
  onClose: () => void;
}

const GAME_META: Record<MiniGameType, { title: string; subtitle: string; unitLabel: string }> = {
  pairs: {
    title: 'Соедини пары',
    subtitle: 'Выберите общее количество пар (по 5 пар в раунде)',
    unitLabel: 'Сколько пар',
  },
  memory: {
    title: 'Мемори',
    subtitle: 'Выберите количество пар карточек на поле',
    unitLabel: 'Сколько пар',
  },
  sharp_eye: {
    title: 'Зоркий глаз',
    subtitle: 'Выберите количество вопросов в игре',
    unitLabel: 'Сколько вопросов',
  },
  blitz_choice: {
    title: 'Кандзи-блиц (Выбор)',
    subtitle: 'Играйте на время (60 сек) или выберите точное число вопросов',
    unitLabel: 'Формат / вопросы',
  },
  blitz_draw: {
    title: 'Кандзи-блиц (Рисование)',
    subtitle: 'Играйте на время (60 сек) или выберите точное число кандзи',
    unitLabel: 'Формат / иероглифы',
  },
};

export function MiniGameSetupModal({
  gameType,
  poolSize,
  scopeTitle,
  onStart,
  onClose,
}: MiniGameSetupModalProps) {
  const options = useMemo<Array<{ value: number; label: string }>>(() => {
    if (gameType === 'pairs') {
      return [5, 10, 15, 20].map((v) => ({ value: v, label: `${v} пар` }));
    }
    if (gameType === 'memory') {
      const vals = [4, 6, 8].filter((v) => v <= Math.max(4, poolSize));
      return (vals.length > 0 ? vals : [4]).map((v) => ({ value: v, label: `${v} пар` }));
    }
    if (gameType === 'sharp_eye') {
      return [5, 8, 12, 16, 20].map((v) => ({ value: v, label: `${v}` }));
    }
    return [
      { value: 0, label: '60 сек' },
      { value: 10, label: '10' },
      { value: 15, label: '15' },
      { value: 20, label: '20' },
      { value: 30, label: '30' },
    ];
  }, [gameType, poolSize]);

  const defaultVal = useMemo(() => {
    if (gameType === 'pairs') return 15;
    if (gameType === 'memory') return options[Math.min(1, options.length - 1)]?.value ?? 4;
    if (gameType === 'sharp_eye') return 8;
    return 15;
  }, [gameType, options]);

  const [selected, setSelected] = useState<number>(defaultVal);

  useEffect(() => {
    setSelected(defaultVal);
  }, [defaultVal]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const meta = GAME_META[gameType];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="row-between">
          <div>
            <span className="pill">{scopeTitle}</span>
            <h3 style={{ margin: '8px 0 2px', fontSize: 18 }}>{meta.title}</h3>
          </div>
          <button type="button" className="btn btn-ghost" onClick={onClose} aria-label="Закрыть">
            <X size={20} />
          </button>
        </div>

        <div className="small muted">{meta.subtitle}</div>

        <div>
          <div className="small muted" style={{ marginBottom: 8 }}>
            {meta.unitLabel}
          </div>
          <div className="segmented">
            {options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`segmented-btn ${selected === opt.value ? 'active' : ''}`}
                onClick={() => setSelected(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="row" style={{ gap: 8, marginTop: 4 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Отмена
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            onClick={() => onStart(selected)}
          >
            <Play size={16} fill="currentColor" />
            <span>Начать игру</span>
          </button>
        </div>
      </div>
    </div>
  );
}
