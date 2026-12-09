import type { Band, Strictness } from '../grading/types';
import type { KeyValueStore } from './store';

export interface Attempt {
  at: number;
  scopeId: string | null;
  scopeLabel: string;
  overall: number;
  coverage: number;
  accuracy: number;
  band: Band;
  elapsedMs: number;
  peeks: number;
  strictness: Strictness;
  /** The recall text, so a past attempt can be re-graded and shown again. */
  recall: string;
}

const MAX_PER_DOC = 30;
const keyFor = (docKey: string) => `history:${docKey}`;

/** Newest first. */
export async function listAttempts(store: KeyValueStore, docKey: string): Promise<Attempt[]> {
  return (await store.get<Attempt[]>(keyFor(docKey))) ?? [];
}

export async function addAttempt(
  store: KeyValueStore,
  docKey: string,
  attempt: Attempt,
): Promise<void> {
  const list = await listAttempts(store, docKey);
  await store.set(keyFor(docKey), [attempt, ...list].slice(0, MAX_PER_DOC));
}

export async function clearAttempts(store: KeyValueStore, docKey: string): Promise<void> {
  await store.remove([keyFor(docKey)]);
}
