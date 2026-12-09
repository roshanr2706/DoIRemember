import type { Strictness } from '../grading/types';
import type { KeyValueStore } from './store';

/** User settings, stored in chrome.storage.sync. Never put secrets here (see secrets in M6). */
export interface Settings {
  strictness: Strictness;
  /** Subtract 2 points per peek (max 20). */
  peekPenalty: boolean;
  /** Tab in the recall box: grade the attempt, or insert a tab character. */
  tabBehavior: 'check' | 'insert';
  coverStyle: 'opaque' | 'blur';
  /** Small floating "Recall" button on Docs pages. */
  showPill: boolean;
  aiEnabled: boolean;
  aiDetail: 'brief' | 'detailed';
}

export const DEFAULT_SETTINGS: Settings = {
  strictness: 'normal',
  peekPenalty: true,
  tabBehavior: 'check',
  coverStyle: 'opaque',
  showPill: true,
  aiEnabled: false,
  aiDetail: 'brief',
};

export const SETTINGS_KEY = 'settings';

export async function loadSettings(store: KeyValueStore): Promise<Settings> {
  const saved = (await store.get<Partial<Settings>>(SETTINGS_KEY)) ?? {};
  return { ...DEFAULT_SETTINGS, ...saved };
}

export async function saveSettings(
  store: KeyValueStore,
  patch: Partial<Settings>,
): Promise<Settings> {
  const next = { ...(await loadSettings(store)), ...patch };
  await store.set(SETTINGS_KEY, next);
  return next;
}
