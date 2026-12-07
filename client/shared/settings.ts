import type { Difficulty } from '../../shared/types.js';

export interface AppSettings {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  defaultDifficulty: Difficulty;
}

const STORAGE_KEY = 'lumen_play_settings_v1';

const DEFAULT_SETTINGS: AppSettings = {
  soundEnabled: true,
  vibrationEnabled: true,
  defaultDifficulty: 'medium',
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      soundEnabled: parsed.soundEnabled ?? true,
      vibrationEnabled: parsed.vibrationEnabled ?? true,
      defaultDifficulty:
        parsed.defaultDifficulty === 'easy' ||
        parsed.defaultDifficulty === 'medium' ||
        parsed.defaultDifficulty === 'hard'
          ? parsed.defaultDifficulty
          : 'medium',
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}
