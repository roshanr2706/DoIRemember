import { countWords } from '../grading/normalize';
import type { ContentMessage, ContentReply, PanelState } from '../messaging';
import type { RecallSession } from './session';

export const DEFAULT_PEEK_MS = 2500;

/** Summary of the session for the side panel. */
export function panelState(session: RecallSession): PanelState {
  const s = session.state;
  return {
    docKey: session.docKey,
    docTitle: s.docTitle,
    mode: s.mode,
    scopeId: s.scopeId,
    scopeLabel: session.scopeLabel,
    sections: s.sections,
    source: s.source,
    error: s.error,
    peeks: s.peeks,
    draftWords: countWords(s.draft),
    lastScore: s.result ? { overall: s.result.overall, band: s.result.band } : null,
    ai: s.ai,
  };
}

/** Apply a message from the background or side panel to the session. */
export async function handleContentMessage(
  session: RecallSession,
  msg: ContentMessage,
): Promise<ContentReply> {
  try {
    switch (msg.type) {
      case 'recall/toggle':
        await session.toggle();
        break;
      case 'recall/open':
        await session.open();
        break;
      case 'recall/close':
        await session.close();
        break;
      case 'recall/peek':
        // Only meaningful while the doc is covered for recall.
        if (session.state.mode === 'recall') session.peekFor(msg.ms ?? DEFAULT_PEEK_MS);
        break;
      case 'recall/check':
        if (session.state.mode === 'recall') await session.check();
        else await session.open();
        break;
      case 'recall/reset':
        await session.open();
        if (session.state.mode === 'recall' || session.state.mode === 'review') {
          await session.tryAgain();
        }
        break;
      case 'recall/setScope':
        await session.setScope(msg.scopeId);
        break;
      case 'recall/refresh':
        await session.refresh();
        break;
      case 'recall/paste':
        await session.usePastedText(msg.text);
        break;
      case 'recall/runAi':
        // Reply right away with "loading"; the answer arrives as a state broadcast.
        void session.runAi();
        break;
      case 'recall/showAttempt':
        await session.showAttempt(msg.attempt);
        break;
      case 'recall/getState':
        // The side panel wants the title and sections before any recall starts.
        await session.prepare();
        break;
    }
    return { ok: true, state: panelState(session) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
