import { describe, expect, it } from 'vitest';
import { createEmptyBackup } from '../../types/kanji';
import { getLocalDateKey, recordTaskOutcome } from '../progressUpdater';

describe('progressUpdater mastery rule', () => {
  it('promotes kanji to mastered only after 3 unassisted draws at 85%+', () => {
    let payload = createEmptyBackup(1000);

    // Quiz or <85% or hinted draws or initial lesson (countsForMastery=false) keep status at 'learning'
    payload = recordTaskOutcome(payload, '日', 'quiz', true, 0, false, true);
    payload = recordTaskOutcome(payload, '日', 'draw', true, 84, false, true);
    payload = recordTaskOutcome(payload, '日', 'draw', true, 95, true, true);
    payload = recordTaskOutcome(payload, '日', 'draw', true, 98, false, false);
    expect(payload.progress['日'].status).toBe('learning');
    expect(payload.progress['日'].masteryDraws).toBe(0);

    // 1st and 2nd unassisted 85%+ draws with countsForMastery=true keep status at 'learning'
    payload = recordTaskOutcome(payload, '日', 'draw', true, 85, false, true);
    payload = recordTaskOutcome(payload, '日', 'draw', true, 88, false, true);
    expect(payload.progress['日'].status).toBe('learning');
    expect(payload.progress['日'].masteryDraws).toBe(2);

    // 3rd unassisted 85%+ draw promotes to 'mastered'
    payload = recordTaskOutcome(payload, '日', 'draw', true, 92, false, true);
    expect(payload.progress['日'].status).toBe('mastered');
    expect(payload.progress['日'].masteryDraws).toBe(3);

    const today = getLocalDateKey();
    expect(payload.stats.daily[today].studiedKanji).toContain('日');
    expect(payload.stats.daily[today].masteredKanji).toContain('日');
  });

  it('keeps known status unchanged even after 3 unassisted 90%+ draws', () => {
    let payload = createEmptyBackup(1000);
    payload.progress['一'] = {
      status: 'known',
      drawAttempts: 0,
      drawSuccess: 0,
      drawBestScore: 0,
      quizAttempts: 0,
      quizSuccess: 0,
      streak: 0,
      masteryDraws: 0,
      lastReviewed: 1000,
      updatedAt: 1000,
    };

    payload = recordTaskOutcome(payload, '一', 'draw', true, 96, false);
    payload = recordTaskOutcome(payload, '一', 'draw', true, 96, false);
    payload = recordTaskOutcome(payload, '一', 'draw', true, 96, false);
    expect(payload.progress['一'].status).toBe('known');
  });
});
