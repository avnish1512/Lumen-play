import type { Difficulty } from '../../shared/types.js';

export interface AppSettings {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  defaultDifficulty: Difficulty;
  bloomEnabled: boolean;
  arenaScenery: boolean;
}

const STORAGE_KEY = 'lumen_play_settings_v1';

export function isLowPowerDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const cores = navigator.hardwareConcurrency ?? 8;
  const ua = navigator.userAgent || '';
  const isTvOrLowEnd = /Android TV|BRAVIA|SMART-TV|SmartTV|Tizen|Web0S|AFT/i.test(ua);
  return cores <= 4 || isTvOrLowEnd;
}

const LOW_POWER = isLowPowerDevice();

const DEFAULT_SETTINGS: AppSettings = {
  soundEnabled: true,
  vibrationEnabled: true,
  defaultDifficulty: 'medium',
  bloomEnabled: !LOW_POWER,
  arenaScenery: !LOW_POWER,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      soundEnabled: parsed.soundEnabled ?? DEFAULT_SETTINGS.soundEnabled,
      vibrationEnabled: parsed.vibrationEnabled ?? DEFAULT_SETTINGS.vibrationEnabled,
      defaultDifficulty:
        parsed.defaultDifficulty === 'easy' ||
        parsed.defaultDifficulty === 'medium' ||
        parsed.defaultDifficulty === 'hard'
          ? parsed.defaultDifficulty
          : 'medium',
      bloomEnabled: parsed.bloomEnabled ?? DEFAULT_SETTINGS.bloomEnabled,
      arenaScenery: parsed.arenaScenery ?? DEFAULT_SETTINGS.arenaScenery,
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
