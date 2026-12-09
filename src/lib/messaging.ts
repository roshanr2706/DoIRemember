/**
 * Typed message contracts between the extension's contexts. Add new messages here,
 * never ad hoc (see AGENTS.md).
 *
 * - Background / side panel -> Docs content script: `ContentMessage` via `tabs.sendMessage`.
 *   The content script replies with `ContentReply`.
 * - Docs content script -> side panel: `StateBroadcast` via `runtime.sendMessage` whenever
 *   the recall session changes (the side panel may not be open; senders ignore that error).
 */
import type { Band } from './grading/types';
import type { Mode, PastAttempt } from './overlay/session';
import type { SectionOption } from './docs/types';

export type ContentMessage =
  | { type: 'recall/toggle' }
  | { type: 'recall/open' }
  | { type: 'recall/close' }
  /** Timed peek (keyboard shortcut; chrome.commands has no key-up). */
  | { type: 'recall/peek'; ms?: number }
  | { type: 'recall/check' }
  /** Start a fresh attempt on the current scope. */
  | { type: 'recall/reset' }
  | { type: 'recall/setScope'; scopeId: string | null }
  | { type: 'recall/refresh' }
  | { type: 'recall/paste'; text: string }
  /** Show a past attempt from history in the review view. */
  | { type: 'recall/showAttempt'; attempt: PastAttempt }
  | { type: 'recall/getState' };

/** What the side panel needs to show about the session in a Docs tab. */
export interface PanelState {
  docKey: string;
  docTitle: string;
  mode: Mode;
  scopeId: string | null;
  scopeLabel: string;
  sections: SectionOption[];
  source: 'export' | 'paste' | null;
  error: string | null;
  peeks: number;
  draftWords: number;
  /** Set while showing results. */
  lastScore: { overall: number; band: Band } | null;
}

export type ContentReply = { ok: true; state: PanelState } | { ok: false; error: string };

export interface StateBroadcast {
  type: 'recall/state';
  state: PanelState;
}

const CONTENT_TYPES = new Set<ContentMessage['type']>([
  'recall/toggle',
  'recall/open',
  'recall/close',
  'recall/peek',
  'recall/check',
  'recall/reset',
  'recall/setScope',
  'recall/refresh',
  'recall/paste',
  'recall/showAttempt',
  'recall/getState',
]);

const STRICTNESS = new Set(['lenient', 'normal', 'strict']);

function isPastAttempt(x: unknown): x is PastAttempt {
  return (
    isObject(x) &&
    typeof x.recall === 'string' &&
    (x.scopeId === null || typeof x.scopeId === 'string') &&
    typeof x.peeks === 'number' &&
    typeof x.elapsedMs === 'number' &&
    STRICTNESS.has(x.strictness as string)
  );
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/** Runtime check for messages arriving at the content script. */
export function isContentMessage(x: unknown): x is ContentMessage {
  if (!isObject(x) || typeof x.type !== 'string') return false;
  if (!CONTENT_TYPES.has(x.type as ContentMessage['type'])) return false;
  switch (x.type) {
    case 'recall/setScope':
      return x.scopeId === null || typeof x.scopeId === 'string';
    case 'recall/paste':
      return typeof x.text === 'string';
    case 'recall/showAttempt':
      return isPastAttempt(x.attempt);
    case 'recall/peek':
      return x.ms === undefined || (typeof x.ms === 'number' && x.ms > 0 && x.ms <= 10_000);
    default:
      return true;
  }
}

export function isStateBroadcast(x: unknown): x is StateBroadcast {
  return isObject(x) && x.type === 'recall/state' && isObject(x.state);
}

/** Keyboard shortcuts declared in wxt.config.ts `manifest.commands`. */
export const COMMANDS = {
  toggleRecall: 'toggle-recall',
  peek: 'peek',
} as const;

/** Map a chrome.commands name to the message for the Docs tab, or null if unknown. */
export function messageForCommand(command: string): ContentMessage | null {
  switch (command) {
    case COMMANDS.toggleRecall:
      return { type: 'recall/toggle' };
    case COMMANDS.peek:
      return { type: 'recall/peek' };
    default:
      return null;
  }
}
